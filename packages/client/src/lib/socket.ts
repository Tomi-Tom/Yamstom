/** Connexion Socket.IO typée, avec accusés de réception promisifiés. */

import { io, type Socket } from 'socket.io-client';

import {
  type Ack,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@yamstom/engine';

import { socketTarget } from './socket-target.js';

export type YamstomSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Où joindre le canal, décidé au build — voir `socket-target.ts`.
 *
 * Sans adresse, on reste sur l'origine de la page : c'est le cas du
 * développement (Vite relaie) et d'un serveur classique qui sert aussi le
 * client. Avec adresse, le socket vit sur un serveur séparé, ce qui supprime le
 * plafond de durée imposé par un hébergement en fonctions.
 */
const target = socketTarget(import.meta.env as Record<string, unknown>);

// Sans barre finale, l'adresse reste exactement celle de la route hébergée ; et
// `websocket` seul, car le repli en long-polling ne survit pas à un hébergement
// sans état partagé entre deux requêtes.
const options = {
  path: target.path,
  addTrailingSlash: false,
  autoConnect: true,
  transports: ['websocket'],
};

export const socket: YamstomSocket =
  target.url === undefined ? io(options) : io(target.url, options);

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
