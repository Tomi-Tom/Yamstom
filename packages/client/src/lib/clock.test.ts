import { describe, expect, it } from 'vitest';

import {
  CLOCK_RESYNC_MS,
  elapsedRatio,
  formatCountdown,
  nextClockOffset,
  remainingMs,
} from './clock.js';

describe('décalage d’horloge', () => {
  it('s’ancre sur la première mesure', () => {
    expect(nextClockOffset(null, 1_000_000, 900_000)).toBe(100_000);
  });

  it('ignore les variations de latence', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    const jittered = nextClockOffset(anchored, 1_000_500, 900_000);
    expect(jittered).toBe(anchored);
  });

  it('se réancre quand l’écart devient visible', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    const drifted = nextClockOffset(anchored, 1_000_000 + CLOCK_RESYNC_MS + 1, 900_000);
    expect(drifted).toBe(100_000 + CLOCK_RESYNC_MS + 1);
  });

  it('se réancre aussi quand la machine part en avance', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    const drifted = nextClockOffset(anchored, 1_000_000, 900_000 + CLOCK_RESYNC_MS + 1);
    expect(drifted).toBe(100_000 - CLOCK_RESYNC_MS - 1);
  });
});

describe('temps restant', () => {
  it('compare l’échéance à l’horloge du serveur, jamais à celle de la machine', () => {
    // Machine en retard de 100 s : sans correction, le tour paraîtrait durer
    // 145 s au lieu de 45.
    const offset = nextClockOffset(null, 1_000_000, 900_000);
    expect(remainingMs(1_045_000, offset, 900_000)).toBe(45_000);
  });

  it('ne descend jamais sous zéro', () => {
    expect(remainingMs(1_000_000, 0, 1_005_000)).toBe(0);
  });

  it('vaut zéro quand le siège n’a rien à jouer', () => {
    expect(remainingMs(null, 4_200, 900_000)).toBe(0);
  });

  it('tolère une horloge pas encore ancrée', () => {
    expect(remainingMs(1_000_000, null, 990_000)).toBe(10_000);
  });
});

describe('part écoulée', () => {
  it('va de zéro à un sur la durée pleine', () => {
    expect(elapsedRatio(1_045_000, 45_000, 0, 1_000_000)).toBe(0);
    expect(elapsedRatio(1_045_000, 45_000, 0, 1_022_500)).toBeCloseTo(0.5);
    expect(elapsedRatio(1_045_000, 45_000, 0, 1_045_000)).toBe(1);
  });

  it('reste bornée après l’échéance', () => {
    expect(elapsedRatio(1_045_000, 45_000, 0, 1_090_000)).toBe(1);
  });

  // Une barre absente vaut mieux qu'une barre qui ment.
  it('rend zéro sans durée pleine connue', () => {
    expect(elapsedRatio(1_045_000, null, 0, 1_022_500)).toBe(0);
    expect(elapsedRatio(null, 45_000, 0, 1_022_500)).toBe(0);
  });
});

describe('décompte lisible', () => {
  it('arrondit au plafond pour ne pas afficher zéro trop tôt', () => {
    expect(formatCountdown(45_000)).toBe('0:45');
    expect(formatCountdown(9_100)).toBe('0:10');
    expect(formatCountdown(1)).toBe('0:01');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(65_000)).toBe('1:05');
  });
});
