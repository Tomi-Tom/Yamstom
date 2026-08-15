/**
 * Le calcul des cases, cas par cas.
 *
 * Chaque test cite la règle de docs/RULES.md qu'il vérifie : une régression se
 * relie ainsi directement à la ligne du document qu'elle viole.
 */

import { describe, expect, it } from 'vitest';

import { DEFAULT_OPTIONS } from './rules.js';
import { isFull, isValidHand, isYams, scoreFor } from './score.js';
import { SLOTS, type RoomOptions, type Slot } from './types.js';

const base: RoomOptions = DEFAULT_OPTIONS;
const joker: RoomOptions = { ...DEFAULT_OPTIONS, yamsJoker: true };

const score = (dice: number[], slot: Slot, options = base) => scoreFor(dice, slot, options);

describe('partie haute (R51, R52, R53)', () => {
  it('R51 — as : la somme des dés montrant la face', () => {
    expect(score([1, 1, 4, 5, 6], 'as')).toBe(2);
    expect(score([2, 2, 2, 5, 1], 'deux')).toBe(6);
    expect(score([3, 3, 4, 4, 4], 'trois')).toBe(6);
    expect(score([4, 4, 4, 1, 2], 'quatre')).toBe(12);
    expect(score([5, 5, 1, 1, 1], 'cinq')).toBe(10);
    expect(score([6, 6, 6, 2, 2], 'six')).toBe(18);
  });

  it('R51 — maximum de chaque case : cinq fois la face', () => {
    expect(score([1, 1, 1, 1, 1], 'as')).toBe(5);
    expect(score([2, 2, 2, 2, 2], 'deux')).toBe(10);
    expect(score([3, 3, 3, 3, 3], 'trois')).toBe(15);
    expect(score([4, 4, 4, 4, 4], 'quatre')).toBe(20);
    expect(score([5, 5, 5, 5, 5], 'cinq')).toBe(25);
    expect(score([6, 6, 6, 6, 6], 'six')).toBe(30);
  });

  it('R52 — aucun dé de la face : zéro', () => {
    expect(score([2, 3, 4, 5, 6], 'as')).toBe(0);
    expect(score([1, 1, 3, 4, 5], 'deux')).toBe(0);
    expect(score([1, 2, 4, 5, 6], 'trois')).toBe(0);
    expect(score([1, 2, 3, 5, 6], 'quatre')).toBe(0);
    expect(score([1, 2, 3, 4, 6], 'cinq')).toBe(0);
    expect(score([1, 2, 3, 4, 5], 'six')).toBe(0);
  });

  it('R53 — les autres dés sont ignorés', () => {
    // Le brelan d'as ne compte pas dans la case cinq.
    expect(score([5, 5, 1, 1, 1], 'cinq')).toBe(10);
  });
});

describe('brelan (R61 à R64)', () => {
  it('R62 — la somme des CINQ dés, pas seulement du brelan', () => {
    expect(score([4, 4, 4, 2, 1], 'brelan')).toBe(15);
  });

  it('R64 — un carré est aussi un brelan', () => {
    expect(score([6, 6, 6, 6, 1], 'brelan')).toBe(25);
  });

  it('R64 — un Yams est aussi un brelan', () => {
    expect(score([5, 5, 5, 5, 5], 'brelan')).toBe(25);
  });

  it('R63 — deux paires ne font pas un brelan', () => {
    expect(score([2, 2, 3, 3, 4], 'brelan')).toBe(0);
  });

  it('R62 — brelan valide au score le plus bas', () => {
    expect(score([1, 1, 1, 1, 1], 'brelan')).toBe(5);
  });
});

describe('carré (R65 à R68)', () => {
  it('R66 — le cinquième dé compte, même hors du carré', () => {
    expect(score([3, 3, 3, 3, 6], 'carre')).toBe(18);
  });

  it('R68 — un Yams est aussi un carré', () => {
    expect(score([2, 2, 2, 2, 2], 'carre')).toBe(10);
  });

  it('R67 — un brelan seul ne suffit pas', () => {
    expect(score([5, 5, 5, 1, 2], 'carre')).toBe(0);
  });

  it('R66 — bornes de la case', () => {
    expect(score([1, 1, 1, 1, 1], 'carre')).toBe(5);
    expect(score([6, 6, 6, 6, 6], 'carre')).toBe(30);
  });
});

describe('full (R69 à R73)', () => {
  it('R70 — vingt-cinq points fixes, quelles que soient les valeurs', () => {
    expect(score([3, 3, 3, 5, 5], 'full')).toBe(25);
    expect(score([6, 6, 1, 1, 1], 'full')).toBe(25);
  });

  it('R72bis — cinq dés identiques ne font PAS un full en règle de base', () => {
    expect(score([4, 4, 4, 4, 4], 'full')).toBe(0);
  });

  it('R73 — un carré plus un dé isolé n’est pas un full', () => {
    expect(score([2, 2, 2, 2, 5], 'full')).toBe(0);
  });

  it('R71bis — deux paires plus un dé isolé non plus', () => {
    expect(score([1, 1, 2, 2, 3], 'full')).toBe(0);
  });

  it('R69 — isFull suit la même règle stricte', () => {
    expect(isFull([3, 3, 3, 5, 5])).toBe(true);
    expect(isFull([4, 4, 4, 4, 4])).toBe(false);
  });
});

describe('petite suite (R74 à R78)', () => {
  it('R74 — quatre consécutifs, cinquième dé libre', () => {
    expect(score([1, 2, 3, 4, 6], 'petiteSuite')).toBe(30);
    expect(score([3, 4, 5, 6, 6], 'petiteSuite')).toBe(30);
  });

  it('R77 — une grande suite compte comme petite suite', () => {
    expect(score([2, 3, 4, 5, 6], 'petiteSuite')).toBe(30);
    expect(score([1, 2, 3, 4, 5], 'petiteSuite')).toBe(30);
  });

  it('R78 — un doublon ne casse pas la suite', () => {
    expect(score([1, 1, 2, 3, 4], 'petiteSuite')).toBe(30);
  });

  it('R76 — une face manquante casse tout', () => {
    expect(score([2, 3, 4, 4, 6], 'petiteSuite')).toBe(0);
    expect(score([6, 6, 6, 6, 6], 'petiteSuite')).toBe(0);
  });
});

describe('grande suite (R79 à R82)', () => {
  it('R80 — quarante points pour les deux suites possibles', () => {
    expect(score([1, 2, 3, 4, 5], 'grandeSuite')).toBe(40);
    expect(score([2, 3, 4, 5, 6], 'grandeSuite')).toBe(40);
  });

  it('R82 — l’ordre des dés est sans importance', () => {
    expect(score([6, 5, 4, 3, 2], 'grandeSuite')).toBe(40);
  });

  it('R81bis — quatre consécutifs seulement, ou un doublon : zéro', () => {
    expect(score([1, 2, 3, 4, 6], 'grandeSuite')).toBe(0);
    expect(score([2, 3, 4, 5, 5], 'grandeSuite')).toBe(0);
  });
});

describe('yams et chance (R83 à R88)', () => {
  it('R84 — cinquante points, quelle que soit la face', () => {
    expect(score([4, 4, 4, 4, 4], 'yams')).toBe(50);
    expect(score([1, 1, 1, 1, 1], 'yams')).toBe(50);
  });

  it('R85 — un carré n’est pas un Yams', () => {
    expect(score([6, 6, 6, 6, 1], 'yams')).toBe(0);
  });

  it('R87, R88 — chance vaut la somme et ne peut jamais valoir zéro', () => {
    expect(score([1, 2, 3, 4, 5], 'chance')).toBe(15);
    expect(score([6, 6, 6, 6, 6], 'chance')).toBe(30);
    expect(score([1, 1, 1, 1, 1], 'chance')).toBe(5);
  });
});

describe('joker (R113a, R113b, R113c)', () => {
  const ctx = { jokerActive: true };

  it('R113a — le joker paie plein tarif dans full, petite et grande suite', () => {
    expect(scoreFor([5, 5, 5, 5, 5], 'full', joker, ctx)).toBe(25);
    expect(scoreFor([3, 3, 3, 3, 3], 'petiteSuite', joker, ctx)).toBe(30);
    expect(scoreFor([5, 5, 5, 5, 5], 'grandeSuite', joker, ctx)).toBe(40);
  });

  it('R113b — les autres cases basses valaient déjà leur pleine valeur', () => {
    expect(scoreFor([3, 3, 3, 3, 3], 'chance', joker, ctx)).toBe(15);
    expect(scoreFor([3, 3, 3, 3, 3], 'brelan', joker, ctx)).toBe(15);
    expect(scoreFor([3, 3, 3, 3, 3], 'carre', joker, ctx)).toBe(15);
  });

  it('R113c — le joker ne touche pas la partie haute', () => {
    expect(scoreFor([4, 4, 4, 4, 4], 'quatre', joker, ctx)).toBe(20);
    expect(scoreFor([4, 4, 4, 4, 4], 'cinq', joker, ctx)).toBe(0);
  });

  it('R113h — sans l’option, le joker n’existe pas', () => {
    expect(scoreFor([5, 5, 5, 5, 5], 'full', base, ctx)).toBe(0);
  });

  it('R113 — le joker exige cinq dés identiques', () => {
    expect(scoreFor([5, 5, 5, 5, 1], 'full', joker, ctx)).toBe(0);
  });
});

describe('propriétés générales, sur les 252 mains possibles', () => {
  /** Toutes les mains de cinq dés, à l'ordre près. */
  const hands: number[][] = [];
  for (let a = 1; a <= 6; a += 1)
    for (let b = a; b <= 6; b += 1)
      for (let c = b; c <= 6; c += 1)
        for (let d = c; d <= 6; d += 1)
          for (let e = d; e <= 6; e += 1) hands.push([a, b, c, d, e]);

  it('il y a bien 252 mains distinctes', () => {
    expect(hands).toHaveLength(252);
  });

  it('R50 — aucune case ne lève, et rend toujours un entier positif ou nul', () => {
    for (const hand of hands) {
      for (const slot of SLOTS) {
        const points = scoreFor(hand, slot, base);
        expect(Number.isInteger(points)).toBe(true);
        expect(points).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('R64, R68 — un carré implique un brelan, un Yams implique les deux', () => {
    for (const hand of hands) {
      if (score(hand, 'carre') > 0) expect(score(hand, 'brelan')).toBeGreaterThan(0);
      if (isYams(hand)) {
        expect(score(hand, 'brelan')).toBeGreaterThan(0);
        expect(score(hand, 'carre')).toBeGreaterThan(0);
      }
    }
  });

  it('R77 — une grande suite implique toujours une petite suite', () => {
    for (const hand of hands) {
      if (score(hand, 'grandeSuite') === 40) expect(score(hand, 'petiteSuite')).toBe(30);
    }
  });

  it('R50 — le score ne dépend que du multiset, jamais de l’ordre', () => {
    for (const hand of hands) {
      const shuffled = [...hand].reverse();
      for (const slot of SLOTS) {
        expect(scoreFor(shuffled, slot, base)).toBe(scoreFor(hand, slot, base));
      }
    }
  });

  it('R88 — chance est la seule case qui ne vaut jamais zéro', () => {
    for (const hand of hands) expect(score(hand, 'chance')).toBeGreaterThanOrEqual(5);
  });
});

describe('mains invalides', () => {
  it('une main mal formée est une erreur d’appelant, pas un coup refusé', () => {
    expect(isValidHand([1, 2, 3, 4])).toBe(false);
    expect(isValidHand([1, 2, 3, 4, 7])).toBe(false);
    expect(() => scoreFor([1, 2, 3, 4], 'chance', base)).toThrow(RangeError);
    expect(() => scoreFor([0, 2, 3, 4, 5], 'chance', base)).toThrow(RangeError);
  });
});
