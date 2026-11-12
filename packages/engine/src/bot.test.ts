/**
 * Le robot : qu'il joue juste, et qu'il joue bien.
 *
 * Les moyennes sont mesurées sur des parties à graine fixe : le résultat est
 * donc reproductible, et un recul du robot fait échouer le test au lieu de
 * passer inaperçu. Les seuils laissent de la marge sous la mesure du jour
 * (voir le message du commit) ; l'ancien robot faisait 189 en moyenne et 68
 * en ordre imposé.
 */

import { describe, expect, it } from 'vitest';

import { chooseAction, chooseKeep, chooseSlot } from './bot.js';
import { applyAction, createGame } from './game.js';
import { createSeededRng } from './rng.js';
import { DEFAULT_OPTIONS } from './rules.js';
import { viewFor, type GameView } from './views.js';
import { type GameState, type RoomOptions, type Sheet } from './types.js';

function start(options: Partial<RoomOptions> = {}, count = 2): GameState {
  return createGame({ playerCount: count, options: { ...DEFAULT_OPTIONS, ...options } }).state;
}

/** La vue du siège 0 avec cette grille, cette main et ce nombre de lancers. */
function viewWith(
  sheet: Sheet,
  dice: number[],
  rolls: number,
  options: Partial<RoomOptions> = {},
): GameView {
  const state = start(options);
  const players = state.players.map((player, seat) => (seat === 0 ? { ...player, sheet } : player));
  return viewFor({ ...state, players, dice, rolls }, 0);
}

interface Stats {
  mean: number;
  bonusRate: number;
  chanceTurn: number;
}

function playMany(games: number, options: Partial<RoomOptions> = {}, seed = 2026): Stats {
  const rng = createSeededRng(seed);
  let sum = 0;
  let players = 0;
  let bonus = 0;
  const chanceTurns: number[] = [];
  for (let g = 0; g < games; g += 1) {
    let state = start(options);
    while (!state.over) {
      const action = chooseAction(viewFor(state, state.current));
      if (action.type === 'score' && action.slot === 'chance') chanceTurns.push(state.turn);
      const step = applyAction(state, action, rng, state.current);
      bonus += step.events.filter((event) => event.type === 'bonus-earned').length;
      state = step.state;
    }
    for (const player of viewFor(state, 0).players) {
      sum += player.total;
      players += 1;
    }
  }
  const chanceTurn = chanceTurns.reduce((a, b) => a + b, 0) / Math.max(1, chanceTurns.length);
  return { mean: sum / players, bonusRate: bonus / players, chanceTurn };
}

describe('le robot en ordre imposé (audit P1 n°2)', () => {
  it('vise la case imposée : avec « as » à remplir, il garde le 1 et pas les 6', () => {
    const view = viewWith({}, [1, 6, 6, 6, 2], 1, { ordreLibre: false });
    expect(view.writable).toEqual(['as']);
    expect(chooseKeep(view)).toEqual([true, false, false, false, false]);
  });

  it('vise la face de la case haute imposée, même minoritaire', () => {
    const sheet: Sheet = { as: 3, deux: 6, trois: 9 };
    const view = viewWith(sheet, [4, 5, 5, 5, 1], 1, { ordreLibre: false });
    expect(view.writable).toEqual(['quatre']);
    expect(chooseKeep(view)).toEqual([true, false, false, false, false]);
  });

  it('marque plus de 120 points en moyenne', () => {
    expect(playMany(60, { ordreLibre: false }).mean).toBeGreaterThan(120);
  }, 60_000);
});

describe('le robot en inscription libre (audit P2 n°6)', () => {
  it('garde 3 + 2 pour le full quand la case est libre', () => {
    // Brelan de 2 et paire de 5, deux relances : le full est à portée.
    const sheet: Sheet = { as: 3, deux: 6, trois: 9, quatre: 12, cinq: 15, six: 18, brelan: 20, carre: 0 };
    const view = viewWith(sheet, [2, 5, 2, 5, 2], 1);
    const action = chooseAction(view);
    // Le full est déjà fait : on l'inscrit.
    expect(action).toEqual({ type: 'score', slot: 'full' });
  });

  it('court après le full avec deux paires', () => {
    // Les suites sont prises : deux paires ne mènent plus qu'au full.
    const sheet: Sheet = {
      as: 3, deux: 6, trois: 9, quatre: 12, cinq: 15, six: 18,
      brelan: 20, carre: 0, yams: 0, petiteSuite: 30, grandeSuite: 40,
    };
    const view = viewWith(sheet, [3, 4, 3, 4, 1], 2);
    expect(chooseKeep(view)).toEqual([true, true, true, true, false]);
  });

  it('n’use pas la chance pour une petite main en début de partie', () => {
    const view = viewWith({}, [1, 2, 2, 4, 6], 3);
    expect(chooseSlot(view)).not.toBe('chance');
  });

  it('ne relance jamais un Yams', () => {
    const view = viewWith({}, [5, 5, 5, 5, 5], 1);
    expect(chooseAction(view)).toEqual({ type: 'score', slot: 'yams' });
  });

  it('joue mieux que l’ancien robot : moyenne, bonus des 63, chance tardive', () => {
    const stats = playMany(80);
    expect(stats.mean).toBeGreaterThan(215);
    expect(stats.bonusRate).toBeGreaterThan(0.4);
    expect(stats.chanceTurn).toBeGreaterThan(5);
  }, 60_000);
});

describe('le quatrième lancer (option mulligan)', () => {
  it('le robot ne le brûle pas pour rien', () => {
    // Une main correcte pour le brelan : pas de quoi dépenser l'unique jeton.
    const view = viewWith({}, [6, 6, 6, 3, 2], 3, { mulligan: true });
    expect(view.players[0]?.mulligans).toBe(1);
    expect(chooseAction(view).type).toBe('score');
  });
});
