/**
 * Le geste du jeu : la main sur les dés.
 *
 * On balaie les dés du doigt pour en ranger plusieurs d'un coup dans le casier,
 * et on les pousse vers le haut pour les lancer. Un simple toucher garde un dé,
 * comme partout. Tout ce qui décide est ici, sans React, pour se tester.
 */

/** En deçà, le doigt n'a pas bougé : c'est un toucher. */
export const JEU = 10;
/** La poussée qui lance : assez longue pour ne jamais partir seule. */
export const POUSSEE = 56;

export type Mode = 'toucher' | 'balayage' | 'poussee';

/** Ce que devient le geste, à sa première vraie course. Ensuite, il n'en change plus. */
export function lireGeste(dx: number, dy: number): Mode {
  if (Math.hypot(dx, dy) < JEU) return 'toucher';
  return dy < 0 && -dy > Math.abs(dx) * 1.2 ? 'poussee' : 'balayage';
}

/** La colonne du dé sous le doigt, de 0 à 4. Un dé garde la sienne jusque dans le casier. */
export function colonne(x: number, gauche: number, largeur: number): number {
  return Math.min(4, Math.max(0, Math.floor(((x - gauche) / largeur) * 5)));
}

/** Les dés à basculer entre deux positions du doigt, sans en sauter même s'il va vite. */
export function balayes(de: number, a: number, gardes: readonly boolean[], garder: boolean): number[] {
  const pas = a >= de ? 1 : -1;
  const liste: number[] = [];
  for (let i = de; i !== a + pas; i += pas) if ((gardes[i] === true) !== garder) liste.push(i);
  return liste;
}

/** De combien les dés se soulèvent sous la poussée : ils suivent, puis résistent. */
export function soulevement(dy: number): number {
  const course = Math.max(0, -dy);
  return course <= POUSSEE ? course * 0.7 : POUSSEE * 0.7 + (course - POUSSEE) * 0.15;
}
