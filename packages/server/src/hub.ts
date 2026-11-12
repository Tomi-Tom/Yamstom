/**
 * Le concentrateur : identités de connexion, salles, et aiguillage.
 *
 * Tout ce que Socket.IO faisait sans qu'on le lui demande, réduit au strict
 * nécessaire. Aucune ligne ici ne connaît le Yams : on route des messages, on
 * tient à jour qui est à quelle table, et on rend au gestionnaire de tables ce
 * qui lui appartient.
 *
 * Volontairement ignorant du transport : il ne connaît que `send` et `close`.
 * C'est ce qui lui permet de tourner aussi bien derrière un serveur Node
 * (paquet `ws`) que dans un Worker (`WebSocketPair`), sans une ligne de
 * différence — et c'est tout l'intérêt de l'exercice, puisqu'un Worker n'impose
 * aucune durée maximale à une connexion.
 */

import { randomUUID } from 'node:crypto';

import {
  decodeClientFrame,
  encodeFrame,
  type Ack,
  type ServerFrame,
} from '@yamstom/engine';

import { RoomError, type Emitter, type RoomManager } from './rooms.js';

/** Ce que le concentrateur attend d'une connexion, et rien de plus. */
export interface HubSocket {
  send: (data: string) => void;
  close: () => void;
}

/** De quoi piloter une connexion attachée. */
export interface HubSession {
  id: string;
  /** Un message brut arrivé du réseau. */
  receive: (raw: unknown) => Promise<void>;
  /** La connexion est finie, dans un sens ou dans l'autre. */
  close: () => Promise<void>;
}

/**
 * Ce qu'une demande sait faire.
 *
 * `join` permet aux deux seules demandes qui installent quelqu'un à une table
 * de le déclarer, sans que le gestionnaire ait à connaître les salles.
 */
type Handler = (context: {
  manager: RoomManager;
  id: string;
  origin: string;
  payload: Record<string, unknown>;
  join: (code: string) => void;
}) => Promise<unknown>;

/**
 * La table d'aiguillage.
 *
 * Un nom d'évènement absent d'ici est refusé : c'est la seule liste qui fait
 * foi, et un client ne peut donc atteindre que ce qu'on a explicitement ouvert.
 */
const HANDLERS: Record<string, Handler> = {
  'room:create': async ({ manager, id, origin, payload, join }) => {
    const result = await manager.create(id, origin, payload.name, payload.options);
    join(result.code);
    return result;
  },
  'room:join': async ({ manager, id, origin, payload, join }) => {
    const result = await manager.join(id, origin, payload.code, payload.name, payload.token);
    join(result.code);
    return result;
  },
  'room:add-bot': async ({ manager, id }) => {
    await manager.addBot(id);
    return null;
  },
  'room:remove-bot': async ({ manager, id, payload }) => {
    await manager.removeBot(id, payload.seat);
    return null;
  },
  'room:options': async ({ manager, id, payload }) => {
    await manager.setOptions(id, payload.options);
    return null;
  },
  'room:start': async ({ manager, id }) => {
    await manager.start(id);
    return null;
  },
  'room:rematch': async ({ manager, id }) => {
    await manager.rematch(id);
    return null;
  },
  'room:leave': async ({ manager, id }) => {
    await manager.leave(id);
    return null;
  },
  'room:resume': async ({ manager, id }) => {
    await manager.resume(id);
    return null;
  },
  // Le siège de l'auteur vient de la session, jamais du message : un client ne
  // peut pas jouer à la place d'un autre.
  'game:roll': async ({ manager, id, payload }) => {
    await manager.roll(id, payload.keep);
    return null;
  },
  'game:score': async ({ manager, id, payload }) => {
    await manager.score(id, payload.slot);
    return null;
  },
};

export class Hub implements Emitter {
  private manager: RoomManager | null = null;
  private readonly sockets = new Map<string, HubSocket>();
  private readonly ids = new Map<HubSocket, string>();
  private readonly origins = new Map<string, string>();
  /** Les membres de chaque table, et la table de chaque membre. */
  private readonly members = new Map<string, Set<string>>();
  private readonly seatedAt = new Map<string, string>();

  /**
   * Donne au concentrateur le gestionnaire qu'il servira.
   *
   * En deux temps parce que la dépendance est circulaire : le gestionnaire a
   * besoin du concentrateur comme émetteur, et le concentrateur a besoin du
   * gestionnaire pour lui passer les demandes.
   */
  serve(manager: RoomManager): void {
    this.manager = manager;
  }

  attach(socket: HubSocket, origin: string): HubSession {
    const id = randomUUID();
    this.sockets.set(id, socket);
    this.ids.set(socket, id);
    this.origins.set(id, origin);
    return {
      id,
      receive: (raw) => this.receive(id, raw),
      close: () => this.detach(id),
    };
  }

  /** L'identité d'une connexion, si elle est encore attachée. */
  idOf(socket: HubSocket): string | undefined {
    return this.ids.get(socket);
  }

  // ── émission ───────────────────────────────────────────────────────────

  toRoom(code: string, event: 'sync' | 'notice', payload: unknown): void {
    for (const id of this.members.get(code) ?? []) this.toSocket(id, event, payload);
  }

  toSocket(socketId: string, event: 'sync' | 'notice', payload: unknown): void {
    this.push(socketId, { t: 'ev', e: event, d: payload });
  }

  private push(socketId: string, frame: ServerFrame): void {
    const socket = this.sockets.get(socketId);
    // Une connexion déjà partie n'est pas une erreur : le gestionnaire diffuse
    // à tous les sièges, et l'un d'eux vient peut-être de se fermer.
    if (!socket) return;
    socket.send(encodeFrame(frame));
  }

  // ── réception ──────────────────────────────────────────────────────────

  private async receive(id: string, raw: unknown): Promise<void> {
    const frame = decodeClientFrame(raw);
    // Un cadre illisible est ignoré : couper la connexion pour un octet de
    // travers ferait boucler un client déjà en peine.
    if (!frame) return;

    this.push(id, { t: 'ack', id: frame.id, r: await this.run(id, frame.e, frame.d) });
  }

  private async run(id: string, event: string, data: unknown): Promise<Ack<unknown>> {
    const manager = this.manager;
    if (!manager) return { ok: false, error: 'Le serveur n’est pas prêt' };

    const handler = HANDLERS[event];
    if (!handler) return { ok: false, error: 'Demande inconnue' };

    try {
      const payload =
        typeof data === 'object' && data !== null && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : {};
      const result = await handler({
        manager,
        id,
        origin: this.origins.get(id) ?? '',
        payload,
        join: (code) => {
          this.joinRoom(id, code);
        },
      });
      return { ok: true, data: result };
    } catch (error) {
      if (error instanceof RoomError) return { ok: false, error: error.message };
      // Une erreur inattendue ne doit pas être maquillée en refus ordinaire,
      // mais elle ne doit pas non plus abattre la connexion.
      const message = error instanceof Error ? error.message : 'Erreur inattendue';
      console.error('Demande en échec', event, error);
      return { ok: false, error: message };
    }
  }

  // ── salles ─────────────────────────────────────────────────────────────

  private joinRoom(id: string, code: string): void {
    const previous = this.seatedAt.get(id);
    if (previous !== undefined && previous !== code) this.leaveRoom(id, previous);
    const set = this.members.get(code) ?? new Set<string>();
    set.add(id);
    this.members.set(code, set);
    this.seatedAt.set(id, code);
  }

  private leaveRoom(id: string, code: string): void {
    const set = this.members.get(code);
    if (!set) return;
    set.delete(id);
    if (set.size === 0) this.members.delete(code);
  }

  private async detach(id: string): Promise<void> {
    const socket = this.sockets.get(id);
    if (socket) this.ids.delete(socket);
    this.sockets.delete(id);
    this.origins.delete(id);

    const code = this.seatedAt.get(id);
    if (code !== undefined) {
      this.leaveRoom(id, code);
      this.seatedAt.delete(id);
    }

    // Le gestionnaire est prévenu en dernier : il va diffuser l'état aux
    // sièges restants, et cette connexion ne doit plus en faire partie.
    await this.manager?.disconnect(id);
  }
}
