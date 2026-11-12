/**
 * Le calcul des cases.
 *
 * C'est le cœur du Yams, et l'endroit où se logent toutes les erreurs de
 * débutant : un carré est aussi un brelan, une grande suite est aussi une
 * petite suite, mais cinq dés identiques ne font pas un full. Chaque cas est
 * énoncé dans docs/RULES.md §5 et cité par les tests.
 *
 * Tout se déduit du multiset des cinq dés (R50), jamais de leur ordre.
 */

import { DICE_COUNT, FACE_OF, isUpperSlot, type RoomOptions, type Slot } from './types.js';

/** Contexte facultatif, pour le seul cas du joker (R135). */
export interface ScoreContext {
  /**
   * Vrai quand la main est un Yams supplémentaire et que le joker s'applique :
   * la case `yams` est déjà remplie avec un Yams (50 ou 100) et l'option est
   * active (R113).
   */
  jokerActive?: boolean;
  /**
   * Rang du lancer qui a produit cette main, de 1 à 3.
   *
   * Ne sert qu'à l'option `yamsSec` : un Yams obtenu du premier coup vaut
   * davantage. Sans lui, on applique le barème de base — l'aperçu doit donc le
   * passer, sans quoi il annoncerait 50 là où le joueur marquera 100.
   */
  rollIndex?: number;
}

/** Occurrences de chaque face, indexées de 1 à 6. L'index 0 reste inutilisé. */
function tally(dice: readonly number[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const die of dice) {
    const slot = counts[die];
    if (slot === undefined) throw new RangeError(`Dé hors domaine : ${String(die)}`);
    counts[die] = slot + 1;
  }
  return counts;
}

function total(dice: readonly number[]): number {
  return dice.reduce((sum, die) => sum + die, 0);
}

/** Vrai si une face apparaît au moins `times` fois. */
function hasOfAKind(counts: readonly number[], times: number): boolean {
  return counts.some((count) => count >= times);
}

/**
 * La distribution des occurrences, triée : `[2,3]` pour un full, `[1,4]` pour
 * un carré isolé, `[5]` pour un Yams.
 *
 * Le full veut EXACTEMENT trois plus deux sur deux faces distinctes. Le tester
 * avec « au moins 3 et au moins 2 » est le piège classique : une face à quatre
 * occurrences satisfait les deux conditions à elle seule.
 */
function shape(counts: readonly number[]): number[] {
  return counts.filter((count) => count > 0).sort((a, b) => a - b);
}

function isFullShape(counts: readonly number[]): boolean {
  const parts = shape(counts);
  return parts.length === 2 && parts[0] === 2 && parts[1] === 3;
}

/** Les faces `1..6` présentes au moins une fois, comme ensemble. */
function facesPresent(counts: readonly number[]): Set<number> {
  const faces = new Set<number>();
  for (let face = 1; face <= 6; face += 1) {
    const count = counts[face];
    if (count !== undefined && count > 0) faces.add(face);
  }
  return faces;
}

/**
 * La plus haute face présente au moins `times` fois, ou zéro.
 *
 * Sert au barème français, où le brelan ne paie que ses propres dés : encore
 * faut-il savoir de quelle face il s'agit. « La plus haute » tranche le cas
 * d'une main comme [2,2,2,5,5] avec un seuil de deux.
 */
function kindFace(counts: readonly number[], times: number): number {
  for (let face = 6; face >= 1; face -= 1) {
    if ((counts[face] ?? 0) >= times) return face;
  }
  return 0;
}

/** Vrai si les faces présentes contiennent la suite `start..start+length-1`. */
function containsRun(faces: ReadonlySet<number>, start: number, length: number): boolean {
  for (let face = start; face < start + length; face += 1) {
    if (!faces.has(face)) return false;
  }
  return true;
}

/** Une main valide : cinq entiers de 1 à 6. */
export function isValidHand(dice: readonly number[]): boolean {
  return (
    dice.length === DICE_COUNT &&
    dice.every((die) => Number.isInteger(die) && die >= 1 && die <= 6)
  );
}

/** Vrai si les cinq dés montrent la même face (R83). */
export function isYams(dice: readonly number[]): boolean {
  const first = dice[0];
  if (first === undefined) return false;
  return dice.length === DICE_COUNT && dice.every((die) => die === first);
}

/**
 * Ce que rapporterait `slot` avec cette main.
 *
 * Publique et sans état (R134) : le client s'en sert pour afficher en grisé la
 * valeur de chaque case libre, ce qui est l'aide de jeu la plus utile du Yams.
 * Une aide calculée ailleurs finirait par mentir ; celle-ci ne peut pas.
 */
export function scoreFor(
  dice: readonly number[],
  slot: Slot,
  options: RoomOptions,
  ctx: ScoreContext = {},
): number {
  if (!isValidHand(dice)) throw new RangeError('Main invalide : cinq dés de 1 à 6 attendus');

  const counts = tally(dice);
  const sum = total(dice);
  const faces = facesPresent(counts);

  // Le joker ne concerne que la partie basse, et jamais la partie haute (R113c).
  const joker = ctx.jokerActive === true && options.yamsJoker && isYams(dice);

  if (isUpperSlot(slot)) {
    const face = FACE_OF[slot];
    const count = counts[face] ?? 0;
    return face * count;
  }

  switch (slot) {
    // « Au moins trois » se lit littéralement : un carré et un Yams en sont (R64).
    // Le barème français ne paie que les trois dés du brelan, pas les cinq.
    case 'brelan':
      if (!hasOfAKind(counts, 3)) return 0;
      return options.brelanCarreFrancais ? 3 * kindFace(counts, 3) : sum;

    // Le cinquième dé compte, sauf au barème français (R66).
    case 'carre':
      if (!hasOfAKind(counts, 4)) return 0;
      return options.brelanCarreFrancais ? 4 * kindFace(counts, 4) : sum;

    // Exactement 3 + 2 sur deux faces distinctes : cinq identiques n'en sont pas,
    // sauf jokerisés (R69, R72bis, R113a).
    case 'full':
      if (joker) return 25;
      return isFullShape(counts) ? 25 : 0;

    // Quatre faces consécutives, le cinquième dé est libre et peut doubler (R74).
    case 'petiteSuite':
      if (joker) return 30;
      return containsRun(faces, 1, 4) || containsRun(faces, 2, 4) || containsRun(faces, 3, 4)
        ? 30
        : 0;

    // Cinq faces consécutives : un doublon suffit à la casser (R79).
    case 'grandeSuite':
      if (joker) return 40;
      return containsRun(faces, 1, 5) || containsRun(faces, 2, 5) ? 40 : 0;

    // Cinquante, quelle que soit la face (R84) — cent si l'option « Yams sec »
    // est active et que la main est tombée du premier coup.
    case 'yams': {
      if (!isYams(dice)) return 0;
      const dry = options.yamsSec && ctx.rollIndex === 1;
      return dry ? 100 : 50;
    }

    // La seule case qui ne peut jamais valoir zéro (R88).
    case 'chance':
      return sum;
  }
}

/**
 * Le full en règle stricte, sans joker.
 *
 * Extrait pour que les tests puissent citer R69 sans passer d'options.
 */
export function isFull(dice: readonly number[]): boolean {
  return isFullShape(tally(dice));
}
