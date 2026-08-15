/**
 * Ce qui découle des règles sans être un calcul de case : quelles cases
 * existent, lesquelles sont inscriptibles, où en est une grille, qui gagne.
 */

import { scoreFor, isYams, type ScoreContext } from './score.js';
import {
  FAST_REMOVED,
  SLOTS,
  UPPER_BONUS_POINTS,
  UPPER_BONUS_THRESHOLD,
  UPPER_SLOTS,
  EXTRA_YAMS_POINTS,
  elementAt,
  isUpperSlot,
  type PlayerState,
  type RoomOptions,
  type Sheet,
  type Slot,
} from './types.js';

export const DEFAULT_OPTIONS: RoomOptions = {
  bonusSuperieur: true,
  yamsJoker: false,
  grilleRapide: false,
  ordreLibre: true,
};

/** Les cases réellement en jeu, dans l'ordre canonique (R30, R112c). */
export function slotsFor(options: RoomOptions): readonly Slot[] {
  if (!options.grilleRapide) return SLOTS;
  return SLOTS.filter((slot) => !FAST_REMOVED.includes(slot));
}

/** Nombre de tours d'une partie : autant que de cases (R32). */
export function turnsFor(options: RoomOptions): number {
  return slotsFor(options).length;
}

export function isPlayableSlot(slot: Slot, options: RoomOptions): boolean {
  return slotsFor(options).includes(slot);
}

/** Les cases encore vides d'une grille, dans l'ordre canonique. */
export function emptySlots(sheet: Sheet, options: RoomOptions): Slot[] {
  return slotsFor(options).filter((slot) => sheet[slot] === undefined);
}

export function isSheetComplete(sheet: Sheet, options: RoomOptions): boolean {
  return emptySlots(sheet, options).length === 0;
}

/**
 * La case dans laquelle ce joueur a le droit d'inscrire.
 *
 * En inscription libre, n'importe quelle case vide ; sinon la première vide de
 * l'ordre canonique, et elle seule (R114). Le joker ne permet pas de sauter une
 * case : il agit sur la valeur, pas sur le droit d'inscrire (R117).
 */
export function writableSlots(sheet: Sheet, options: RoomOptions): Slot[] {
  const empty = emptySlots(sheet, options);
  if (options.ordreLibre) return empty;
  const first = empty[0];
  return first === undefined ? [] : [first];
}

/** Somme des cases de la partie haute déjà remplies (R54). */
export function upperTotal(sheet: Sheet): number {
  return UPPER_SLOTS.reduce((sum, slot) => sum + (sheet[slot] ?? 0), 0);
}

/** Le bonus supérieur est-il acquis maintenant ? (R54, R58, R111) */
export function hasUpperBonus(sheet: Sheet, options: RoomOptions): boolean {
  return options.bonusSuperieur && upperTotal(sheet) >= UPPER_BONUS_THRESHOLD;
}

/** Somme des cases de la partie basse déjà remplies. */
export function lowerTotal(sheet: Sheet, options: RoomOptions): number {
  return slotsFor(options)
    .filter((slot) => !isUpperSlot(slot))
    .reduce((sum, slot) => sum + (sheet[slot] ?? 0), 0);
}

/** Total général : haute + bonus + basse + bonus de Yams supplémentaires (R102). */
export function totalFor(player: PlayerState, options: RoomOptions): number {
  const bonus = player.upperBonus ? UPPER_BONUS_POINTS : 0;
  return (
    upperTotal(player.sheet) +
    bonus +
    lowerTotal(player.sheet, options) +
    player.extraYams * EXTRA_YAMS_POINTS
  );
}

/**
 * Le joker s'applique-t-il à cette main pour ce joueur ?
 *
 * Il faut l'option, un Yams sur la table, et surtout que la case `yams` ait
 * déjà été remplie **avec 50**. Une case `yams` barrée à zéro n'ouvre aucun
 * droit (R113d) ; une case encore vide non plus (R113e).
 */
export function jokerApplies(sheet: Sheet, dice: readonly number[], options: RoomOptions): boolean {
  return options.yamsJoker && isYams(dice) && sheet.yams === 50;
}

/** Contexte de calcul pour ce joueur et cette main. */
export function contextFor(
  sheet: Sheet,
  dice: readonly number[],
  options: RoomOptions,
): ScoreContext {
  return { jokerActive: jokerApplies(sheet, dice, options) };
}

/** Ce que rapporterait chaque case encore vide avec la main courante (R136). */
export function previewFor(
  sheet: Sheet,
  dice: readonly number[],
  options: RoomOptions,
): Partial<Record<Slot, number>> {
  if (dice.length === 0) return {};
  const ctx = contextFor(sheet, dice, options);
  const preview: Partial<Record<Slot, number>> = {};
  for (const slot of emptySlots(sheet, options)) {
    preview[slot] = scoreFor(dice, slot, options, ctx);
  }
  return preview;
}

/**
 * La case la plus rentable pour cette main, à égalité la première dans l'ordre
 * canonique (R151). Sert au tour joué d'office après expiration.
 */
export function bestSlotFor(sheet: Sheet, dice: readonly number[], options: RoomOptions): Slot {
  const candidates = writableSlots(sheet, options);
  const first = candidates[0];
  if (first === undefined) throw new RangeError('Aucune case libre : la grille est pleine');

  const ctx = contextFor(sheet, dice, options);
  let best = first;
  let bestPoints = scoreFor(dice, first, options, ctx);
  for (const slot of candidates.slice(1)) {
    const points = scoreFor(dice, slot, options, ctx);
    if (points > bestPoints) {
      best = slot;
      bestPoints = points;
    }
  }
  return best;
}

/** Les sièges au plus haut total, triés (R104). */
export function winnersOf(players: readonly PlayerState[], options: RoomOptions): number[] {
  const totals = players.map((player) => totalFor(player, options));
  const best = Math.max(...totals);
  return totals.flatMap((score, seat) => (score === best ? [seat] : []));
}

export function totalsOf(players: readonly PlayerState[], options: RoomOptions): number[] {
  return players.map((player) => totalFor(player, options));
}

/** Le siège qui joue après celui-ci, et le tour associé. */
export function nextSeat(current: number, count: number): { seat: number; wrapped: boolean } {
  const seat = (current + 1) % count;
  return { seat, wrapped: seat === 0 };
}

export function playerAt(players: readonly PlayerState[], seat: number): PlayerState {
  return elementAt(players, seat, 'Siège');
}
