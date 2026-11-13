/**
 * Tempo de la table, partagé par le serveur et le client.
 *
 * Le client retient chaque envoi du serveur le temps de le montrer : les dés
 * roulent puis se posent, le chiffre s'inscrit, la main passe au voisin. Le
 * serveur, lui, décide quand un robot joue. Tant que ces deux horloges vivaient
 * chacune de leur côté, un robot pouvait relancer pendant que ses dés
 * roulaient encore à l'écran, et une fête de Yams se faisait couper par le tour
 * suivant.
 *
 * Ce fichier est la seule source de ces durées. Le serveur attend
 * `displayHold(évènements)` **puis** le temps de réflexion du robot ; le client
 * retient l'affichage pendant ces mêmes durées (`eventHold`, évènement par
 * évènement, dans l'ordre : au Yams, ils se jouent l'un après l'autre).
 *
 * Toutes les valeurs sont en millisecondes. Elles suivent l'audit du rythme
 * (`_suivi/rapports/yamstom-audit-regles.md`, « Tableau moment → durée »).
 */

import { isPlayableSlot } from './rules.js';
import { isFull, isYams } from './score.js';
import { DICE_COUNT, type GameEvent, type RoomOptions, type Sheet } from './types.js';

/** Le lancer, dé par dé. */
export const DICE_PACE = {
  /**
   * Culbutage et atterrissage d'un dé. 740 ms, et le cinquième se pose à
   * 1 000 ms : le lancer de l'Atelier (décision de Tom, 13 nov.). À 760 ms, les
   * dés en buis n'avaient pas le temps de rouler sur la fonte.
   */
  tumble: 740,
  /** Décalage entre deux dés d'un même jet : ils ne tombent pas en bloc. */
  stagger: 65,
  /**
   * La garde d'un autre joueur, montrée seule avant sa relance : ses dés
   * gardés s'enfoncent, puis les autres partent. Sans ce temps, on ne lit pas
   * « il garde les trois 5 », qui est tout le spectacle du Yams.
   */
  keep: 280,
} as const;

/** Du premier dé lancé au dernier posé. */
export const THROW_MS = DICE_PACE.tumble + (DICE_COUNT - 1) * DICE_PACE.stagger;

/** Les belles mains, de la plus rare à la plus commune. */
export type Combo = 'yams' | 'grandeSuite' | 'carre' | 'full' | 'petiteSuite' | 'brelan';

/**
 * Ce qu'on ajoute au jet quand les dés tombent sur une belle main.
 *
 * Le moment du Yams, c'est quand les cinq dés se posent identiques, pas quand
 * on l'inscrit. Seules les mains rares ont droit à un accent : une petite
 * suite ou un brelan tombent trop souvent pour qu'on les fête.
 */
export const COMBO_MS: Record<Combo, number> = {
  /**
   * Le Yams a sa scène plein écran (13 nov.) : les dés sautent et s'alignent,
   * la presse frappe « YAMS ! », la table tremble, le « +50 » rebondit. Elle
   * dure 2,2 s, et personne ne joue pendant ce temps.
   */
  yams: 2200,
  grandeSuite: 350,
  carre: 200,
  full: 200,
  petiteSuite: 0,
  brelan: 0,
};

/** Temps de pose de chaque évènement du moteur, hors jet de dés. */
export const EVENT_HOLD: Record<GameEvent['type'], number> = {
  /**
   * La main passe au voisin : la couleur et le gobelet glissent vers lui. En
   * spectateur surtout, l'encre suivie des dés suivants en 560 ms était abrupte.
   */
  'turn-started': 350,
  /** Le jet lui-même ; la garde et l'accent s'y ajoutent (voir `rollHold`). */
  'dice-rolled': THROW_MS,
  /** Un chiffre s'inscrit : l'encre (250 ms) sèche, et c'est tout. */
  'slot-scored': 420,
  /** Les 63 franchis : la règle la plus mal comprise du Yams mérite sa seconde. */
  'bonus-earned': 900,
  /** Un Yams supplémentaire : cent points. */
  'yams-bonus': 1100,
  /** Un tour joué d'office : il faut le temps de comprendre ce qui s'est passé. */
  'turn-passed': 900,
  /** Fin de partie : on tient l'écran avant le classement. */
  'game-over': 1600,
};

/** Un Yams inscrit en case Yams : la fête tient jusqu'au bout, pas 420 ms. */
export const YAMS_SCORED_MS = 1100;

/**
 * La plus belle main que forment ces dés, ou `null`.
 *
 * Indépendante de la grille : on fête ce qui tombe, pas ce qu'on en fera.
 * Un Yams n'est pas un full (R72bis), mais c'est aussi un carré et un brelan ;
 * on ne rend que le plus beau nom.
 */
export function comboOf(dice: readonly number[]): Combo | null {
  if (dice.length !== DICE_COUNT) return null;
  if (isYams(dice)) return 'yams';
  const faces = new Set(dice);
  const has = (start: number, length: number): boolean =>
    Array.from({ length }, (_, i) => start + i).every((face) => faces.has(face));
  if (has(1, 5) || has(2, 5)) return 'grandeSuite';
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  const most = Math.max(...counts.values());
  if (most >= 4) return 'carre';
  if (isFull(dice)) return 'full';
  if (has(1, 4) || has(2, 4) || has(3, 4)) return 'petiteSuite';
  if (most >= 3) return 'brelan';
  return null;
}

/**
 * La belle main d'une main, et si sa case est encore libre chez qui l'a tirée.
 *
 * `fresh` permet de doser la fête : un full tombé quand la case full est déjà
 * remplie mérite un clin d'œil, pas un feu d'artifice. Un Yams se fête
 * toujours.
 */
export interface ComboInfo {
  name: Combo;
  fresh: boolean;
}

export function comboInfo(
  dice: readonly number[],
  sheet: Sheet,
  options: RoomOptions,
): ComboInfo | null {
  const name = comboOf(dice);
  if (name === null) return null;
  return { name, fresh: isPlayableSlot(name, options) && sheet[name] === undefined };
}

/**
 * Quand montrer le résultat d'un jet, et combien de temps le fêter.
 *
 * Tout arrive d'un bloc par le réseau : la main, l'aperçu des cases, la belle
 * main. Le client ne doit rien en montrer pendant le roulis — ni chiffre dans
 * la grille, ni bandeau — mais seulement quand le dernier dé se pose, à
 * `landsAtMs` du début du battement. La fête dure ensuite `celebrateMs`.
 */
export function rollReveal(
  event: Extract<GameEvent, { type: 'dice-rolled' }>,
  watcher?: number,
): { landsAtMs: number; combo: Combo | null; celebrateMs: number } {
  const combo = comboOf(event.dice);
  const showsKeep = event.rollIndex > 1 && event.seat !== watcher && event.kept.some(Boolean);
  return {
    landsAtMs: (showsKeep ? DICE_PACE.keep : 0) + THROW_MS,
    combo,
    celebrateMs: combo ? COMBO_MS[combo] : 0,
  };
}

/**
 * Durée d'un jet à l'écran, garde et accent compris.
 *
 * `watcher` est le siège qui regarde : son propre jet n'a pas de battement de
 * garde (il vient de toucher ses dés, il sait ce qu'il garde). Le serveur, qui
 * doit attendre le plus lent des écrans, passe `undefined` : la garde compte.
 */
export function rollHold(
  event: Extract<GameEvent, { type: 'dice-rolled' }>,
  watcher?: number,
): number {
  const { landsAtMs, celebrateMs } = rollReveal(event, watcher);
  return landsAtMs + celebrateMs;
}

/** Durée de pose d'un évènement pour ce spectateur. */
export function eventHold(event: GameEvent, watcher?: number): number {
  switch (event.type) {
    case 'dice-rolled':
      return rollHold(event, watcher);
    case 'slot-scored':
      return event.slot === 'yams' && event.points > 0 ? YAMS_SCORED_MS : EVENT_HOLD['slot-scored'];
    default:
      return EVENT_HOLD[event.type];
  }
}

/**
 * Pause d'affichage d'un envoi du serveur : la somme des poses, parce que les
 * évènements d'un même envoi se jouent l'un après l'autre (le chiffre s'inscrit,
 * puis le bonus tombe, puis la main passe).
 */
export function displayHold(events: readonly GameEvent[], watcher?: number): number {
  return events.reduce((sum, event) => sum + eventHold(event, watcher), 0);
}

// ── Réflexion des robots ────────────────────────────────────────────────────

/**
 * Temps de réflexion simulé, selon la nature de la décision : [min, max[.
 *
 * Il s'ajoute à `displayHold` : le robot commence à réfléchir quand ses dés
 * sont posés, pas pendant qu'ils roulent.
 */
export const THINKING = {
  /** Le premier lancer : rien à décider, on prend le gobelet. */
  firstRoll: [400, 600],
  /** Choisir quoi garder : on regarde ses dés. */
  reroll: [750, 1050],
  /** Choisir sa case : on regarde sa grille. */
  score: [850, 1150],
} as const;

export type ThinkingKind = keyof typeof THINKING;

/** Un délai de réflexion, `random` rendant un nombre dans [0, 1[. */
export function thinkingDelay(kind: ThinkingKind, random: () => number): number {
  const [floor, ceiling] = THINKING[kind];
  return floor + Math.floor(random() * (ceiling - floor));
}
