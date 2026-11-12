/**
 * Contrat réseau entre le client et le serveur.
 *
 * Le moteur ne connaît que la partie ; tout ce qui touche à la table, au
 * transport et aux accusés de réception vit ici. Un seul fichier décrit les
 * deux sens de la conversation : impossible d'ajouter un évènement d'un côté
 * sans que l'autre cesse de compiler.
 *
 * Ce fichier vit dans le moteur plutôt que dans le serveur pour une raison
 * simple : le client en a besoin autant que lui, et c'est le seul paquet que
 * les deux partagent déjà. Le chemin du canal existe ainsi en un exemplaire
 * unique, et rien ne peut diverger entre `vercel.json`, `api/socket.ts` et le
 * proxy de développement.
 *
 * Le Yams n'a aucune information cachée (R5) : tout le monde voit toutes les
 * grilles. Le serveur envoie quand même `viewFor(state, seat)` plutôt que
 * l'état brut, pour que le client reçoive `preview` et `writable` déjà
 * calculés et n'ait jamais à rejouer une règle.
 */

import type { GameEvent, RoomOptions } from './types.js';
import type { GameView } from './views.js';

/**
 * Chemin du canal Socket.IO en hébergement classique.
 *
 * Valeur par défaut de Socket.IO : le client n'a rien à configurer, et le proxy
 * de développement de Vite la reprend telle quelle.
 */
export const SOCKET_PATH_STANDALONE = '/socket.io';

/**
 * Chemin du canal en hébergement par fonctions (Vercel).
 *
 * La plateforme ne route vers la fonction que les requêtes adressées à sa
 * propre route : le canal doit vivre dessous, sinon rien n'arrive. La valeur
 * est imposée par l'emplacement du fichier `api/socket.ts`.
 */
export const SOCKET_PATH_FUNCTIONS = '/api/socket';

/**
 * Chemin du canal WebSocket natif.
 *
 * Distinct de celui de Socket.IO pour que les deux transports cohabitent le
 * temps de la bascule : on éprouve le nouveau sans retirer l'ancien.
 */
export const CHANNEL_PATH = '/ws';

/**
 * Chemin effectif du canal, déduit de l'environnement.
 *
 * On passe l'environnement en argument plutôt que de lire `process.env` : la
 * fonction reste utilisable depuis un bundle client, et testable sans toucher
 * aux variables du processus.
 */
export function socketPathFor(env: { VERCEL?: string | undefined }): string {
  return env.VERCEL ? SOCKET_PATH_FUNCTIONS : SOCKET_PATH_STANDALONE;
}

/** Une table compte exactement deux places (R1, D1). */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/**
 * Délai de reconnexion, en millisecondes (R135, D17).
 *
 * Pendant ce délai l'état est gelé : aucune phase ne change, aucun essai n'est
 * perdu, et le code déjà soumis par l'adversaire n'est jamais révélé (R137).
 * Passé le délai, le match est perdu par forfait (R138) — sans quoi une table
 * resterait bloquée indéfiniment.
 */
export const RECONNECT_GRACE_MS = 60_000;

/** Réponse d'un accusé de réception : soit la donnée, soit un message d'erreur. */
export type Ack<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

export type RoomStatus = 'lobby' | 'playing' | 'finished';

/** Ce que la table sait d'un joueur, et qui peut être diffusé à tous. */
export interface PlayerInfo {
  /** Identifiant public. Le jeton de reconnexion, lui, ne sort jamais. */
  id: string;
  name: string;
  /** Siège : `0` ou `1`, l'identité du joueur pour le moteur (R2). */
  seat: number;
  connected: boolean;
  isHost: boolean;
  /** Place tenue par un robot en titre, installé par l'hôte. */
  isBot: boolean;
  /**
   * Robot qui joue temporairement à la place d'un joueur absent (délai de
   * reconnexion écoulé) ou inactif (deux tours expirés d'affilée). Le joueur
   * reprend la main en revenant, en jouant, ou par `room:resume`.
   */
  standIn: boolean;
  /**
   * Horodatage serveur de fin du délai de reconnexion, `null` si le joueur est
   * présent. Le client s'en sert pour afficher le compte à rebours d'absence.
   */
  disconnectedUntil: number | null;
}

export interface RoomView {
  code: string;
  status: RoomStatus;
  /**
   * Options de la partie. Modifiables par l'hôte tant qu'on est au salon,
   * figées pour tout le match ensuite (R13, R14, D21).
   */
  options: RoomOptions;
  hostId: string;
  minPlayers: number;
  maxPlayers: number;
  players: PlayerInfo[];
  reconnectGraceMs: number;
  /**
   * Échéance de l'action attendue de chaque siège, dans l'horloge du serveur,
   * ou `null` si ce siège n'a rien à jouer. À comparer à `SyncPayload.serverNow`
   * et jamais à l'horloge du navigateur.
   *
   * Le serveur tient déjà ces minuteries pour reprendre la main sur un joueur
   * absent : sans ce champ, il les tiendrait en secret et le joueur verrait son
   * tour lui passer sous le nez sans le moindre avertissement.
   */
  deadlines: (number | null)[];
  /** Durée pleine de la minuterie courante, pour dessiner une barre qui se vide. */
  deadlineDurationMs: number | null;
}

/**
 * Charge utile de `sync`, unique message d'état du serveur vers le client.
 *
 * `game` est déjà filtré pour le destinataire : c'est une `GameView`, jamais un
 * `GameState`. `events` est filtré par le serveur de la même façon (R127).
 *
 * `serverNow` est la référence de temps : les échéances sont exprimées dans
 * l'horloge du serveur, et le client n'a aucune raison d'avoir la même. En
 * comparant à `serverNow` plutôt qu'à son propre `Date.now()`, il affiche un
 * compte à rebours juste même si sa machine est décalée de plusieurs minutes.
 * C'est aussi le rappel que l'arbitrage du temps appartient au serveur seul
 * (R75, R146, D8).
 */
export interface SyncPayload {
  room: RoomView;
  /** Vue du destinataire sur la partie, `null` tant qu'aucune partie ne court. */
  game: GameView | null;
  /** Évènements produits par la dernière action : le client les anime. */
  events: GameEvent[];
  serverNow: number;
}

export interface NoticePayload {
  message: string;
  tone: 'info' | 'error';
  /** Code machine quand l'avis vient d'une action refusée (R120). */
  code?: string;
}

/** Ce qu'un client reçoit en entrant à une table : sa place et son jeton. */
export interface JoinResult {
  code: string;
  playerId: string;
  /** Secret de reconnexion. Ne doit jamais transiter vers un autre joueur. */
  token: string;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: { name: string; options?: unknown },
    ack: (result: Ack<JoinResult>) => void,
  ) => void;
  'room:join': (
    payload: { code: string; name: string; token?: string },
    ack: (result: Ack<JoinResult>) => void,
  ) => void;
  'room:seat': (payload: { seat: number }, ack: (result: Ack<null>) => void) => void;
  'room:add-bot': (payload: { seat: number }, ack: (result: Ack<null>) => void) => void;
  'room:remove-bot': (payload: { seat: number }, ack: (result: Ack<null>) => void) => void;
  /** Options brutes : le serveur les passe par `sanitizeOptions` (R20). */
  'room:options': (payload: { options: unknown }, ack: (result: Ack<null>) => void) => void;
  'room:start': (payload: Record<string, never>, ack: (result: Ack<null>) => void) => void;
  'room:rematch': (payload: Record<string, never>, ack: (result: Ack<null>) => void) => void;
  'room:leave': (payload: Record<string, never>, ack: (result: Ack<null>) => void) => void;
  /**
   * « Je suis là » : reprend la main sur le robot qui jouait à sa place après
   * deux tours expirés (ou un long silence sans limite de temps). Un lancer ou
   * une inscription font de même.
   */
  'room:resume': (payload: Record<string, never>, ack: (result: Ack<null>) => void) => void;
  /** Lancer les dés. `keep` dit quels dés sont conservés ; le moteur tire (R132). */
  'game:roll': (payload: { keep: boolean[] }, ack: (result: Ack<null>) => void) => void;
  /** Inscrire la main dans une case, y compris à zéro volontairement (R40). */
  'game:score': (payload: { slot: string }, ack: (result: Ack<null>) => void) => void;
}

export interface ServerToClientEvents {
  sync: (payload: SyncPayload) => void;
  notice: (payload: NoticePayload) => void;
}
