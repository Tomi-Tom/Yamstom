/**
 * La connexion au salon : un WebSocket natif, enveloppé par le canal du moteur
 * (accusés corrélés, délai de garde, reconnexion). L'adresse est décidée par
 * `socket-target.ts`.
 */

import { Channel, type ClientToServerEvents, type SocketLike } from '@yamstom/engine';

import { channelUrl } from './socket-target.js';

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

export const socket = new Channel(() =>
  adapt(channelUrl(import.meta.env as Record<string, unknown>, globalThis.location)),
);

type Events = ClientToServerEvents;

/**
 * Émet un évènement et attend l'accusé du serveur ; rejette sur refus métier,
 * sur silence prolongé et sur coupure (voir `Channel.request`).
 */
export function request<E extends keyof Events, T>(
  event: E,
  payload: Parameters<Events[E]>[0],
): Promise<T> {
  return socket.request<T>(event, payload);
}
