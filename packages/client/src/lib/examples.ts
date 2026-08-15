/**
 * Un exemple de main pour chaque case, à montrer au survol du nom.
 *
 * Le Yams se joue avec treize combinaisons dont personne ne se rappelle le
 * barème exact au moment où il faut choisir. Une phrase de règle aide, mais une
 * phrase plus **cinq dés dessinés, dont ceux qui comptent sont détachés**, se
 * comprend sans être lue : on voit trois faces identiques mises en avant, deux
 * autres en retrait, et le brelan est expliqué.
 *
 * Deux principes tiennent ce fichier.
 *
 * **Le score de l'exemple n'est jamais écrit à la main.** Il est calculé par le
 * moteur, avec les options de la table courante. Sans cela, activer le comptage
 * français du brelan ferait mentir l'infobulle, ce qui est pire que de ne rien
 * afficher : le joueur croirait avoir compris.
 *
 * **L'exemple est fixe, pas tiré au hasard.** Une combinaison qui change de dés
 * à chaque survol se relit à chaque fois. Un exemple stable finit par se
 * reconnaître d'un coup d'œil, ce qui est exactement le but.
 */

import {
  contextFor,
  scoreFor,
  type RoomOptions,
  type Slot,
} from '@yamstom/engine';

export interface SlotExample {
  /** Les cinq dés de l'exemple, dans un ordre qui ne bouge jamais. */
  dice: number[];
  /**
   * Les positions des dés qui font la combinaison.
   *
   * Ce n'est pas toujours ce qui rapporte : sans le comptage français, un
   * brelan paie la somme des cinq dés alors que trois seulement le forment.
   * On met en avant ce qui **définit** la combinaison, et la phrase de règle
   * dit ce qui compte.
   */
  key: number[];
}

/** Une main de six faces, deux exemplaires écartés pour rester lisible. */
const UPPER: Record<string, SlotExample> = {
  as: { dice: [1, 4, 1, 1, 6], key: [0, 2, 3] },
  deux: { dice: [2, 5, 2, 2, 3], key: [0, 2, 3] },
  trois: { dice: [3, 3, 6, 3, 1], key: [0, 1, 3] },
  quatre: { dice: [4, 2, 4, 4, 5], key: [0, 2, 3] },
  cinq: { dice: [5, 5, 1, 5, 3], key: [0, 1, 3] },
  six: { dice: [6, 3, 6, 6, 2], key: [0, 2, 3] },
};

const LOWER: Record<string, SlotExample> = {
  // Trois cinq et deux dés dépareillés : un brelan franc, pas un carré déguisé.
  brelan: { dice: [5, 5, 5, 2, 6], key: [0, 1, 2] },
  carre: { dice: [3, 3, 3, 3, 6], key: [0, 1, 2, 3] },
  full: { dice: [4, 4, 4, 2, 2], key: [0, 1, 2, 3, 4] },
  // Quatre faces qui se suivent, et un intrus qui montre bien que la cinquième
  // n'a pas à suivre.
  petiteSuite: { dice: [3, 4, 5, 6, 6], key: [0, 1, 2, 3] },
  grandeSuite: { dice: [2, 3, 4, 5, 6], key: [0, 1, 2, 3, 4] },
  yams: { dice: [6, 6, 6, 6, 6], key: [0, 1, 2, 3, 4] },
  chance: { dice: [6, 5, 6, 4, 5], key: [0, 1, 2, 3, 4] },
};

const EXAMPLES: Record<string, SlotExample> = { ...UPPER, ...LOWER };

/** L'exemple d'une case, et ce qu'il rapporte avec les options de la table. */
export function exampleFor(
  slot: Slot,
  options: RoomOptions,
): { dice: number[]; key: number[]; points: number } {
  const example = EXAMPLES[slot] ?? { dice: [1, 2, 3, 4, 5], key: [] };
  // Feuille vide et deuxième lancer : le cas ordinaire. Passer le premier
  // lancer ferait afficher 100 au Yams dès que l'option « Yams du premier
  // coup » est active, ce qui n'est vrai qu'une fois sur trois.
  const ctx = contextFor({}, example.dice, options, 2);
  return {
    dice: [...example.dice],
    key: [...example.key],
    points: scoreFor(example.dice, slot, options, ctx),
  };
}

/**
 * Une seconde main, pour les cases où un seul exemple ment par omission.
 *
 * Le cas qui la justifie est le zéro : montrer qu'une combinaison **ratée**
 * vaut zéro et non « rien du tout » évite la question la plus posée par un
 * débutant, celle de savoir ce qui se passe quand on n'a pas la figure.
 * Rend `null` là où le contre-exemple n'apprendrait rien.
 */
export function counterExampleFor(
  slot: Slot,
  options: RoomOptions,
): { dice: number[]; points: number } | null {
  const misses: Record<string, number[]> = {
    brelan: [5, 5, 2, 6, 1],
    carre: [3, 3, 3, 6, 1],
    full: [4, 4, 4, 2, 5],
    petiteSuite: [3, 4, 6, 6, 1],
    grandeSuite: [2, 3, 4, 6, 6],
    yams: [6, 6, 6, 6, 1],
  };
  const dice = misses[slot];
  if (dice === undefined) return null;
  const ctx = contextFor({}, dice, options, 2);
  return { dice: [...dice], points: scoreFor(dice, slot, options, ctx) };
}
