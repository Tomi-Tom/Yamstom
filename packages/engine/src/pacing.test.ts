import { describe, expect, it } from 'vitest';

import {
  COMBO_MS,
  DICE_PACE,
  EVENT_HOLD,
  THROW_MS,
  YAMS_SCORED_MS,
  comboOf,
  displayHold,
  rollHold,
  thinkingDelay,
} from './pacing.js';
import type { GameEvent } from './types.js';

type Rolled = Extract<GameEvent, { type: 'dice-rolled' }>;
const rolled = (dice: number[], rollIndex = 1, seat = 1, kept = [false, false, false, false, false]): Rolled => ({
  type: 'dice-rolled',
  seat,
  dice,
  kept,
  rollIndex,
});

describe('les durées du lancer', () => {
  it('cinq dés à 500 ms, décalés de 65 ms : le dernier se pose à 760 ms', () => {
    expect(THROW_MS).toBe(760);
  });

  it('une main ordinaire tient le temps du jet, ni plus ni moins', () => {
    expect(rollHold(rolled([1, 2, 4, 4, 6]))).toBe(THROW_MS);
  });

  it('un Yams qui tombe allonge le jet de 700 ms, une grande suite de 350', () => {
    expect(rollHold(rolled([3, 3, 3, 3, 3]))).toBe(THROW_MS + 700);
    expect(rollHold(rolled([2, 3, 4, 5, 6]))).toBe(THROW_MS + 350);
    expect(rollHold(rolled([2, 2, 5, 5, 5]))).toBe(THROW_MS + COMBO_MS.full);
  });

  it('la garde d’un autre joueur se montre 280 ms avant sa relance', () => {
    const keep = [true, true, false, false, false];
    expect(rollHold(rolled([5, 5, 1, 2, 4], 2, 1, keep), 0)).toBe(DICE_PACE.keep + THROW_MS);
    // Mon propre jet : pas de battement de garde.
    expect(rollHold(rolled([5, 5, 1, 2, 4], 2, 1, keep), 1)).toBe(THROW_MS);
    // Rien de gardé : rien à montrer.
    expect(rollHold(rolled([5, 5, 1, 2, 4], 2, 1), 0)).toBe(THROW_MS);
  });
});

describe('les belles mains', () => {
  it('rend le plus beau nom', () => {
    expect(comboOf([6, 6, 6, 6, 6])).toBe('yams');
    expect(comboOf([1, 2, 3, 4, 5])).toBe('grandeSuite');
    expect(comboOf([4, 4, 4, 4, 1])).toBe('carre');
    expect(comboOf([3, 3, 1, 1, 1])).toBe('full');
    expect(comboOf([1, 2, 3, 4, 4])).toBe('petiteSuite');
    expect(comboOf([2, 2, 2, 5, 6])).toBe('brelan');
    expect(comboOf([1, 1, 3, 5, 6])).toBeNull();
    expect(comboOf([])).toBeNull();
  });
});

describe('la pause d’un envoi', () => {
  it('additionne les évènements, qui se jouent l’un après l’autre', () => {
    const events: GameEvent[] = [
      { type: 'slot-scored', seat: 0, slot: 'six', points: 18, dice: [6, 6, 6, 1, 2] },
      { type: 'bonus-earned', seat: 0, points: 35 },
      { type: 'turn-started', seat: 1, turn: 4 },
    ];
    expect(displayHold(events)).toBe(EVENT_HOLD['slot-scored'] + 900 + 350);
  });

  it('un Yams inscrit tient sa fête jusqu’au bout', () => {
    const events: GameEvent[] = [
      { type: 'slot-scored', seat: 0, slot: 'yams', points: 50, dice: [2, 2, 2, 2, 2] },
    ];
    expect(displayHold(events)).toBe(YAMS_SCORED_MS);
  });
});

describe('la réflexion des robots', () => {
  it('reste dans ses bornes : ~500, ~900 et ~1 000 ms', () => {
    expect(thinkingDelay('firstRoll', () => 0)).toBe(400);
    expect(thinkingDelay('reroll', () => 0.5)).toBe(900);
    expect(thinkingDelay('score', () => 0.5)).toBe(1000);
    expect(thinkingDelay('score', () => 0.9999)).toBeLessThan(1150);
  });
});
