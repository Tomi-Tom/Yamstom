/**
 * La connexion au serveur, quel que soit le transport.
 *
 * Deux transports coexistent le temps de la bascule, et c'est la configuration
 * du build qui tranche :
 *
 * - **sans `VITE_SOCKET_URL`** : Socket.IO sur la même origine, c'est-à-dire
 *   l'hébergement Vercel d'aujourd'hui, où le canal vit sous la route d'une
 *   fonction — et où une connexion est donc coupée toutes les cinq minutes ;
 * - **avec `VITE_SOCKET_URL`** : le canal WebSocket nu, vers un serveur qui
 *   n'a pas d'invocation et donc **aucun plafond de durée**.
 *
 * Le reste de l'application ne voit pas la différence : `socket` expose la même
 * surface dans les deux cas (`on`, `off`, `connected`), et `request` la même
 * promesse. C'est ce qui permet de basculer sans toucher un écran.
 */

import { io, type Socket } from 'socket.io-client';

import {
  Channel,
  type Ack,
  type ChannelEvents,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type SocketLike,
} from '@yamstom/engine';

import { socketTarget } from './socket-target.js';

/** Ce dont l'application a besoin, et que les deux transports savent offrir. */
export interface GameConnection {
  readonly connected: boolean;
  on: <E extends keyof ChannelEvents>(event: E, handler: ChannelEvents[E]) => void;
  off: <E extends keyof ChannelEvents>(event: E, handler: ChannelEvents[E]) => void;
}

export type YamstomSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const target = socketTarget(import.meta.env as Record<string, unknown>);

/** Au-delà, on considère que le serveur ne répondra plus. */
export const ACK_TIMEOUT_MS = 8_000;

/**
 * L'adresse du canal natif, en absolu.
 *
 * Le navigateur exige un schéma WebSocket : on convertit `https` en `wss` et
 * `http` en `ws`, et on colle le chemin du canal.
 *
 * Une page servie en `https` impose `wss`, **quoi que dise l'adresse
 * configurée**. Le navigateur refuse d'ouvrir un canal en clair depuis une page
 * sûre, et il le refuse à la construction : l'exception remonte au montage et
 * l'application ne s'affiche pas du tout. Deux jeux voisins ont passé la
 * journée en écran noir pour un `http://` laissé dans une variable de
 * déploiement ; la table de Yamstom ne tombera pas par la même porte.
 */
function channelUrl(base: string, path: string): string {
  const url = new URL(base);
  const pageSecurisee = globalThis.location?.protocol === 'https:';
  url.protocol = pageSecurisee || url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = path;
  return url.toString();
}

/**
 * Adapte le `WebSocket` du navigateur à ce que le canal attend.
 *
 * Les signatures ne coïncident pas tout à fait — le navigateur passe un
 * évènement là où le canal n'attend rien — et la charge utile arrive parfois
 * autrement qu'en texte. Cinq lignes suffisent à réconcilier les deux.
 */
function adapt(url: string): SocketLike {
  const raw = new WebSocket(url);
  const like: SocketLike = {
    send: (data) => {
      raw.send(data);
    },
    close: () => {
      raw.close();
    },
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
  };
  raw.onopen = () => like.onopen?.();
  raw.onclose = () => like.onclose?.();
  raw.onerror = () => like.onerror?.();
  raw.onmessage = (event: MessageEvent) => {
    like.onmessage?.({ data: String(event.data) });
  };
  return like;
}

const native =
  target.url === undefined
    ? null
    : new Channel(() => adapt(channelUrl(target.url as string, target.path)));

const legacy: YamstomSocket | null =
  native === null
    ? io({
        path: target.path,
        addTrailingSlash: false,
        autoConnect: true,
        transports: ['websocket'],
      })
    : null;

export const socket: GameConnection = (native ?? legacy) as unknown as GameConnection;

type Events = ClientToServerEvents;

/**
 * Émet un évènement et attend l'accusé du serveur ; rejette sur refus métier.
 *
 * Un accusé qui n'arrive jamais — serveur arrêté, réseau coupé — doit rejeter
 * lui aussi, sinon un bouton reste bloqué sans que rien ne l'explique.
 */
export function request<E extends keyof Events, T>(
  event: E,
  payload: Parameters<Events[E]>[0],
): Promise<T> {
  if (native !== null) return native.request<T>(event as string, payload);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Le serveur ne répond pas')), ACK_TIMEOUT_MS);
    // La liaison au receveur est indispensable : `emit` lit `this._opts`, et une
    // méthode détachée de sa socket échoue sur chaque appel — silencieusement,
    // ce qui est le pire des deux mondes.
    const emit = (legacy as YamstomSocket).emit.bind(legacy as YamstomSocket) as (
      name: E,
      data: unknown,
      ack: (result: Ack<T>) => void,
    ) => void;
    emit(event, payload, (result) => {
      clearTimeout(timer);
      if (result.ok) resolve(result.data);
      else reject(new Error(result.error));
    });
  });
}
