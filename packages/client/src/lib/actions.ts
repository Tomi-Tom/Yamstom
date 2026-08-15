/** Actions utilisateur : le seul endroit du client qui parle au serveur. */

import { DICE_COUNT, type GameView, type JoinResult, type RoomOptions, type Slot } from '@yamstom/engine';

import { forgetToken, loadToken, saveName, saveToken } from './identity.js';
import { goHome, goToTable } from './router.js';
import { request } from './socket.js';
import { useStore } from './store.js';

/**
 * Une seule action de jeu à la fois.
 *
 * Sans ce garde-fou, un double clic — ou la touche Entrée maintenue — part deux
 * fois, et la seconde revient en « ce n'est pas votre tour ». Le verrou porte
 * une échéance plutôt qu'un simple drapeau : un drapeau resté bloqué
 * interdirait de jouer pour le reste de la partie, sans rien dire.
 */
const ACTION_LOCK_MS = 8_000;
let busyUntil = 0;

function notify(error: unknown): void {
  const message = error instanceof Error ? error.message : 'Action impossible';
  useStore.getState().pushNotice(message, 'error');
}

/** Exécute une action et signale l'échec au joueur sans casser l'interface. */
async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
  try {
    return await task();
  } catch (error) {
    notify(error);
    return undefined;
  }
}

/** Comme `run`, mais ignore l'appel si une action de jeu est déjà en vol. */
async function runOnce<T>(task: () => Promise<T>): Promise<T | undefined> {
  if (Date.now() < busyUntil) return undefined;
  busyUntil = Date.now() + ACTION_LOCK_MS;
  try {
    return await run(task);
  } finally {
    busyUntil = 0;
  }
}

/* ------------------------------------------------------------------ */
/* La table                                                            */
/* ------------------------------------------------------------------ */

export async function createTable(
  name: string,
  options: RoomOptions,
): Promise<string | undefined> {
  saveName(name);
  const result = await run(() =>
    request<'room:create', JoinResult>('room:create', { name, options }),
  );
  if (result === undefined) return undefined;
  saveToken(result.code, result.token);
  useStore.getState().setPlayerId(result.playerId);
  goToTable(result.code);
  return result.code;
}

export async function joinTable(code: string, name: string): Promise<string | undefined> {
  saveName(name);
  const normalized = code.trim().toUpperCase();
  const token = loadToken(normalized);
  const result = await run(() =>
    request<'room:join', JoinResult>('room:join', {
      code: normalized,
      name,
      // `token` absent plutôt que `undefined` : le serveur distingue « je
      // reviens » de « j'arrive », et une clé présente à vide brouillerait ça.
      ...(token === undefined ? {} : { token }),
    }),
  );
  if (result === undefined) return undefined;
  saveToken(result.code, result.token);
  useStore.getState().setPlayerId(result.playerId);
  goToTable(result.code);
  return result.code;
}

/**
 * Installer un robot.
 *
 * Le protocole déclare un `seat` que `RoomManager.addBot` n'utilise pas : le
 * serveur pose toujours le robot au plus petit siège libre. On envoie donc le
 * siège demandé pour rester dans le type, sans jamais promettre au joueur que
 * le robot s'assiéra précisément là. Voir la note de rendu.
 */
export const addBot = (seat: number) =>
  run(() => request<'room:add-bot', null>('room:add-bot', { seat }));

export const removeBot = (seat: number) =>
  run(() => request<'room:remove-bot', null>('room:remove-bot', { seat }));

export const updateOptions = (options: RoomOptions) =>
  run(() => request<'room:options', null>('room:options', { options }));

export const startGame = () => run(() => request<'room:start', null>('room:start', {}));

export const rematch = () => run(() => request<'room:rematch', null>('room:rematch', {}));

export async function leaveTable(): Promise<void> {
  const code = useStore.getState().room?.code;
  await run(() => request<'room:leave', null>('room:leave', {}));
  // On part volontairement : garder le jeton ferait reprendre la place tout
  // seul au prochain chargement du lien, ce qui n'est pas ce qu'on a demandé.
  if (code !== undefined) forgetToken(code);
  useStore.getState().reset();
  goHome();
}

/* ------------------------------------------------------------------ */
/* Le jeu                                                              */
/* ------------------------------------------------------------------ */

/**
 * Relancer. `keep[i] = true` conserve le dé de la position `i` (R22, R23).
 *
 * Le client n'envoie jamais de valeurs : le moteur tire, et lui seul (R132).
 * L'écran peut donc lancer son culbutage avant la réponse — optimisme sur le
 * geste — mais jamais tirer une face de son côté.
 */
export const roll = (keep: readonly boolean[]) =>
  runOnce(() => request<'game:roll', null>('game:roll', { keep: [...keep] }));

/** Inscrire la main dans une case, y compris volontairement à zéro (R40). */
export const score = (slot: Slot) =>
  runOnce(() => request<'game:score', null>('game:score', { slot }));

/** Le masque du premier lancer : rien à garder, rien n'a encore été tiré (R20). */
const FIRST_ROLL: boolean[] = new Array<boolean>(DICE_COUNT).fill(false);

/**
 * Empreinte du tour dont le premier lancer est déjà parti.
 *
 * Le double montage de `StrictMode`, un `sync` qui repasse, une reconnexion :
 * trois façons de déclencher deux fois le même premier lancer. Le second
 * partirait comme une relance et brûlerait un lancer du joueur. On mémorise
 * donc ce qui a déjà été envoyé.
 */
let autoRolled: string | null = null;

/**
 * Le premier lancer, envoyé sans attendre de clic.
 *
 * R20 interdit de garder le moindre dé au premier lancer : ce clic ne porte
 * aucune décision, c'est un péage. À six joueurs et treize tours, c'est 78
 * clics vides par partie, chacun avec son aller-retour réseau. Le supprimer est
 * le gain le plus élevé pour le coût le plus faible de tout cet écran.
 *
 * Rend `true` si un lancer a effectivement été demandé.
 */
export function autoFirstRoll(game: GameView | null): boolean {
  if (game === null || game.over || !game.myTurn || game.rolls !== 0) return false;
  const key = `${String(game.seat)}:${String(game.turn)}`;
  if (autoRolled === key) return false;
  autoRolled = key;
  void roll(FIRST_ROLL);
  return true;
}

/** Oublie le premier lancer déjà parti : nouvelle partie, nouvelle table. */
export function forgetAutoRoll(): void {
  autoRolled = null;
}
