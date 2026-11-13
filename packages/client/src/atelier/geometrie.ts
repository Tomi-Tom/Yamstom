/**
 * L'Atelier, en coordonnées de scène.
 *
 * La table est composée une fois pour toutes en 1920 × 1080, puis mise à
 * l'échelle de la fenêtre (`echelle`) : le marbre, le casier, la planchette et
 * la lampe sont toujours au même endroit, du salon à la fin de partie. C'est la
 * continuité que Tom demande : une seule table, au même endroit.
 *
 * Toutes les longueurs sont en pixels de scène. Les dés en WebGL et la peinture
 * de l'établi lisent les mêmes constantes ; rien n'est recalé en direct.
 */

export const SCENE = { w: 1920, h: 1080 } as const;

/** Le marbre de traçage en fonte : la piste des dés. */
export const MARBRE = { x: 420, y: 92, w: 840, h: 652 } as const;

/** La lampe d'atelier articulée, basse, à gauche (hauteur en pixels de scène). */
export const LAMPE = { x: 250, y: 300, z: 470 } as const;

/** Le casier à vis en tôle bleue : six compartiments, les cinq premiers pour les dés gardés. */
export const CASIER = { x: 480, y: 846, pas: 118, h: 168, n: 6 } as const;

/** Le centre de la place du dé `i` dans le casier : sa colonne ne change jamais (R23). */
export function placeCasier(index: number): { x: number; y: number } {
  return { x: CASIER.x + 59 + index * CASIER.pas, y: CASIER.y + CASIER.h / 2 };
}

/** Le côté d'un dé en buis. */
export const DE = 88;
export const DEMI = DE / 2;

/**
 * L'œil, placé côté joueur : la projection est « décentrée » (objectif à
 * bascule). Le plan de la table se projette 1:1 sur l'écran — la table, la
 * fiche et les boutons restent en DOM, nets, alignés au pixel — et les dés
 * montrent leur face avant comme vus d'une chaise.
 */
export const OEIL = { x: 840, y: 1480, z: 2100 } as const;

/** La main qui lâche les dés : en bas à droite du marbre, vers le haut à gauche. */
export const MAIN = { x: 1190, y: 790, dx: -0.58, dy: -0.81 } as const;

/** La planchette à pince et sa fiche de marque. */
export const PLANCHETTE = { x: 1322, y: 16, w: 566, h: 1048 } as const;

/** Le boîtier jaune et son coup-de-poing. */
export const BOITIER = { x: 96, y: 800, w: 300, h: 240 } as const;

/** Projette un point de la scène (hauteur `z`) sur l'écran, en pixels de scène. */
export function projeter(x: number, y: number, z: number): { x: number; y: number } {
  const f = OEIL.z / (OEIL.z - z);
  return { x: OEIL.x + (x - OEIL.x) * f, y: OEIL.y + (y - OEIL.y) * f };
}

/**
 * L'échelle de la scène dans une fenêtre : elle tient entière, centrée.
 *
 * Sous 0,6 (une fenêtre de moins de 1152 × 648), les chiffres de la fiche
 * passeraient sous dix pixels : la table reprend alors sa disposition souple,
 * celle du téléphone.
 */
export function echelle(largeur: number, hauteur: number): number {
  return Math.min(largeur / SCENE.w, hauteur / SCENE.h);
}

export const ECHELLE_MIN = 0.6;

export function atelierPossible(largeur: number, hauteur: number): boolean {
  return echelle(largeur, hauteur) >= ECHELLE_MIN;
}
