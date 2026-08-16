/**
 * Le concentrateur : ce que Socket.IO faisait pour nous côté serveur.
 *
 * Identifier chaque connexion, savoir qui est à quelle table, n'envoyer un
 * message qu'à ceux que ça regarde, et refuser proprement ce qui n'a pas de
 * sens. Rien ici ne connaît le Yams : c'est du routage.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { decodeServerFrame, encodeFrame } from '@yamstom/engine';

import { Hub, type HubSocket } from './hub.js';
import { createMemoryRoomStore, RoomManager } from './rooms.js';

/** Une connexion de laboratoire. */
class FakeSocket implements HubSocket {
  readonly sent: string[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  /** Les accusés reçus, décodés. */
  acks(): { id: number; r: unknown }[] {
    return this.sent
      .map((raw) => decodeServerFrame(raw))
      .filter((frame) => frame?.t === 'ack')
      .map((frame) => ({ id: frame.id, r: frame.r }));
  }

  /** Les évènements poussés, décodés. */
  events(): { e: string; d: unknown }[] {
    return this.sent
      .map((raw) => decodeServerFrame(raw))
      .filter((frame) => frame?.t === 'ev')
      .map((frame) => ({ e: frame.e, d: frame.d }));
  }
}

let hub: Hub;

beforeEach(() => {
  hub = new Hub();
  hub.serve(new RoomManager(hub, createMemoryRoomStore()));
});

/** Ouvre une connexion et rend de quoi la piloter. */
function open(origin = '1.1.1.1'): {
  socket: FakeSocket;
  send: (id: number, event: string, payload: unknown) => Promise<void>;
  close: () => Promise<void>;
} {
  const socket = new FakeSocket();
  const session = hub.attach(socket, origin);
  return {
    socket,
    send: (id, event, payload) =>
      session.receive(encodeFrame({ t: 'req', id, e: event, d: payload })),
    close: () => session.close(),
  };
}

describe('le routage des demandes', () => {
  it('refuse un évènement inconnu, sans fermer la connexion', async () => {
    const alice = open();
    await alice.send(1, 'room:auto-destruction', null);

    expect(alice.socket.acks()).toEqual([
      { id: 1, r: { ok: false, error: expect.stringContaining('inconnue') } },
    ]);
    expect(alice.socket.closed).toBe(false);
  });

  it('transmet une demande valide et rend sa réponse', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: 'Alice', options: {} });

    const [ack] = alice.socket.acks();
    expect(ack?.id).toBe(1);
    expect(ack?.r).toMatchObject({ ok: true, data: { code: expect.stringMatching(/^[A-Z]{4}$/) } });
  });

  it('remonte un refus métier tel quel', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: '   ', options: {} });

    expect(alice.socket.acks()[0]?.r).toEqual({ ok: false, error: 'Il faut un pseudo' });
  });

  it('ignore un cadre illisible plutôt que de couper', async () => {
    const socket = new FakeSocket();
    const session = hub.attach(socket, '1.1.1.1');

    await session.receive('n’importe quoi');
    await session.receive(encodeFrame({ t: 'req', id: 1, e: 'room:create', d: { name: 'Alice' } }));

    expect(socket.closed).toBe(false);
    expect(socket.acks()).toHaveLength(1);
  });
});

describe('qui reçoit quoi', () => {
  it('n’envoie l’état qu’aux joueurs de la table', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: 'Alice', options: {} });
    const étranger = open('9.9.9.9');

    const bob = open('2.2.2.2');
    const code = (alice.socket.acks()[0]?.r as { data: { code: string } }).data.code;
    await bob.send(1, 'room:join', { code, name: 'Bob' });

    expect(alice.socket.events().filter((event) => event.e === 'sync').length).toBeGreaterThan(0);
    expect(bob.socket.events().filter((event) => event.e === 'sync').length).toBeGreaterThan(0);
    expect(étranger.socket.events()).toEqual([]);
  });

  it('adresse un avis à toute la table', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: 'Alice', options: {} });
    const code = (alice.socket.acks()[0]?.r as { data: { code: string } }).data.code;

    hub.toRoom(code, 'notice', { message: 'La partie va commencer', tone: 'info' });

    expect(alice.socket.events()).toContainEqual({
      e: 'notice',
      d: { message: 'La partie va commencer', tone: 'info' },
    });
  });

  it('n’adresse rien à une connexion déjà partie', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: 'Alice', options: {} });
    const before = alice.socket.sent.length;

    await alice.close();
    hub.toSocket(hub.idOf(alice.socket) ?? 'inconnu', 'notice', { message: 'trop tard' });

    expect(alice.socket.sent).toHaveLength(before);
  });
});

describe('la fin d’une connexion', () => {
  it('prévient le gestionnaire, qui libère la place au salon', async () => {
    const alice = open();
    await alice.send(1, 'room:create', { name: 'Alice', options: {} });
    const code = (alice.socket.acks()[0]?.r as { data: { code: string } }).data.code;

    const bob = open('2.2.2.2');
    await bob.send(1, 'room:join', { code, name: 'Bob' });
    await bob.close();

    const last = alice.socket.events().filter((event) => event.e === 'sync').at(-1);
    const room = (last?.d as { room: { players: unknown[] } }).room;
    expect(room.players).toHaveLength(1);
  });
});
