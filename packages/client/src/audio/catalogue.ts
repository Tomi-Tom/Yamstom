/**
 * Le jeu de sons de la table, tel que Tom l'a choisi à l'oreille (13 nov.,
 * « Je valide tous les ★ »).
 *
 * Recopié de `public/sounds/manifeste.json` (le pack livré avec ses licences)
 * pour ne pas charger un JSON de plus au premier geste : chaque moment du jeu,
 * ses prises (fichier, gain conseillé en dB) et l'écart de hauteur toléré.
 * Tous les fichiers existent en `.ogg` (Opus) et en `.m4a` (AAC, repli Safari).
 */

export type Moment =
  | 'gobelet'
  | 'jet'
  | 'roule'
  | 'garde'
  | 'crayon'
  | 'rayer'
  | 'prime'
  | 'yams-bois'
  | 'yams-jingle'
  | 'yams-bravo'
  | 'grande-suite'
  | 'fin'
  | 'ambiance';

/** Une prise : nom de fichier sans extension, gain conseillé en dB, et pour « roule » l'instant de l'arrêt (s). */
export type Prise = readonly [nom: string, gainDb: number, arretS?: number];

export interface FicheMoment {
  fichiers: readonly Prise[];
  /** Variation aléatoire de hauteur, en pourcents (0 : son musical ou long, joué tel quel). */
  hauteurPct: number;
  boucle?: boolean;
}

export const CATALOGUE: Record<Moment, FicheMoment> = {
  gobelet: { fichiers: [['gobelet-1', 2.0], ['gobelet-2', -0.8], ['gobelet-3', -1.7], ['gobelet-4', -8.8]], hauteurPct: 4 },
  jet: { fichiers: [['jet-1', 2.0], ['jet-2', 2.0], ['jet-3', -1.4], ['jet-4', -0.3], ['jet-5', 2.0]], hauteurPct: 4 },
  roule: {
    fichiers: [
      ['roule-1', -2.8, 0.44],
      ['roule-2', 2.0, 0.25],
      ['roule-3', -6.5, 0.57],
      ['roule-4', 1.1, 0.27],
      ['roule-5', -4.7, 0.47],
      ['roule-6', -6.4, 0.42],
    ],
    hauteurPct: 4,
  },
  garde: { fichiers: [['garde-1', 2.0], ['garde-2', 2.0], ['garde-3', 0.1], ['garde-4', -9.4]], hauteurPct: 3 },
  crayon: { fichiers: [['crayon-1', -9.8], ['crayon-2', -12.2], ['crayon-3', -12.7]], hauteurPct: 3 },
  rayer: { fichiers: [['rayer-1', -10.4], ['rayer-2', -10.7]], hauteurPct: 3 },
  prime: { fichiers: [['prime', 2.0]], hauteurPct: 0 },
  'yams-bois': { fichiers: [['yams-bois', -0.1]], hauteurPct: 0 },
  'yams-jingle': { fichiers: [['yams-jingle', -5.3]], hauteurPct: 0 },
  'yams-bravo': { fichiers: [['yams-bravo', -8.4]], hauteurPct: 0 },
  'grande-suite': { fichiers: [['grande-suite', -10.4]], hauteurPct: 0 },
  fin: { fichiers: [['fin', 2.0]], hauteurPct: 0 },
  ambiance: { fichiers: [['ambiance', -22.0]], hauteurPct: 0, boucle: true },
};

/** Les sons qui servent dans la seconde : chargés d'abord. */
export const PRIORITAIRES: readonly Moment[] = ['gobelet', 'jet', 'roule', 'garde'];

/** Le dé relâché rejoue la prise de « garde » un peu plus grave, sans autre variation. */
export const RELACHE_CENTS = -280;

/** Le Yams, en couches : coup de bois, jingle, puis la salle. Décalages en secondes. */
export const COUCHES_YAMS: readonly (readonly [Moment, number])[] = [
  ['yams-bois', 0],
  ['yams-jingle', 0.1],
  ['yams-bravo', 0.3],
];
