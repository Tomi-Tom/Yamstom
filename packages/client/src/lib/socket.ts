/** Connexion Socket.IO typée, avec accusés de réception promisifiés. */

import { io, type Socket } from 'socket.io-client';

import {
  SOCKET_PATH_STANDALONE,
  type Ack,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@yamstom/engine';

export type YamstomSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Chemin du canal temps réel.
 *
 * En développement, Vite relaie `/socket.io` vers le serveur local, et un
 * hébergement classique sert le client depuis la même origine : la valeur par
 * défaut du protocole convient. Un hébergement par fonctions impose au
 * contraire de vivre sous la route de la fonction, d'où la variable de build
 * posée par `vercel.json`.
 */
function socketPath(): string {
  const configured: unknown = import.meta.env.VITE_SOCKET_PATH;
  return typeof configured === 'string' && configured.length > 0
    ? configured
    : SOCKET_PATH_STANDALONE;
}

// Sans barre finale, l'adresse reste exactement celle de la route hébergée ; et
// `websocket` seul, car le repli en long-polling ne survit pas à un hébergement
// sans état partagé entre deux requêtes.
export const socket: YamstomSocket = io({
  path: socketPath(),
  addTrailingSlash: false,
  autoConnect: true,
  transports: ['websocket'],
});

type Events = ClientToServerEvents;

/** Au-delà, on considère que le serveur ne répondra plus. */
export const ACK_TIMEOUT_MS = 8_000;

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
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Le serveur ne répond pas')), ACK_TIMEOUT_MS);
    // La liaison au receveur est indispensable : `emit` lit `this._opts`, et une
    // méthode détachée de sa socket échoue sur chaque appel — silencieusement,
    // ce qui est le pire des deux mondes.
    const emit = socket.emit.bind(socket) as (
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
