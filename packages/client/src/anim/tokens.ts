/**
 * Les constantes partagées du client : le rythme, les six sièges, les treize
 * cases, et le texte du salon.
 *
 * Un seul fichier, parce que ces valeurs doivent rester d'accord entre elles.
 * `SPRING` dit *comment* une chose bouge ; `HOLD` dit combien de temps une étape
 * reste à l'écran avant que la suivante ne s'applique. Une inscription animée
 * sur 250 ms mais tenue 120 ms serait coupée en plein vol : les deux tables se
 * relisent donc côte à côte.
 *
 * Le calcul de rythme qui a décidé de tout ce fichier : à six joueurs, une
 * partie fait 78 tours. À 25 s le tour elle dure 32 minutes, dont 27 à regarder
 * les autres ; à 9 s le tour, 12 minutes, et l'attente entre deux de mes tours
 * tombe à 45 s. Chaque milliseconde inscrite ici est prélevée sur ce budget.
 * Aucune n'est décorative.
 */

import {
  DICE_PACE,
  EVENT_HOLD,
  FACE_OF,
  isUpperSlot,
  YAMS_SCORED_MS,
  SLOTS,
  TEMPS_PAR_TOUR,
  type RoomOptions,
  type Slot,
} from '@yamstom/engine';
import type { Transition } from 'motion/react';

/* ------------------------------------------------------------------ */
/* Mouvement                                                           */
/* ------------------------------------------------------------------ */

export const SPRING = {
  /** Un dé qui s'enfonce quand on le garde, ou se relève quand on le relâche. */
  die: { type: 'spring', stiffness: 620, damping: 28, mass: 0.5 },
  /** Un chiffre qui s'inscrit dans une case. Sec : c'est un trait de stylo. */
  ink: { type: 'spring', stiffness: 700, damping: 32, mass: 0.4 },
  /** Un total qui roule vers sa nouvelle valeur. */
  total: { type: 'spring', stiffness: 300, damping: 30 },
  /** Entrée d'un panneau qui prend l'attention. */
  panel: { type: 'spring', stiffness: 260, damping: 26 },
  /** Apparition d'une pastille, d'un badge, d'un compteur de face. */
  badge: { type: 'spring', stiffness: 460, damping: 20 },
  /** Bascule d'un interrupteur du salon. */
  toggle: { type: 'spring', stiffness: 700, damping: 34 },
} satisfies Record<string, Transition>;

/*
 * Le tempo vient du moteur (`@yamstom/engine`, `pacing.ts`) : le serveur fait
 * attendre ses robots exactement le temps que le client met à montrer chaque
 * évènement. Deux horloges qui vivaient chacune de leur côté laissaient un
 * robot relancer pendant que ses dés roulaient encore à l'écran. Les noms
 * ci-dessous ne sont que des alias lisibles ; aucune durée de file n'est
 * écrite ici.
 */

/** Le vol du premier dé posé, en millisecondes (500). */
export const TUMBLE_MS = DICE_PACE.tumble;

/** Écart entre deux dés d'un même jet (65 ms) : ils se posent l'un après l'autre. */
export const TUMBLE_STAGGER_MS = DICE_PACE.stagger;

/** Ce que l'adversaire met de côté, montré seul avant sa relance (280 ms). */
export const KEEP_PREVIEW_MS = DICE_PACE.keep;

/** Un Yams inscrit : la ligne de la grille s'allume, et le tour suivant attend. */
export const YAMS_MS = YAMS_SCORED_MS;

/**
 * Gestes purement visuels, logés **dans** les temps du moteur.
 *
 * Le ramassage avant une relance : les dés à relancer quittent leur case et
 * montent vers le gobelet. C'est ce qui couvre l'aller-retour réseau — le dé
 * part au clic, le serveur répond pendant qu'il est en l'air. Chez un
 * adversaire, il se joue pendant le battement de garde.
 */
export const SCOOP_MS = 170;

/**
 * Les dés d'un tour fini glissent hors du tapis, pendant le passage de main
 * (350 ms côté moteur). Sans ce geste, la scène affichait le nom du suivant
 * au-dessus des dés du précédent (audit de la table, § 1.7).
 */
export const SWEEP_MS = 220;

/** Le chiffre qui s'inscrit dans une case. */
export const INK_MS = 250;

/** Un total qui roule vers sa nouvelle valeur. */
export const TOTAL_ROLL_MS = 300;

/** Le franchissement des 63 : le bonus supérieur tombe (R58). */
export const BONUS_MS = EVENT_HOLD['bonus-earned'];

/** Durée de vie d'un message éphémère, en millisecondes. */
export const NOTICE_MS = 3600;

/* ------------------------------------------------------------------ */
/* Les calques                                                         */
/* ------------------------------------------------------------------ */

/**
 * Les hauteurs de l'écran, en une seule table.
 *
 * Aucune feuille de style ni aucun composant n'écrit un nombre en dur : ils
 * lisent `--z-<calque>` (publié par `applyZTokens`) ou `Z.<calque>`. Deux
 * familles cohabitent : les calques de la page, et ceux du tapis — ces derniers
 * vivent dans le contexte d'empilement de la scène des dés, et ne se comparent
 * qu'entre eux.
 */
export const Z = {
  /** Ce qui est imprimé dans une pastille de siège : l'initiale sur son motif. */
  mark: 1,
  /** Le contenu de la page, au-dessus du feutre et de sa lampe. */
  page: 10,
  /** Grille : la colonne des noms de case et ma colonne épinglée. */
  gridSticky: 20,
  /** Grille : les en-têtes de colonne, collants en haut. */
  gridHead: 30,
  /** Grille : le coin « Case », au-dessus des deux précédents. */
  gridCorner: 40,
  /** Tapis : un dé posé dans sa case. */
  dieRest: 1,
  /** Tapis : un dé gardé, rangé sur le bord. */
  dieKept: 2,
  /** Tapis : un dé en l'air ; plus il est haut, plus il passe dessus (jusqu'à +5). */
  dieAir: 3,
  /** Tapis : le tampon d'une belle main, au-dessus des dés. */
  diceStamp: 10,
  /** La bulle d'aide d'une case. */
  tip: 60,
  /** Messages éphémères. */
  toast: 100,
  /** Annonces de la file. */
  announce: 110,
  /** État de la connexion : rien ne passe dessus. */
  system: 120,
} as const;

export type ZLayer = keyof typeof Z;

/** Le nom CSS d'un calque : `--z-dieKept` pour `Z.dieKept`. */
export const zVar = (layer: ZLayer): string => `--z-${layer}`;

/** Publie la table sur l'élément racine : la feuille de style lit `var(--z-…)`. */
export function applyZTokens(root: HTMLElement = document.documentElement): void {
  for (const [layer, value] of Object.entries(Z)) {
    root.style.setProperty(zVar(layer as ZLayer), String(value));
  }
}

/** Durée de vie d'une bannière d'annonce. */
export const ANNOUNCEMENT_MS = 2200;

/**
 * Tempo appliqué quand le système demande moins de mouvement.
 *
 * On ne supprime aucune étape : l'ordre des évènements est une information, et
 * une inscription qui apparaît sans avoir été annoncée passe pour un bug. On
 * pose au lieu d'animer, et l'on raccourcit.
 */
export const REDUCED_TEMPO = 0.25;

/** Vrai si le système demande de limiter les animations. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* ------------------------------------------------------------------ */
/* Les six sièges                                                      */
/* ------------------------------------------------------------------ */

/**
 * Identité d'un siège.
 *
 * Elle est redondante à dessein. La couleur seule ne suffit pas : six teintes
 * de feutre sur du papier, à six centimètres d'écart sur un téléphone, ne se
 * distinguent pas pour tout le monde. Chaque siège porte donc aussi une
 * **initiale** et un **motif** — deux clés non chromatiques, lisibles en noir
 * et blanc comme en plein soleil.
 */
export interface SeatIdentity {
  seat: number;
  /** Teinte du feutre. */
  color: string;
  /** La même, assombrie : contour, ombre, texte sur fond clair. */
  shade: string;
  /** Voile très pâle, pour teinter une colonne ou une ligne sans la salir. */
  wash: string;
  /** Encre lisible posée *sur* la teinte pleine. */
  ink: string;
  /** Nom du feutre. Sert aux lecteurs d'écran et aux légendes. */
  name: string;
  /** Initiale gravée dans la pastille : première clé non chromatique. */
  mark: string;
  /** Motif de la pastille : seconde clé non chromatique. Classe CSS `motif-*`. */
  motif: 'plein' | 'points' | 'rayures' | 'quadrille' | 'chevrons' | 'anneau';
}

/**
 * Les six feutres, dans l'ordre des sièges.
 *
 * Ce sont des couleurs de stylo et de crayon de couleur, pas des teintes
 * d'écran : bleu de bille, rouge de correction, vert de tableau, ocre, prune,
 * ardoise. Aucune ne brille, toutes tiennent sur du papier crème.
 *
 * Les valeurs ne sont **pas** écrites ici : ce sont des variables CSS, et les
 * teintes vivent dans la feuille de style. La raison est le thème sombre. Une
 * couleur figée en TypeScript ne peut pas changer avec le thème : le bleu marine
 * du premier siège, parfaitement lisible sur du papier crème, disparaissait
 * dans le fond dès que la page passait au sombre — et le nom du joueur avec.
 * En laissant le CSS trancher, les deux thèmes redéfinissent les six feutres
 * d'un bloc et aucun composant n'a besoin de savoir lequel est en cours.
 */
export const SEATS: readonly SeatIdentity[] = [
  {
    seat: 0,
    color: 'var(--seat-0)',
    shade: 'var(--seat-0-shade)',
    wash: 'var(--seat-0-wash)',
    ink: 'var(--seat-0-ink)',
    name: 'Bleu',
    mark: 'A',
    motif: 'plein',
  },
  {
    seat: 1,
    color: 'var(--seat-1)',
    shade: 'var(--seat-1-shade)',
    wash: 'var(--seat-1-wash)',
    ink: 'var(--seat-1-ink)',
    name: 'Rouge',
    mark: 'B',
    motif: 'points',
  },
  {
    seat: 2,
    color: 'var(--seat-2)',
    shade: 'var(--seat-2-shade)',
    wash: 'var(--seat-2-wash)',
    ink: 'var(--seat-2-ink)',
    name: 'Vert',
    mark: 'C',
    motif: 'rayures',
  },
  {
    seat: 3,
    color: 'var(--seat-3)',
    shade: 'var(--seat-3-shade)',
    wash: 'var(--seat-3-wash)',
    ink: 'var(--seat-3-ink)',
    name: 'Ocre',
    mark: 'D',
    motif: 'quadrille',
  },
  {
    seat: 4,
    color: 'var(--seat-4)',
    shade: 'var(--seat-4-shade)',
    wash: 'var(--seat-4-wash)',
    ink: 'var(--seat-4-ink)',
    name: 'Prune',
    mark: 'E',
    motif: 'chevrons',
  },
  {
    seat: 5,
    color: 'var(--seat-5)',
    shade: 'var(--seat-5-shade)',
    wash: 'var(--seat-5-wash)',
    ink: 'var(--seat-5-ink)',
    name: 'Ardoise',
    mark: 'F',
    motif: 'anneau',
  },
];

export function seatOf(seat: number): SeatIdentity {
  const identity = SEATS[seat];
  if (identity !== undefined) return identity;
  const fallback = SEATS[0];
  if (fallback === undefined) throw new RangeError('Table des sièges vide');
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Les treize cases                                                    */
/* ------------------------------------------------------------------ */

export interface SlotCopy {
  /** Nom de la case sur la grille, dans l'en-tête de ligne. */
  label: string;
  /** Forme courte, pour les colonnes étroites et les résumés d'adversaire. */
  short: string;
  /** Partie de la grille : la haute ouvre droit au bonus (R54). */
  part: 'haute' | 'basse';
}

/**
 * Libellé français des treize cases, dans l'ordre canonique (R30).
 *
 * L'ordre de cet objet est celui de `SLOTS` : c'est l'ordre d'affichage, celui
 * du départage des égalités, et celui de l'inscription imposée (R31, R114). Il
 * ne se trie jamais autrement.
 */
export const SLOT_COPY: Record<Slot, SlotCopy> = {
  as: { label: 'Les as', short: 'As', part: 'haute' },
  deux: { label: 'Les deux', short: '2', part: 'haute' },
  trois: { label: 'Les trois', short: '3', part: 'haute' },
  quatre: { label: 'Les quatre', short: '4', part: 'haute' },
  cinq: { label: 'Les cinq', short: '5', part: 'haute' },
  six: { label: 'Les six', short: '6', part: 'haute' },
  brelan: { label: 'Brelan', short: 'Brel.', part: 'basse' },
  carre: { label: 'Carré', short: 'Carré', part: 'basse' },
  full: { label: 'Full', short: 'Full', part: 'basse' },
  petiteSuite: { label: 'Petite suite', short: 'P. suite', part: 'basse' },
  grandeSuite: { label: 'Grande suite', short: 'G. suite', part: 'basse' },
  yams: { label: 'Yams', short: 'Yams', part: 'basse' },
  chance: { label: 'Chance', short: 'Chance', part: 'basse' },
};

/**
 * La règle de la case, en une phrase, telle que les options la modifient.
 *
 * C'est un énoncé de barème, pas un conseil : on dit ce qui *compte*, jamais ce
 * qu'il *faudrait* jouer. La distinction tient toute l'éthique de cet écran.
 */
export function slotRule(slot: Slot, options: RoomOptions): string {
  if (isUpperSlot(slot)) {
    const face = FACE_OF[slot];
    return `Somme des dés montrant ${String(face)}. Les autres sont ignorés.`;
  }
  switch (slot) {
    case 'brelan':
      return options.brelanCarreFrancais
        ? 'Au moins trois dés identiques. Compte les trois dés du brelan seulement.'
        : 'Au moins trois dés identiques. Compte la somme des cinq dés.';
    case 'carre':
      return options.brelanCarreFrancais
        ? 'Au moins quatre dés identiques. Compte les quatre dés du carré seulement.'
        : 'Au moins quatre dés identiques. Compte la somme des cinq dés.';
    case 'full':
      return 'Exactement trois dés d’une face et deux d’une autre. 25 points fixes.';
    case 'petiteSuite':
      return 'Quatre faces qui se suivent. 30 points fixes.';
    case 'grandeSuite':
      return 'Cinq faces qui se suivent. 40 points fixes.';
    case 'yams':
      return options.yamsSec
        ? 'Cinq dés identiques. 50 points, ou 100 s’ils tombent du premier coup.'
        : 'Cinq dés identiques. 50 points.';
    case 'chance':
      return 'Somme des cinq dés, quels qu’ils soient. La seule case qui ne peut pas valoir 0.';
  }
}

/** Les cases de la partie haute, dans l'ordre, filtrées par les options. */
export function upperOf(slots: readonly Slot[]): Slot[] {
  return slots.filter((slot) => SLOT_COPY[slot].part === 'haute');
}

/** Les cases de la partie basse, dans l'ordre, filtrées par les options. */
export function lowerOf(slots: readonly Slot[]): Slot[] {
  return slots.filter((slot) => SLOT_COPY[slot].part === 'basse');
}

/** Toutes les cases connues, dans l'ordre canonique. Réexport pratique. */
export const ALL_SLOTS: readonly Slot[] = SLOTS;

/* ------------------------------------------------------------------ */
/* Les huit options du salon                                           */
/* ------------------------------------------------------------------ */

/**
 * Les seules options qui se cochent.
 *
 * Depuis que le temps par tour existe, `RoomOptions` mélange des interrupteurs
 * et un nombre. Ce type garde la table des variantes sur les seuls booléens :
 * une option numérique glissée dedans ne compilerait pas, au lieu de rendre une
 * case à cocher qui n'a pas de sens.
 */
export type ToggleKey = {
  [K in keyof RoomOptions]: RoomOptions[K] extends boolean ? K : never;
}[keyof RoomOptions];

export interface OptionCopy {
  id: ToggleKey;
  /** Intitulé du réglage, au mot près celui de la table des règles (§7). */
  label: string;
  /** Une phrase qui dit ce que ce réglage change **réellement** dans la partie. */
  hint: string;
}

export interface OptionGroup {
  id: string;
  /** Titre du groupe : ce sur quoi ces réglages agissent. */
  title: string;
  /** Ce que ce groupe décide, en une ligne. */
  lead: string;
  options: readonly OptionCopy[];
}

/**
 * Les huit variantes, groupées par ce qu'elles touchent.
 *
 * Une liste de huit cases à cocher est une liste qu'on ne lit pas. Quatre
 * groupes de deux se parcourent : le barème dit combien vaut une main, la
 * grille dit dans quel ordre et combien de cases, les bonus disent ce qui
 * s'ajoute au total, le confort dit ce qu'on s'autorise en plus.
 *
 * Chaque phrase énonce l'effet, jamais l'intérêt : « décochée, les cases se
 * remplissent dans l'ordre » et non « pour les joueurs qui aiment la
 * contrainte ». L'invité doit savoir à quoi il joue avant que ça commence ;
 * découvrir une variante au premier coup surprenant, c'est se croire volé.
 */
export const OPTION_GROUPS: readonly OptionGroup[] = [
  {
    id: 'bareme',
    title: 'Le barème',
    lead: 'Combien vaut une main.',
    options: [
      {
        id: 'brelanCarreFrancais',
        label: 'Comptage français du brelan et du carré',
        hint: 'Le brelan ne paie que ses trois dés et le carré que ses quatre, au lieu de la somme des cinq. C’est la variante la plus répandue en France : un brelan de 2 y vaut 6 au lieu de 6 à 20.',
      },
      {
        id: 'yamsSec',
        label: 'Yams du premier coup : 100 points',
        hint: 'Cinq dés identiques tombés au premier lancer valent 100 au lieu de 50. Obtenus en deux ou trois lancers, ils valent 50 comme d’habitude.',
      },
    ],
  },
  {
    id: 'grille',
    title: 'La grille',
    lead: 'Quelles cases, et dans quel ordre.',
    options: [
      {
        id: 'grilleRapide',
        label: 'Grille courte, sans full ni chance',
        hint: 'Onze cases au lieu de treize, donc onze tours au lieu de treize. Full et chance disparaissent : la partie perd son filet de sécurité et raccourcit d’un bon sixième.',
      },
      {
        id: 'ordreLibre',
        label: 'Inscription libre',
        hint: 'Cochée, on inscrit dans n’importe quelle case vide. Décochée, on remplit la grille dans l’ordre, de haut en bas : à chaque tour, une seule case est ouverte, et il faut la remplir même à zéro.',
      },
    ],
  },
  {
    id: 'bonus',
    title: 'Les bonus',
    lead: 'Ce qui s’ajoute au total, en dehors des cases.',
    options: [
      {
        id: 'bonusSuperieur',
        label: 'Bonus de 35 points à 63',
        hint: 'La somme des six cases hautes atteint 63, et 35 points s’ajoutent au total. 63, c’est exactement trois dés de chaque face : le bonus se joue dès le premier tour, pas à la fin.',
      },
      {
        id: 'yamsJoker',
        label: 'Yams supplémentaire : 100 points et joker',
        hint: 'Une fois la case Yams remplie avec 50, chaque Yams suivant rapporte 100 points et peut s’inscrire à sa pleine valeur dans une case basse : 25 en full, 30 en petite suite, 40 en grande suite.',
      },
    ],
  },
  {
    id: 'confort',
    title: 'Le confort',
    lead: 'Les arrangements de fin de partie.',
    options: [
      {
        id: 'mulligan',
        label: 'Un quatrième lancer, une fois par partie',
        hint: 'Chaque joueur dispose d’un lancer supplémentaire, utilisable une seule fois dans la partie, sur le tour de son choix. Il ne se récupère pas.',
      },
      {
        id: 'departageEgalites',
        label: 'Départager les égalités',
        hint: 'Sans elle, deux totaux identiques partagent la victoire. Avec elle, on départage : partie haute la plus forte, puis nombre de Yams réalisés, puis numéro de siège.',
      },
    ],
  },
];

/** Les huit options, à plat, dans l'ordre des groupes. */
export const OPTION_LIST: readonly OptionCopy[] = OPTION_GROUPS.flatMap((group) => group.options);

/* ------------------------------------------------------------------ */
/* Le temps par tour                                                   */
/* ------------------------------------------------------------------ */

export interface TempsCopy {
  value: number;
  /** Ce qui s'écrit sur la pastille. */
  label: string;
}

/**
 * Les durées proposées, avec leur étiquette.
 *
 * L'ordre est celui de la liste du moteur, et « Aucun » vient en premier :
 * c'est le réglage qu'on cherche quand on joue avec quelqu'un qui découvre, et
 * le chercher au bout d'une rangée serait le cacher.
 */
export const TEMPS_CHOICES: readonly TempsCopy[] = TEMPS_PAR_TOUR.map((value) => ({
  value,
  label: value === 0 ? 'Aucun' : `${String(value)} s`,
}));
