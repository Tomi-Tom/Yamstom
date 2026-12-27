import { describe, expect, it } from 'vitest';

import { balayes, colonne, lireGeste, POUSSEE, soulevement } from './gestes.js';

describe('la main sur les dés', () => {
  it('distingue le toucher, le balayage et la poussée', () => {
    expect(lireGeste(4, -5)).toBe('toucher');
    expect(lireGeste(30, -8)).toBe('balayage');
    expect(lireGeste(6, -30)).toBe('poussee');
    // Vers le bas ou en biais, jamais un lancer.
    expect(lireGeste(0, 40)).toBe('balayage');
    expect(lireGeste(28, -28)).toBe('balayage');
  });

  it('trouve la colonne du dé, même au-delà des bords', () => {
    expect([5, 99, 101, 499].map((x) => colonne(x, 0, 500))).toEqual([0, 0, 1, 4]);
    expect(colonne(-40, 0, 500)).toBe(0);
    expect(colonne(900, 0, 500)).toBe(4);
  });

  it('un balayage rapide ne saute aucun dé, et ne retouche pas ceux qui sont déjà bien', () => {
    expect(balayes(0, 4, [true, false, true, false, false], true)).toEqual([1, 3, 4]);
    expect(balayes(3, 1, [true, true, true, true, true], false)).toEqual([3, 2, 1]);
    expect(balayes(2, 2, [], true)).toEqual([2]);
  });

  it('les dés suivent le doigt puis résistent', () => {
    expect(soulevement(20)).toBe(0);
    expect(soulevement(-POUSSEE * 3)).toBeLessThan(POUSSEE * 1.1);
    expect(soulevement(-40)).toBeGreaterThan(soulevement(-20));
  });
});
