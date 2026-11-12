/**
 * Types du domaine.
 *
 * Le Yams n'a aucune information cachée (R5) : tout le monde voit toutes les
 * grilles. Ce qui doit être protégé ici, ce n'est donc pas le secret, c'est
 * l'autorité sur le hasard — les dés sont tirés par le moteur, jamais par le
 * client (R132).
 */

/** Source d'aléa injectable, pour que les parties soient rejouables (R133). */
export interface Rng {
  /** Entier dans [0, maxExclusive). */
  nextInt: (maxExclusive: number) => number;
}

/** Les treize cases de la grille, dans leur ordre canonique (R30). */
export const SLOTS = Object.freeze([
  'as',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'brelan',
  'carre',
  'full',
  'petiteSuite',
  'grandeSuite',
  'yams',
  'chance',
] as const);

export type Slot = (typeof SLOTS)[number];

/** Les six cases de la partie haute, celles qui ouvrent droit au bonus (R54). */
export const UPPER_SLOTS = Object.freeze(['as', 'deux', 'trois', 'quatre', 'cinq', 'six'] as const);
export type UpperSlot = (typeof UPPER_SLOTS)[number];

/** La face visée par chaque case de la partie haute. */
export const FACE_OF: Record<UpperSlot, number> = {
  as: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
};

export function isUpperSlot(slot: Slot): slot is UpperSlot {
  return slot in FACE_OF;
}

/** Cases retirées par l'option `grilleRapide` (R112). */
export const FAST_REMOVED: readonly Slot[] = ['full', 'chance'];

export const DICE_COUNT = 5;
export const MAX_ROLLS = 3;
export const UPPER_BONUS_THRESHOLD = 63;
export const UPPER_BONUS_POINTS = 35;
export const EXTRA_YAMS_POINTS = 100;
/** Un Yams obtenu au premier lancer, si l'option est active. */
export const DRY_YAMS_POINTS = 100;

/** Options d'une partie, figées au démarrage (§7). */
export interface RoomOptions {
  /** Le bonus classique de 35 points à 63 en partie haute (R111). */
  bonusSuperieur: boolean;
  /** Yams supplémentaire : 100 points et joker en partie basse (R113). */
  yamsJoker: boolean;
  /** Grille courte : retire `full` et `chance`, onze cases (R112). */
  grilleRapide: boolean;
  /** Décochée, les cases doivent être remplies dans l'ordre canonique (R114). */
  ordreLibre: boolean;
  /**
   * Comptage français : le brelan ne rapporte que la somme de ses trois dés et
   * le carré que celle de ses quatre, au lieu de la somme des cinq.
   *
   * C'est la variante la plus répandue en France, au point que beaucoup de
   * joueurs ignorent l'existence de l'autre barème.
   */
  brelanCarreFrancais: boolean;
  /** Un Yams obtenu dès le premier lancer vaut 100 au lieu de 50. */
  yamsSec: boolean;
  /** Un quatrième lancer, une seule fois par partie et par joueur. */
  mulligan: boolean;
  /**
   * Départage les égalités au lieu de partager la victoire : partie haute
   * d'abord, puis nombre de Yams réalisés, puis numéro de siège.
   */
  departageEgalites: boolean;
  /**
   * Temps laissé à chacun pour jouer son tour, en **secondes**.
   *
   * `0` veut dire « pas de limite » : personne n'est pressé, et le tour ne
   * passe jamais tout seul. C'est le bon réglage pour jouer en famille ou avec
   * quelqu'un qui découvre.
   *
   * Au-delà de zéro, le serveur reprend la main à l'expiration — il lance ce
   * qu'il faut puis inscrit la meilleure case possible. On ne barre pas au
   * hasard : perdre ses relances est déjà la sanction.
   *
   * C'est la seule option qui ne soit pas un interrupteur, et la seule qui ne
   * change pas les règles du Yams — seulement le rythme de la table.
   */
  tempsParTour: number;
}

export type Action =
  | { type: 'roll'; keep: boolean[] }
  | { type: 'score'; slot: Slot };

export type GameEvent =
  | { type: 'turn-started'; seat: number; turn: number }
  | { type: 'dice-rolled'; seat: number; dice: number[]; kept: boolean[]; rollIndex: number }
  | { type: 'slot-scored'; seat: number; slot: Slot; points: number; dice: number[] }
  | { type: 'bonus-earned'; seat: number; points: number }
  | { type: 'yams-bonus'; seat: number; points: number }
  | { type: 'turn-passed'; seat: number; reason: 'timeout' }
  | { type: 'game-over'; winners: number[]; totals: number[] };

/** Une grille : une entrée par case remplie. Les cases vides sont absentes. */
export type Sheet = Partial<Record<Slot, number>>;

export interface PlayerState {
  sheet: Sheet;
  /** Yams réellement réalisés, pour départager les égalités. */
  yamsCount: number;
  /** Quatrièmes lancers encore disponibles (option mulligan). */
  mulligans: number;
  /** Bonus de 100 déjà accordés pour des Yams supplémentaires (R113f). */
  extraYams: number;
  /** Vrai dès que le bonus supérieur a été acquis (R57). */
  upperBonus: boolean;
}

export interface GameState {
  options: RoomOptions;
  players: PlayerState[];
  /** Siège dont c'est le tour. */
  current: number;
  /**
   * Siège qui a ouvert la partie, et qui ouvre donc chaque tour.
   *
   * Facultatif pour relire les parties enregistrées avant son ajout : absent,
   * c'est le siège 0, comme alors.
   */
  first?: number;
  /** Numéro du tour, à partir de 1 (R2). */
  turn: number;
  /** Main courante, vide tant que le tour n'a pas commencé. */
  dice: number[];
  /** Nombre de lancers déjà effectués dans ce tour, de 0 à 3. */
  rolls: number;
  /** Vrai quand toutes les grilles sont pleines (R100). */
  over: boolean;
}

export interface GameStep {
  state: GameState;
  events: GameEvent[];
}

/** Codes machine stables, testables, contrairement aux messages (R149). */
export type IllegalActionCode =
  | 'not-your-turn'
  | 'game-over'
  | 'no-rolls-left'
  | 'keep-on-first-roll'
  | 'bad-keep'
  | 'slot-taken'
  | 'unknown-slot'
  | 'out-of-order'
  | 'no-dice'
  | 'unknown-action';

export class IllegalActionError extends Error {
  readonly code: IllegalActionCode;

  constructor(code: IllegalActionCode, message: string) {
    super(message);
    this.name = 'IllegalActionError';
    this.code = code;
  }
}

/**
 * Accès indexé qui lève au lieu de rendre `undefined`.
 *
 * `noUncheckedIndexedAccess` est actif : sans cette fonction, chaque lecture de
 * tableau demanderait un test défensif qui masquerait les vraies erreurs.
 */
export function elementAt<T>(items: readonly T[], index: number, what: string): T {
  const value = items[index];
  if (value === undefined) throw new RangeError(`${what} : index ${String(index)} hors bornes`);
  return value;
}
