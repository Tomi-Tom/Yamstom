import { describe, expect, it } from 'vitest';

import { simulateFloor } from './rhythm.js';

/**
 * Le plancher que l'écran impose, pas celui que met un joueur à décider.
 *
 * Mesuré à la conception de ce plan, moyenne sur 20 parties simulées par le
 * robot honnête du moteur : ~50,5 s à deux joueurs, ~149 s à six. Les seuils
 * ci-dessous gardent une marge large : ce test doit rester vert si quelqu'un
 * raccourcit une pose, et rouge si quelqu'un en ajoute une sans le décider
 * consciemment (les gestes de la partie 5, en particulier).
 *
 * 12 nov. : le tempo vient désormais du moteur (`pacing.ts`) — jet de 760 ms,
 * garde de l'adversaire 280 ms, passage de main 350 ms, accents des belles
 * mains — et le robot, plus fort, relance davantage. Mesuré alors : ~94 s à
 * deux, ~280 s à six. Les seuils suivent, avec la même marge d'esprit.
 */
describe('simulateFloor', () => {
  it('reste sous 105 s de plancher forcé à deux joueurs', () => {
    const reports = Array.from({ length: 20 }, (_, seed) => simulateFloor(2, seed + 1));
    const avg = reports.reduce((sum, r) => sum + r.floorMs, 0) / reports.length;
    expect(avg).toBeLessThan(105_000);
    expect(reports.every((r) => r.turns === 13)).toBe(true);
  });

  it('reste sous 300 s de plancher forcé à six joueurs', () => {
    const reports = Array.from({ length: 20 }, (_, seed) => simulateFloor(6, seed + 1));
    const avg = reports.reduce((sum, r) => sum + r.floorMs, 0) / reports.length;
    expect(avg).toBeLessThan(300_000);
    expect(reports.every((r) => r.turns === 13)).toBe(true);
  });
});
