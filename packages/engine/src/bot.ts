/**
 * Un adversaire honnête.
 *
 * Il ne lit que la `GameView`, comme un humain : aucun accès à l'état complet,
 * aucun accès au générateur. Tout ce qu'il sait, un joueur attentif le sait
 * aussi — sa grille, la main sur la table, les lancers qui restent.
 *
 * ## Comment il décide
 *
 * Comme un bon joueur, il se demande : « si je garde ceci et relance cela,
 * qu'est-ce que je peux espérer inscrire ? » Il n'y a que 252 mains distinctes
 * de cinq dés (l'ordre ne compte pas, R50), on peut donc faire le calcul
 * exactement, sur les deux relances restantes, en quelques millisecondes.
 *
 * Ce qu'il espère inscrire n'est pas le nombre brut de points. Une case a un
 * **prix** : la remplir maintenant, c'est renoncer à ce qu'elle aurait
 * rapporté plus tard. Inscrire 15 en chance au deuxième tour est un mauvais
 * coup parce qu'une chance rapporte 22 en moyenne quand on la garde pour la
 * fin ; barrer le Yams coûte ce qu'un Yams rapporte en moyenne sur une partie.
 * Et la partie haute vaut plus que ses points tant qu'elle nourrit le bonus
 * des 63.
 *
 * Trois conséquences qu'on voit à la table : il vise le bonus, il garde la
 * chance pour la fin, et il tente le full en gardant 3 + 2 quand la case est
 * libre. En ordre imposé, il vise la case qu'on lui impose — c'est la seule
 * qui compte, et le calcul le sait.
 */

import { contextFor, upperTotal } from './rules.js';
import { scoreFor } from './score.js';
import type { GameView } from './views.js';
import {
  DICE_COUNT,
  EXTRA_YAMS_POINTS,
  FACE_OF,
  UPPER_BONUS_POINTS,
  UPPER_BONUS_THRESHOLD,
  UPPER_SLOTS,
  isUpperSlot,
  type Action,
  type RoomOptions,
  type Sheet,
  type Slot,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Les 252 mains et leurs transitions                                  */
/* ------------------------------------------------------------------ */

/** Une main comme compte de chaque face : `counts[f]` pour f de 1 à 6. */
type Counts = readonly number[];

/**
 * Les tables du calcul, construites une fois pour toutes.
 *
 * Ce qui rend le calcul instantané : l'espérance d'une garde ne dépend que des
 * dés gardés, pas de la main d'où ils viennent. Il n'y a que 462 gardes
 * distinctes (de zéro à cinq dés), et 4 368 issues de relance en tout.
 */
interface Tables {
  /** Les 252 mains, chacune comme cinq dés triés. */
  hands: number[][];
  /** Une clé par multiset (compte de chaque face en base 6), vers son index. */
  handIndex: Map<number, number>;
  /** Les 462 gardes possibles, comptées par face. */
  kept: number[][];
  keptIndex: Map<number, number>;
  /** Issues de chaque garde : `outcomeHand[i]`, `outcomeProbability[i]` pour i dans [start, end). */
  outcomeStart: Int32Array;
  outcomeHand: Int32Array;
  outcomeProbability: Float64Array;
  /** Pour chaque main, les gardes qu'elle permet. */
  keepsOf: Int32Array[];
}

function keyOf(counts: Counts): number {
  let key = 0;
  for (let face = 1; face <= 6; face += 1) key = key * 6 + (counts[face] ?? 0);
  return key;
}

function countsOf(dice: readonly number[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const die of dice) counts[die] = (counts[die] ?? 0) + 1;
  return counts;
}

function sizeOf(counts: Counts): number {
  return counts.reduce((sum, count) => sum + count, 0);
}

/** Toutes les mains triées de `n` dés. */
function multisets(n: number): number[][] {
  const result: number[][] = [];
  const walk = (prefix: number[], min: number): void => {
    if (prefix.length === n) {
      result.push(prefix);
      return;
    }
    for (let face = min; face <= 6; face += 1) walk([...prefix, face], face);
  };
  walk([], 1);
  return result;
}

const FACTORIAL = [1, 1, 2, 6, 24, 120];

/** Probabilité d'obtenir exactement ce multiset en lançant ses dés. */
function multisetProbability(dice: readonly number[]): number {
  const counts = countsOf(dice);
  let ways = FACTORIAL[dice.length] ?? 1;
  for (let face = 1; face <= 6; face += 1) ways /= FACTORIAL[counts[face] ?? 0] ?? 1;
  return ways / 6 ** dice.length;
}

let cached: Tables | null = null;

function tables(): Tables {
  if (cached) return cached;
  const hands = multisets(DICE_COUNT);
  const handIndex = new Map<number, number>();
  hands.forEach((hand, i) => handIndex.set(keyOf(countsOf(hand)), i));

  const kept: number[][] = [];
  const keptIndex = new Map<number, number>();
  for (let n = 0; n <= DICE_COUNT; n += 1) {
    for (const dice of multisets(n)) {
      const counts = countsOf(dice);
      keptIndex.set(keyOf(counts), kept.length);
      kept.push(counts);
    }
  }

  const rolls = [0, 1, 2, 3, 4, 5].map((n) =>
    multisets(n).map((dice) => ({ counts: countsOf(dice), probability: multisetProbability(dice) })),
  );
  const starts: number[] = [];
  const outHands: number[] = [];
  const outProbabilities: number[] = [];
  for (const counts of kept) {
    starts.push(outHands.length);
    for (const roll of rolls[DICE_COUNT - sizeOf(counts)] ?? []) {
      const hand = handIndex.get(keyOf(counts.map((count, f) => count + (roll.counts[f] ?? 0))));
      if (hand === undefined) throw new RangeError('Main introuvable');
      outHands.push(hand);
      outProbabilities.push(roll.probability);
    }
  }
  starts.push(outHands.length);

  const keepsOf = hands.map((hand) => {
    const counts = countsOf(hand);
    const found: number[] = [];
    // Chaque sous-multiset de la main : de 0 à counts[f] dés de chaque face.
    const walk = (face: number, current: number[]): void => {
      if (face > 6) {
        const index = keptIndex.get(keyOf(current));
        if (index === undefined) throw new RangeError('Garde introuvable');
        found.push(index);
        return;
      }
      for (let take = 0; take <= (counts[face] ?? 0); take += 1) {
        const next = [...current];
        next[face] = take;
        walk(face + 1, next);
      }
    };
    walk(1, [0, 0, 0, 0, 0, 0, 0]);
    return Int32Array.from(found);
  });

  cached = {
    hands,
    handIndex,
    kept,
    keptIndex,
    outcomeStart: Int32Array.from(starts),
    outcomeHand: Int32Array.from(outHands),
    outcomeProbability: Float64Array.from(outProbabilities),
    keepsOf,
  };
  return cached;
}

/* ------------------------------------------------------------------ */
/* Le prix des cases                                                   */
/* ------------------------------------------------------------------ */

/**
 * Ce qu'une case rapporte en moyenne quand on la garde pour plus tard.
 *
 * Ordres de grandeur d'un joueur solide sur une partie entière. Inscrire en
 * dessous, c'est perdre au change ; au-dessus, c'est une bonne affaire.
 */
function slotPrice(slot: Slot, options: RoomOptions): number {
  switch (slot) {
    case 'brelan':
      return options.brelanCarreFrancais ? 10 : 20;
    case 'carre':
      return options.brelanCarreFrancais ? 9 : 12;
    case 'full':
      return 21;
    case 'petiteSuite':
      return 26;
    case 'grandeSuite':
      return 28;
    case 'yams':
      return options.yamsJoker ? 22 : 17;
    case 'chance':
      return 30;
    default:
      // Partie haute : on espère y mettre un peu moins de trois dés.
      return isUpperSlot(slot) ? FACE_OF[slot] * 2.6 : 0;
  }
}

/**
 * Chance d'atteindre encore les 63, à la louche.
 *
 * Il manque `needed` points, et il reste à remplir les cases hautes `open`.
 * On compte trois dés par case en moyenne, avec une dispersion d'à peu près
 * un dé : une courbe en S autour de cette attente suffit à donner le bon sens
 * du risque — viser le bonus quand il est jouable, le lâcher quand il ne
 * l'est plus.
 */
function bonusChance(needed: number, open: readonly number[]): number {
  if (needed <= 0) return 1;
  const max = open.reduce((sum, face) => sum + face * DICE_COUNT, 0);
  if (needed > max) return 0;
  const expected = open.reduce((sum, face) => sum + face * 3, 0);
  const spread = Math.sqrt(open.reduce((sum, face) => sum + (face * 1.1) ** 2, 0)) || 1;
  return 1 / (1 + Math.exp(-(expected - needed + 1) / (spread * 0.6)));
}

/** Tout ce qui ne dépend que de la grille, calculé une fois par décision. */
interface Context {
  options: RoomOptions;
  sheet: Sheet;
  writable: readonly Slot[];
  /** Chance actuelle d'avoir le bonus, et sa valeur si on ne touche pas au haut. */
  bonusNow: number;
  bonusLive: boolean;
  /** Faces hautes encore libres. */
  openFaces: number[];
  needed: number;
  /** Combien de tours il reste à ce joueur, celui-ci compris. */
  turnsLeft: number;
  /** Ce qui détermine la valeur des mains : même clé, mêmes valeurs. */
  key: string;
}

function contextOf(view: GameView): Context | null {
  const me = view.players[view.seat];
  if (me === undefined) return null;
  const { options } = view;
  const sheet = me.sheet;
  const openFaces = UPPER_SLOTS.filter((slot) => sheet[slot] === undefined).map(
    (slot) => FACE_OF[slot],
  );
  const needed = UPPER_BONUS_THRESHOLD - upperTotal(sheet);
  const bonusLive = options.bonusSuperieur && !me.upperBonus;
  const turnsLeft = view.slots.filter((slot) => sheet[slot] === undefined).length;
  return {
    options,
    sheet,
    writable: view.writable,
    bonusLive,
    bonusNow: bonusLive ? bonusChance(needed, openFaces) : 0,
    openFaces,
    needed,
    turnsLeft,
    key: JSON.stringify([options, sheet, view.writable, me.upperBonus]),
  };
}

/**
 * Ce que vaut, pour le robot, d'inscrire `points` dans `slot`.
 *
 * Les points, moins le prix de la case — sauf au dernier tour, où il n'y a plus
 * rien à garder pour plus tard — plus ce que l'inscription change à la chance
 * d'avoir le bonus.
 */
function worth(ctx: Context, slot: Slot, points: number): number {
  // Plus il reste de tours, plus une case libre a de chances de bien finir.
  const patience = Math.min(1, (ctx.turnsLeft - 1) / 4);
  let value = points - slotPrice(slot, ctx.options) * patience;
  if (ctx.bonusLive && isUpperSlot(slot)) {
    const face = FACE_OF[slot];
    const after = bonusChance(
      ctx.needed - points,
      ctx.openFaces.filter((open) => open !== face),
    );
    value += UPPER_BONUS_POINTS * (after - ctx.bonusNow);
  }
  return value;
}

/** La meilleure case pour une main, et ce qu'elle vaut. */
function bestScore(
  ctx: Context,
  dice: readonly number[],
  rollIndex: number,
): { slot: Slot; value: number } {
  const score = contextFor(ctx.sheet, dice, ctx.options, rollIndex);
  // Le bonus de 100 tombe quelle que soit la case : il compte pour toutes.
  const extra = score.jokerActive === true ? EXTRA_YAMS_POINTS : 0;
  let best: { slot: Slot; value: number } | null = null;
  for (const slot of ctx.writable) {
    const value = worth(ctx, slot, scoreFor(dice, slot, ctx.options, score)) + extra;
    if (best === null || value > best.value) best = { slot, value };
  }
  if (best === null) throw new RangeError('Aucune case inscriptible');
  return best;
}

/**
 * L'espérance de chaque garde, quand les mains d'après valent `values`.
 */
function keepExpectations(values: Float64Array): Float64Array {
  const { kept, outcomeStart, outcomeHand, outcomeProbability } = tables();
  const result = new Float64Array(kept.length);
  for (let k = 0; k < kept.length; k += 1) {
    let sum = 0;
    const end = outcomeStart[k + 1] ?? 0;
    for (let i = outcomeStart[k] ?? 0; i < end; i += 1) {
      sum += (outcomeProbability[i] ?? 0) * (values[outcomeHand[i] ?? 0] ?? 0);
    }
    result[k] = sum;
  }
  return result;
}

/**
 * La valeur de chaque main, s'il reste `rollsLeft` relances.
 *
 * À zéro relance, c'est la meilleure case. Avec une relance de plus, c'est la
 * meilleure façon de garder, en moyenne sur tout ce que les dés peuvent
 * donner — et garder les cinq revient à s'arrêter là.
 *
 * Ces valeurs ne dépendent que de la grille, pas des dés : on garde le dernier
 * calcul, que la décision suivante du même tour réutilise.
 */
function handValues(ctx: Context, rollsLeft: number): Float64Array {
  const memo = ctx.key === lastKey ? lastValues : [];
  if (ctx.key !== lastKey) {
    lastKey = ctx.key;
    lastValues = memo;
  }
  const known = memo[rollsLeft];
  if (known) return known;

  let values: Float64Array;
  if (rollsLeft === 0) {
    // Un Yams d'une relance future ne tombe plus « du premier coup ».
    values = Float64Array.from(tables().hands, (hand) => bestScore(ctx, hand, 2).value);
  } else {
    const expected = keepExpectations(handValues(ctx, rollsLeft - 1));
    values = Float64Array.from(tables().keepsOf, (options) => {
      let best = -Infinity;
      for (const k of options) best = Math.max(best, expected[k] ?? -Infinity);
      return best;
    });
  }
  memo[rollsLeft] = values;
  return values;
}

let lastKey = '';
let lastValues: Float64Array[] = [];

/** Le masque qui garde, dans la main réelle, les dés comptés dans `kept`. */
function maskFor(dice: readonly number[], kept: Counts): boolean[] {
  const left = [...kept];
  return dice.map((die) => {
    if ((left[die] ?? 0) <= 0) return false;
    left[die] = (left[die] ?? 0) - 1;
    return true;
  });
}

/**
 * La meilleure garde pour la main courante, s'il reste `rollsLeft` lancers.
 *
 * Rend `null` quand garder les cinq dés est le meilleur choix : la main est
 * faite, relancer ne ferait que la risquer.
 */
function bestKeep(ctx: Context, dice: readonly number[], rollsLeft: number, rollIndex: number): {
  mask: boolean[] | null;
  gain: number;
} {
  const { handIndex, keepsOf, kept } = tables();
  const h = handIndex.get(keyOf(countsOf(dice)));
  if (h === undefined) throw new RangeError('Main invalide');
  const expected = keepExpectations(handValues(ctx, rollsLeft - 1));
  const stay = bestScore(ctx, dice, rollIndex).value;

  let best = -1;
  let bestValue = -Infinity;
  for (const k of keepsOf[h] ?? []) {
    const value = expected[k] ?? -Infinity;
    // À égalité, on garde le plus de dés : un joueur ne relance pas pour rien.
    const better =
      value > bestValue + 1e-9 ||
      (Math.abs(value - bestValue) <= 1e-9 && sizeOf(kept[k] ?? []) > sizeOf(kept[best] ?? []));
    if (better) {
      best = k;
      bestValue = value;
    }
  }
  const counts = kept[best];
  // S'arrêter vaut au moins ce que donnerait la meilleure garde.
  if (counts === undefined || sizeOf(counts) === DICE_COUNT || bestValue <= stay + 1e-9) {
    return { mask: null, gain: 0 };
  }
  return { mask: maskFor(dice, counts), gain: bestValue - stay };
}


/** La case que le robot choisirait avec la main courante. */
export function chooseSlot(view: GameView): Slot {
  const ctx = contextOf(view);
  const first = view.writable[0];
  if (first === undefined) throw new RangeError('Aucune case inscriptible');
  if (ctx === null || view.dice.length === 0) return first;
  return bestScore(ctx, view.dice, view.rolls).slot;
}

/**
 * Quels dés garder pour la relance.
 *
 * Rend le masque de la meilleure garde ; s'il ne reste qu'une relance ou
 * aucune, on raisonne sur une seule. Si la main est déjà faite, le masque garde
 * tout — `chooseAction` en déduit qu'il faut inscrire.
 */
export function chooseKeep(view: GameView): boolean[] {
  const ctx = contextOf(view);
  const all = view.dice.map(() => true);
  if (ctx === null || view.dice.length === 0 || ctx.writable.length === 0) return all;
  const { mask } = bestKeep(ctx, view.dice, Math.max(1, view.rollsLeft), view.rolls);
  return mask ?? all;
}

/**
 * Gain espéré minimal pour brûler le quatrième lancer (option mulligan).
 *
 * Il n'y en a qu'un par partie : le robot le garde pour un vrai sauvetage,
 * comme un Yams barré évité ou une grande suite à un dé près.
 */
const MULLIGAN_GAIN = 12;

/** L'action que le robot jouerait maintenant. */
export function chooseAction(view: GameView): Action {
  if (view.rolls === 0) {
    return { type: 'roll', keep: new Array<boolean>(DICE_COUNT).fill(false) };
  }
  const ctx = contextOf(view);
  if (ctx !== null && ctx.writable.length > 0) {
    const mulligan = view.rollsLeft === 0 && (view.players[view.seat]?.mulligans ?? 0) > 0;
    const rollsLeft = mulligan ? 1 : view.rollsLeft;
    if (rollsLeft > 0) {
      const { mask, gain } = bestKeep(ctx, view.dice, rollsLeft, view.rolls);
      if (mask !== null && (!mulligan || gain >= MULLIGAN_GAIN)) return { type: 'roll', keep: mask };
    }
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
