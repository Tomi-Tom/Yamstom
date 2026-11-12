/**
 * Les calculs de la table de jeu, sans React et sans réseau.
 *
 * Trois familles cohabitent ici, et elles ont une propriété commune : ce sont
 * des **faits**, jamais des conseils. Le compte des faces dit combien de quatre
 * sont sur le tapis ; il ne dit pas qu'il faut les garder. L'écart au rythme dit
 * de combien on est au-dessus de trois dés par face ; il ne dit pas quelle case
 * remplir. C'est la ligne que cet écran ne franchit pas, et la mettre dans un
 * fichier pur est le meilleur moyen de pouvoir la relire.
 *
 * La troisième famille — le placement des faces du cube — mérite son mot : la
 * rotation de pose est l'**inverse exacte** du placement de la face demandée.
 * Le dé ne s'arrête donc pas sur une valeur, il est posé dessus. Aucune
 * physique, aucun tirage côté client (R132), et rien à vérifier après coup.
 */

import {
  DICE_COUNT,
  EXTRA_YAMS_POINTS,
  isUpperSlot,
  UPPER_BONUS_POINTS,
  UPPER_BONUS_THRESHOLD,
  type RoomOptions,
  type Sheet,
  type Slot,
} from '@yamstom/engine';

/* ------------------------------------------------------------------ */
/* Le masque de garde                                                  */
/* ------------------------------------------------------------------ */

/** Les six faces d'un dé, dans l'ordre des compteurs. */
export const FACES: readonly number[] = [1, 2, 3, 4, 5, 6];

/** Aucun dé gardé : l'état du premier lancer, imposé par R20. */
export const NO_KEEP: readonly boolean[] = Object.freeze(
  new Array<boolean>(DICE_COUNT).fill(false),
);

/**
 * Ramène un masque à cinq booléens francs.
 *
 * Le protocole exige une longueur exacte de 5 (R22) et `noUncheckedIndexedAccess`
 * rend chaque lecture douteuse : on normalise une fois, ici, plutôt que de
 * semer des `?? false` dans les composants.
 */
export function padKeep(keep: readonly boolean[]): boolean[] {
  return Array.from({ length: DICE_COUNT }, (_, index) => keep[index] === true);
}

export function keptCount(keep: readonly boolean[]): number {
  return padKeep(keep).filter(Boolean).length;
}

/** Combien de dés partiraient si l'on relançait maintenant. */
export function rerollCount(dice: readonly number[], keep: readonly boolean[]): number {
  const mask = padKeep(keep);
  return dice.reduce((count, _value, index) => (mask[index] === true ? count : count + 1), 0);
}

/* ------------------------------------------------------------------ */
/* Les compteurs de face                                               */
/* ------------------------------------------------------------------ */

export interface FaceTally {
  face: number;
  /** Dés montrant cette face sur le tapis. */
  count: number;
  /** Parmi eux, ceux qui sont déjà gardés. */
  kept: number;
  /** Vrai si la face est intégralement gardée — et qu'elle existe. */
  all: boolean;
}

/**
 * Ce que montre le tapis, face par face.
 *
 * La garde s'énonce presque toujours « je garde tous mes quatre » : compter les
 * faces, c'est simplement écrire ce que le joueur dit déjà à voix haute.
 */
export function faceTallies(dice: readonly number[], keep: readonly boolean[]): FaceTally[] {
  const mask = padKeep(keep);
  return FACES.map((face) => {
    let count = 0;
    let kept = 0;
    dice.forEach((value, index) => {
      if (value !== face) return;
      count += 1;
      if (mask[index] === true) kept += 1;
    });
    return { face, count, kept, all: count > 0 && kept === count };
  });
}

/**
 * Garde ou relâche tous les dés d'une face, d'un seul geste.
 *
 * La bascule est décidée par l'état d'ensemble : tant qu'un dé de cette face
 * traîne hors de la garde, le geste garde ; quand ils y sont tous, il relâche.
 * C'est le seul comportement qui rende le bouton prévisible après un lancer où
 * la face est arrivée en plusieurs fois.
 */
export function toggleFace(
  dice: readonly number[],
  keep: readonly boolean[],
  face: number,
): boolean[] {
  const tally = faceTallies(dice, keep).find((entry) => entry.face === face);
  const release = tally !== undefined && tally.all;
  return padKeep(keep).map((flag, index) => (dice[index] === face ? !release : flag));
}

/* ------------------------------------------------------------------ */
/* Le libellé du bouton de relance                                     */
/* ------------------------------------------------------------------ */

/** « 3 dés », « 1 dé ». */
export function diceWord(count: number): string {
  return `${String(count)} dé${count > 1 ? 's' : ''}`;
}

/** « 2 lancers restants », « 1 lancer restant ». */
export function rollsWord(count: number): string {
  return `${String(count)} lancer${count > 1 ? 's' : ''} restant${count > 1 ? 's' : ''}`;
}

/**
 * Le bouton de relance dit exactement ce qu'il va faire et ce qu'il en coûte.
 *
 * « Relancer » seul oblige à recompter les dés levés puis à chercher ailleurs
 * combien de lancers il reste : deux informations que le joueur a dans l'œil au
 * moment du clic, et qu'on lui fait redemander à chaque tour.
 */
export function rollLabel(reroll: number, rollsLeft: number): string {
  if (reroll === 0) return 'Tous les dés sont gardés';
  return `Relancer ${diceWord(reroll)} · ${rollsWord(rollsLeft)}`;
}

/* ------------------------------------------------------------------ */
/* L'état d'une case                                                   */
/* ------------------------------------------------------------------ */

/**
 * Les cinq façons dont une case peut se présenter.
 *
 * `attente` : rien sur le tapis, donc rien à dire. `apercu` : ce que la main
 * courante y rapporterait. `barrer` : la même chose, mais à zéro — c'est un
 * geste lourd, il ne se traite pas comme les autres. `ecrite` et `barree` : la
 * case est remplie, et R4 dit qu'elle ne bougera plus jamais.
 */
export type CellTone = 'attente' | 'apercu' | 'barrer' | 'ecrite' | 'barree';

export function cellTone(value: number | undefined, preview: number | undefined): CellTone {
  if (value !== undefined) return value === 0 ? 'barree' : 'ecrite';
  if (preview === undefined) return 'attente';
  return preview === 0 ? 'barrer' : 'apercu';
}

/** Vrai si activer cette case demande une confirmation sur place. */
export function needsArming(tone: CellTone): boolean {
  return tone === 'barrer';
}

/**
 * Le nom de la case tel qu'on le glisse dans une phrase.
 *
 * `SLOT_COPY[slot].label` est fait pour l'en-tête de ligne — « Les as »,
 * « Brelan » — et donne « inscrire 8 en les quatre » dès qu'on le recopie dans
 * un intitulé. Un lecteur d'écran énonce ces intitulés des dizaines de fois par
 * partie : ils doivent se dire en français.
 */
export function slotPhrase(slot: Slot): string {
  switch (slot) {
    case 'as':
      return 'les as';
    case 'deux':
      return 'les deux';
    case 'trois':
      return 'les trois';
    case 'quatre':
      return 'les quatre';
    case 'cinq':
      return 'les cinq';
    case 'six':
      return 'les six';
    case 'brelan':
      return 'le brelan';
    case 'carre':
      return 'le carré';
    case 'full':
      return 'le full';
    case 'petiteSuite':
      return 'la petite suite';
    case 'grandeSuite':
      return 'la grande suite';
    case 'yams':
      return 'le yams';
    case 'chance':
      return 'la chance';
  }
}

/* ------------------------------------------------------------------ */
/* Les deux dispositions                                               */
/* ------------------------------------------------------------------ */

export type GridLayout = 'complet' | 'resume';

/**
 * Largeur en deçà de laquelle six colonnes de grille cessent d'être lisibles.
 *
 * Une colonne de score tient dans 3,25 rem ; six colonnes, la colonne des noms
 * de case et les marges demandent environ 34 rem. En dessous, le tableau
 * complet impose un défilement horizontal permanent, et un tableau qu'on doit
 * balayer pour lire une ligne n'est plus un tableau.
 */
export const COMPACT_WIDTH = 900;

/** Au-delà de quatre joueurs, l'écran étroit passe au résumé. */
export function defaultLayout(playerCount: number, width: number): GridLayout {
  return playerCount >= 5 && width < COMPACT_WIDTH ? 'resume' : 'complet';
}

/* ------------------------------------------------------------------ */
/* L'amarrage de la scène de dés                                       */
/* ------------------------------------------------------------------ */

/**
 * Où vit la scène de dés, selon la place.
 *
 * Trois réponses, et une seule raison : **le bouton de lancer et la case à
 * remplir doivent être atteignables sans naviguer**. Sur téléphone debout, la
 * page mesurait 1421 px pour 844 de haut ; les dés vivaient en haut, la grille
 * commençait hors de l'écran, et l'on faisait l'aller-retour deux fois par tour
 * pendant soixante-dix-huit tours.
 *
 * — `bureau` : grand écran. Rien ne change, la page défile et la scène tient
 *   dans sa colonne collante à droite.
 * — `amarre` : téléphone debout. La scène se pose en bas, dans la zone du
 *   pouce ; la grille prend le reste et défile seule, sous ses en-têtes.
 * — `colonnes` : téléphone couché. La grille à gauche, la scène à droite : la
 *   hauteur manque pour empiler, mais la largeur abonde.
 * — `page` : la page défile en entier, la scène suit le flux. C'est le repli
 *   des écrans à la fois courts et étroits, où ni l'empilement ni les deux
 *   colonnes ne tiennent. Laid, mais tout reste atteignable.
 */
export type DiceDock = 'bureau' | 'amarre' | 'colonnes' | 'page';

/** En deçà, la scène de dés ne tient plus sous la grille : il faut la largeur. */
export const SHORT_HEIGHT = 560;

/** Largeur minimale pour poser la grille et la scène côte à côte. */
export const SPLIT_WIDTH = 700;

/** Au-delà, la disposition de bureau à deux colonnes s'applique d'elle-même. */
export const DESK_WIDTH = 1024;

export function diceDock(width: number, height: number): DiceDock {
  if (width >= DESK_WIDTH) return 'bureau';
  if (height >= SHORT_HEIGHT) return 'amarre';
  return width >= SPLIT_WIDTH ? 'colonnes' : 'page';
}

/* ------------------------------------------------------------------ */
/* Le mot qui accompagne un barrage armé                               */
/* ------------------------------------------------------------------ */

/**
 * Ce qu'on dit à quelqu'un qui s'apprête à barrer une case.
 *
 * La phrase parlait de « second clic » et de touche Échap : sur un téléphone,
 * ni l'un ni l'autre n'existent. Elle décrivait donc une sortie qu'on ne pouvait
 * pas prendre, au seul moment de la partie où l'on a besoin d'entendre qu'on
 * peut encore reculer. Le geste, lui, existe des deux côtés — c'est son nom qui
 * change.
 */
export function armedPhrase(what: string, coarse: boolean): string {
  return coarse
    ? `Barrer ${what} — 0 point. Touchez à nouveau pour valider, ailleurs pour annuler.`
    : `Barrer ${what} — 0 point. Un second clic valide, Échap annule.`;
}

/* ------------------------------------------------------------------ */
/* Pourquoi la minuterie ne court pas                                  */
/* ------------------------------------------------------------------ */

export type TurnClockReason = 'robot' | 'gelee' | 'illimitee' | 'attente';

/**
 * Trois raisons de n'avoir aucune minuterie, à ne jamais confondre
 * (audit § C) : un robot n'a pas besoin qu'on le presse ; une table gelée
 * attend qu'un humain revienne, et ce n'est ni un robot ni une absence de
 * règle ; une table sans limite ne presse jamais personne, par choix de
 * l'hôte. `attente` est un repli honnête pour l'état qui ne devrait plus
 * survenir après la tâche précédente, plutôt qu'un mensonge par défaut.
 */
export function turnClockReason(
  active: { isBot: boolean; standIn: boolean } | undefined,
  frozen: boolean,
  tempsParTour: number,
): TurnClockReason {
  if (active !== undefined && (active.isBot || active.standIn)) return 'robot';
  if (frozen) return 'gelee';
  return tempsParTour === 0 ? 'illimitee' : 'attente';
}

export function turnClockPhrase(reason: TurnClockReason): string {
  switch (reason) {
    case 'robot':
      return 'le robot joue, pas de minuterie';
    case 'gelee':
      return 'table en pause, un·e joueur·se se reconnecte';
    case 'illimitee':
      return 'sans limite de temps';
    case 'attente':
      return 'la minuterie s’arme…';
  }
}

/* ------------------------------------------------------------------ */
/* Les totaux d'une colonne                                            */
/* ------------------------------------------------------------------ */

function sumOf(sheet: Sheet, slots: readonly Slot[], upper: boolean): number {
  return slots
    .filter((slot) => isUpperSlot(slot) === upper)
    .reduce((sum, slot) => sum + (sheet[slot] ?? 0), 0);
}

export interface ColumnTotals {
  upper: number;
  bonus: number;
  lower: number;
  extra: number;
  total: number;
}

/**
 * Ce qu'une colonne totalise, à partir de ce qui est **affiché**.
 *
 * Déplacé de `ScoreGrid.tsx` (audit § A) : c'était le seul calcul de score du
 * client jamais confronté au moteur. Ce fichier est testé (`table.test.ts`),
 * `ScoreGrid.tsx` ne l'était pas.
 */
export function totalsOfSheet(
  sheet: Sheet,
  slots: readonly Slot[],
  options: RoomOptions,
  extraYams: number,
): ColumnTotals {
  const upper = sumOf(sheet, slots, true);
  const bonus = options.bonusSuperieur && upper >= UPPER_BONUS_THRESHOLD ? UPPER_BONUS_POINTS : 0;
  const lower = sumOf(sheet, slots, false);
  const extra = extraYams * EXTRA_YAMS_POINTS;
  return { upper, bonus, lower, extra, total: upper + bonus + lower + extra };
}

/* ------------------------------------------------------------------ */
/* La marche vers les 63                                               */
/* ------------------------------------------------------------------ */

/** Ce que `upperPace` rend, réduit à ce dont la jauge a besoin. */
export interface PaceLike {
  total: number;
  pace: number;
  filled: number;
  remaining: number;
  threshold: number;
}

/** Part du seuil déjà inscrite, entre 0 et 1. */
export function gaugeRatio(pace: PaceLike): number {
  if (pace.threshold <= 0) return 0;
  return Math.min(1, Math.max(0, pace.total / pace.threshold));
}

/**
 * Ce qu'il reste à faire pour les 63, en une phrase.
 *
 * Une soustraction et un décompte de cases : deux faits que n'importe qui
 * poserait sur le coin de sa feuille. On ne dit jamais dans quelle case aller
 * les chercher.
 */
export function bonusOutlook(pace: PaceLike, earned: boolean): string {
  if (earned) return `Bonus acquis · +${String(UPPER_BONUS_POINTS)} points`;
  const missing = pace.threshold - pace.total;
  if (missing <= 0) return 'Les 63 sont atteints';
  if (pace.remaining === 0) {
    return `Bonus manqué de ${String(missing)} point${missing > 1 ? 's' : ''}`;
  }
  return `${String(missing)} point${missing > 1 ? 's' : ''} à trouver sur ${String(pace.remaining)} case${pace.remaining > 1 ? 's' : ''}`;
}

/* ------------------------------------------------------------------ */
/* Le cube                                                             */
/* ------------------------------------------------------------------ */

export interface FaceSpin {
  x: number;
  y: number;
  z: number;
}

/** Ramène n'importe quel entier sur une face existante. */
function clampFace(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(6, Math.max(1, Math.round(value)));
}

/**
 * Où le CSS colle chaque face du cube.
 *
 * Faces opposées à 7, comme sur un dé du commerce : 1/6, 3/4, 5/2. Chaque
 * placement n'emploie **qu'un seul axe** — c'est cette contrainte qui permet
 * d'inverser la rotation par simple négation, sans composer de matrices.
 */
export function facePlacement(value: number): FaceSpin {
  switch (clampFace(value)) {
    case 1:
      return { x: 0, y: 0, z: 0 };
    case 6:
      return { x: 0, y: 180, z: 0 };
    case 3:
      return { x: 0, y: 90, z: 0 };
    case 4:
      return { x: 0, y: -90, z: 0 };
    case 5:
      return { x: 90, y: 0, z: 0 };
    default:
      return { x: -90, y: 0, z: 0 };
  }
}

/**
 * La rotation à donner au cube pour présenter `value` au spectateur.
 *
 * Inverse exacte du placement : le résultat est **imposé**, pas obtenu. Le
 * moteur a tiré la valeur (R132), le cube ne fait que la montrer.
 */
export function faceSpin(value: number): FaceSpin {
  const placed = facePlacement(value);
  // `0 - x` plutôt que `-x` : un zéro négatif ne change rien au cube, mais il
  // rend deux poses identiques inégales aux yeux d'une comparaison stricte.
  return { x: 0 - placed.x, y: 0 - placed.y, z: 0 - placed.z };
}

/** Brassage entier reproductible : deux rendus du même jet se ressemblent. */
export function hash(seed: number): number {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

/**
 * Le léger travers d'un dé qui vient de tomber, en degrés.
 *
 * Cinq cubes parfaitement alignés ne ressemblent pas à un lancer ; ils
 * ressemblent à une vitrine. Le travers est appliqué **avant** la rotation de
 * pose, donc autour de l'axe du regard : il incline le dé sans jamais changer
 * la face présentée.
 */
export function spinJitter(seed: number): number {
  return (hash(seed) % 19) - 9;
}

/** Un réel reproductible dans [0, 1), tiré de la graine. */
export function seeded(seed: number): number {
  return hash(seed) / 4294967296;
}

/**
 * Énumère des noms en français : « A », « A et B », « A, B et C ».
 *
 * `join(' et ')` enchaînait les « et » dès trois vainqueurs, ce qui arrive
 * légitimement quand le départage des égalités est décoché.
 */
export function enumerate(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '—';
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1] ?? ''}`;
}
