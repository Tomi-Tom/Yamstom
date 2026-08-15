/**
 * Un adversaire honnête.
 *
 * Il ne lit que la `GameView`, comme un humain : aucun accès à l'état complet,
 * aucun accès au générateur. Sa stratégie est volontairement lisible plutôt
 * qu'optimale — un joueur raisonnable, pas un solveur.
 */

import { scoreFor } from './score.js';
import type { GameView } from './views.js';
import type { Action, Slot } from './types.js';
import { FACE_OF, isUpperSlot, DICE_COUNT } from './types.js';

/** La face la plus représentée dans la main, à égalité la plus haute. */
function dominantFace(dice: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  let best = 6;
  let bestCount = 0;
  for (const [face, count] of counts) {
    if (count > bestCount || (count === bestCount && face > best)) {
      best = face;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Ce que vaut une case pour le robot, au-delà de ses points bruts.
 *
 * Deux corrections suffisent à le rendre crédible : la partie haute vaut plus
 * que ses points quand elle nourrit le bonus de 63, et barrer une case chère
 * pour zéro doit rester un dernier recours.
 */
function appeal(view: GameView, slot: Slot, points: number): number {
  const me = view.players[view.seat];
  if (me === undefined) return points;

  if (isUpperSlot(slot) && view.options.bonusSuperieur && !me.upperBonus) {
    // Trois dés d'une face, c'est le rythme qui mène au bonus. Au-delà, on
    // prend de l'avance ; en dessous, on hypothèque le bonus.
    const face = FACE_OF[slot];
    return points + (points - face * 3) * 1.5;
  }
  // Une case barrée à zéro coûte d'autant plus cher qu'elle rapportait gros.
  if (points === 0) {
    const worst: Partial<Record<Slot, number>> = { yams: -40, grandeSuite: -25, carre: -15 };
    return worst[slot] ?? -5;
  }
  return points;
}

/** La case que le robot choisirait avec la main courante. */
export function chooseSlot(view: GameView): Slot {
  const candidates = view.writable;
  const first = candidates[0];
  if (first === undefined) throw new RangeError('Aucune case inscriptible');

  let best = first;
  let bestValue = appeal(view, first, view.preview[first] ?? 0);
  for (const slot of candidates.slice(1)) {
    const value = appeal(view, slot, view.preview[slot] ?? 0);
    if (value > bestValue) {
      best = slot;
      bestValue = value;
    }
  }
  return best;
}

/**
 * Quels dés garder.
 *
 * Le robot poursuit la face qu'il a déjà le plus souvent, sauf s'il tient
 * quatre faces consécutives : dans ce cas la suite vaut mieux que le tas.
 */
export function chooseKeep(view: GameView): boolean[] {
  const { dice } = view;
  const faces = new Set(dice);
  const runStart = [1, 2, 3].find((start) =>
    [0, 1, 2, 3].every((offset) => faces.has(start + offset)),
  );

  if (runStart !== undefined && view.preview.grandeSuite !== undefined) {
    // On garde un exemplaire de chaque face de la suite, on relance le reste.
    const needed = new Set([runStart, runStart + 1, runStart + 2, runStart + 3]);
    return dice.map((die) => {
      if (!needed.has(die)) return false;
      needed.delete(die);
      return true;
    });
  }

  const face = dominantFace(dice);
  return dice.map((die) => die === face);
}

/** L'action que le robot jouerait maintenant. */
export function chooseAction(view: GameView): Action {
  if (view.rolls === 0) {
    return { type: 'roll', keep: new Array<boolean>(DICE_COUNT).fill(false) };
  }
  // Un Yams ou une grande suite ne se relancent pas.
  const done = view.preview.yams === 50 || view.preview.grandeSuite === 40;
  if (view.rollsLeft > 0 && !done) {
    const keep = chooseKeep(view);
    if (keep.some((flag) => !flag)) return { type: 'roll', keep };
  }
  return { type: 'score', slot: chooseSlot(view) };
}

/** Le meilleur score atteignable, utile aux tests et à l'affichage. */
export function bestPreview(view: GameView): { slot: Slot; points: number } | null {
  let best: { slot: Slot; points: number } | null = null;
  for (const slot of view.writable) {
    const points = view.preview[slot] ?? 0;
    if (best === null || points > best.points) best = { slot, points };
  }
  return best;
}

export { scoreFor };
