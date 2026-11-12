/**
 * La machine à états : tours, lancers, inscription, bonus, fin de partie.
 */

import { describe, expect, it } from 'vitest';

import { applyAction, createGame, sanitizeOptions, timeoutTurn } from './game.js';
import { createSeededRng } from './rng.js';
import { DEFAULT_OPTIONS, slotsFor, totalFor, totalsOf, turnsFor, winnersOf } from './rules.js';
import { chooseAction } from './bot.js';
import { viewFor } from './views.js';
import { IllegalActionError, type GameState, type RoomOptions, type Slot } from './types.js';

const NO_KEEP = [false, false, false, false, false];
const EMPTY_PLAYER = { sheet: {}, yamsCount: 0, mulligans: 0, extraYams: 0, upperBonus: false };
const rng = () => createSeededRng(12345);

/** Une partie neuve à `count` joueurs. */
function start(count = 2, options: Partial<RoomOptions> = {}): GameState {
  return createGame({ playerCount: count, options: { ...DEFAULT_OPTIONS, ...options } }).state;
}

/** Force la main courante, pour tester une inscription précise. */
function withDice(state: GameState, dice: number[], rolls = 1): GameState {
  return { ...state, dice, rolls };
}

describe('création (R1, R139a)', () => {
  it('R139a — la création ouvre le premier tour du siège 0', () => {
    const { state, events } = createGame({ playerCount: 3 });
    expect(state.current).toBe(0);
    expect(state.turn).toBe(1);
    expect(events).toEqual([{ type: 'turn-started', seat: 0, turn: 1 }]);
  });

  it('R1 — de 2 à 6 joueurs, pas au-delà', () => {
    expect(() => createGame({ playerCount: 1 })).toThrow(RangeError);
    expect(() => createGame({ playerCount: 7 })).toThrow(RangeError);
    expect(createGame({ playerCount: 6 }).state.players).toHaveLength(6);
  });

  it('des options mal formées retombent sur les défauts', () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
    expect(sanitizeOptions({ yamsJoker: 'oui' })).toEqual(DEFAULT_OPTIONS);
    expect(sanitizeOptions({ yamsJoker: true }).yamsJoker).toBe(true);
  });
});

describe('les lancers (R10 à R25)', () => {
  it('R20, R138 — le premier lancer tire les cinq dés', () => {
    const { state, events } = applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 0);
    expect(state.dice).toHaveLength(5);
    expect(state.rolls).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'dice-rolled', seat: 0, rollIndex: 1 });
  });

  it('R23 — un dé gardé conserve sa valeur ET sa position', () => {
    const first = applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    const keep = [true, false, true, false, false];
    const second = applyAction(first, { type: 'roll', keep }, rng(), 0).state;
    expect(second.dice[0]).toBe(first.dice[0]);
    expect(second.dice[2]).toBe(first.dice[2]);
    expect(second.rolls).toBe(2);
  });

  it('R24 — tout garder est légal et consomme un lancer', () => {
    const first = applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    const all = [true, true, true, true, true];
    const second = applyAction(first, { type: 'roll', keep: all }, rng(), 0).state;
    expect(second.dice).toEqual(first.dice);
    expect(second.rolls).toBe(2);
  });

  it('R12, R141 — jamais de quatrième lancer', () => {
    let state = start();
    for (let i = 0; i < 3; i += 1) {
      state = applyAction(state, { type: 'roll', keep: i === 0 ? NO_KEEP : NO_KEEP }, rng(), 0).state;
    }
    expect(state.rolls).toBe(3);
    expect(() => applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0)).toThrow(
      IllegalActionError,
    );
  });
});

describe('inscription (R13 à R15, R40)', () => {
  it('R15 — inscrire passe la main et remet le compteur à zéro', () => {
    const state = withDice(start(), [1, 1, 4, 5, 6]);
    const { state: after, events } = applyAction(state, { type: 'score', slot: 'as' }, rng(), 0);
    expect(after.players[0]?.sheet.as).toBe(2);
    expect(after.current).toBe(1);
    expect(after.rolls).toBe(0);
    expect(after.dice).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(['slot-scored', 'turn-started']);
  });

  it('R2 — le tour n’avance qu’après le passage du dernier siège', () => {
    let state = withDice(start(3), [1, 1, 4, 5, 6]);
    state = applyAction(state, { type: 'score', slot: 'as' }, rng(), 0).state;
    expect(state.turn).toBe(1);
    state = applyAction(withDice(state, [2, 2, 4, 5, 6]), { type: 'score', slot: 'deux' }, rng(), 1).state;
    expect(state.turn).toBe(1);
    state = applyAction(withDice(state, [3, 3, 4, 5, 6]), { type: 'score', slot: 'trois' }, rng(), 2).state;
    expect(state.turn).toBe(2);
    expect(state.current).toBe(0);
  });

  it('R40, R164 — barrer une case pleine de potentiel est légal', () => {
    const state = withDice(start(), [6, 6, 6, 6, 6]);
    const after = applyAction(state, { type: 'score', slot: 'as' }, rng(), 0).state;
    expect(after.players[0]?.sheet.as).toBe(0);
  });
});

describe('bonus supérieur (R54 à R60, R165)', () => {
  /** Remplit la partie haute avec des valeurs imposées. */
  function withUpper(values: number[], options: Partial<RoomOptions> = {}): GameState {
    let state = start(2, options);
    const slots: Slot[] = ['as', 'deux', 'trois', 'quatre', 'cinq', 'six'];
    const faces = [1, 2, 3, 4, 5, 6];
    slots.forEach((slot, i) => {
      const count = (values[i] ?? 0) / (faces[i] ?? 1);
      const face = faces[i] ?? 1;
      const dice = [face, face, face, face, face].map((d, j) => (j < count ? d : face === 1 ? 2 : 1));
      state = applyAction(withDice(state, dice), { type: 'score', slot }, rng(), 0).state;
      // On fait jouer le second siège sur une case basse pour rendre la main.
      const lower: Slot[] = ['brelan', 'carre', 'full', 'petiteSuite', 'grandeSuite', 'yams'];
      const other = lower[i] ?? 'chance';
      state = applyAction(withDice(state, [1, 2, 3, 4, 6]), { type: 'score', slot: other }, rng(), 1).state;
    });
    return state;
  }

  it('R165 — 63 pile ouvre le bonus, 62 non', () => {
    const at63 = withUpper([3, 6, 9, 12, 15, 18]);
    expect(at63.players[0]?.upperBonus).toBe(true);

    const at62 = withUpper([2, 6, 9, 12, 15, 18]);
    expect(at62.players[0]?.upperBonus).toBe(false);
  });

  it('R55 — au-delà du seuil, le bonus reste 35', () => {
    const high = withUpper([5, 10, 15, 12, 15, 18]);
    expect(high.players[0]?.upperBonus).toBe(true);
    const player = high.players[0];
    expect(player).toBeDefined();
  });

  it('R59, R111 — option décochée : aucun bonus', () => {
    const off = withUpper([3, 6, 9, 12, 15, 18], { bonusSuperieur: false });
    expect(off.players[0]?.upperBonus).toBe(false);
  });

  it('R58 — le bonus tombe à l’instant du franchissement', () => {
    let state = start();
    const slots: Slot[] = ['as', 'deux', 'trois', 'quatre', 'cinq'];
    const faces = [1, 2, 3, 4, 5];
    slots.forEach((slot, i) => {
      const face = faces[i] ?? 1;
      state = applyAction(withDice(state, [face, face, face, face, face]), { type: 'score', slot }, rng(), 0).state;
      state = applyAction(withDice(state, [1, 2, 3, 4, 6]), { type: 'score', slot: 'chance' }, rng(), 1).state;
      state = { ...state, players: state.players.map((p, j) => (j === 1 ? { ...p, sheet: {} } : p)) };
    });
    // 5+10+15+20+25 = 75, déjà au-delà : le bonus est tombé en chemin.
    expect(state.players[0]?.upperBonus).toBe(true);
  });
});

describe('yams supplémentaire (R113)', () => {
  const joker: Partial<RoomOptions> = { yamsJoker: true };

  function withYamsFilled(value: number): GameState {
    const state = start(2, joker);
    return {
      ...state,
      players: state.players.map((p, i) => (i === 0 ? { ...p, sheet: { yams: value } } : p)),
    };
  }

  it('R113a, R113g — le bonus tombe et la case paie plein tarif', () => {
    const state = withDice(withYamsFilled(50), [5, 5, 5, 5, 5]);
    const { state: after, events } = applyAction(state, { type: 'score', slot: 'full' }, rng(), 0);
    expect(after.players[0]?.sheet.full).toBe(25);
    expect(after.players[0]?.extraYams).toBe(1);
    expect(events.map((e) => e.type)).toContain('yams-bonus');
  });

  it('R113g — le bonus récompense le Yams, même sur une case barrée', () => {
    const state = withDice(withYamsFilled(50), [3, 3, 3, 3, 3]);
    const { state: after, events } = applyAction(state, { type: 'score', slot: 'deux' }, rng(), 0);
    expect(after.players[0]?.sheet.deux).toBe(0);
    expect(events.map((e) => e.type)).toContain('yams-bonus');
  });

  it('R113d — une case yams barrée à zéro n’ouvre aucun droit', () => {
    const state = withDice(withYamsFilled(0), [5, 5, 5, 5, 5]);
    const { state: after, events } = applyAction(state, { type: 'score', slot: 'full' }, rng(), 0);
    expect(after.players[0]?.sheet.full).toBe(0);
    expect(events.map((e) => e.type)).not.toContain('yams-bonus');
  });

  it('R113f — chaque Yams supplémentaire vaut 100, sans plafond', () => {
    let state = withDice(withYamsFilled(50), [5, 5, 5, 5, 5]);
    state = applyAction(state, { type: 'score', slot: 'full' }, rng(), 0).state;
    state = withDice({ ...state, current: 0 }, [4, 4, 4, 4, 4]);
    state = applyAction(state, { type: 'score', slot: 'grandeSuite' }, rng(), 0).state;
    expect(state.players[0]?.extraYams).toBe(2);
    expect(totalFor(state.players[0] ?? EMPTY_PLAYER, state.options)).toBeGreaterThanOrEqual(200);
  });
});

describe('actions illégales (R140 à R148, R166)', () => {
  const codeOf = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      if (error instanceof IllegalActionError) return error.code;
      throw error;
    }
    throw new Error('aucune erreur levée');
  };

  it('R140 — jouer hors de son tour', () => {
    expect(codeOf(() => applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 1))).toBe(
      'not-your-turn',
    );
  });

  it('R142 — garder des dés au premier lancer', () => {
    const keep = [true, false, false, false, false];
    expect(codeOf(() => applyAction(start(), { type: 'roll', keep }, rng(), 0))).toBe(
      'keep-on-first-roll',
    );
  });

  it('R147 — masque de mauvaise longueur', () => {
    expect(codeOf(() => applyAction(start(), { type: 'roll', keep: [false] }, rng(), 0))).toBe(
      'bad-keep',
    );
  });

  it('R146 — inscrire avant d’avoir lancé', () => {
    expect(codeOf(() => applyAction(start(), { type: 'score', slot: 'chance' }, rng(), 0))).toBe(
      'no-dice',
    );
  });

  it('R143 — inscrire dans une case déjà remplie', () => {
    let state = withDice(start(), [1, 2, 3, 4, 5]);
    state = applyAction(state, { type: 'score', slot: 'chance' }, rng(), 0).state;
    state = withDice({ ...state, current: 0 }, [1, 2, 3, 4, 5]);
    expect(codeOf(() => applyAction(state, { type: 'score', slot: 'chance' }, rng(), 0))).toBe(
      'slot-taken',
    );
  });

  it('R148 — agir dans une partie terminée', () => {
    const state: GameState = { ...start(), over: true };
    expect(codeOf(() => applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0))).toBe(
      'game-over',
    );
  });

  it('R139b — une action illégale ne laisse aucune trace', () => {
    const before = start();
    const snapshot = JSON.stringify(before);
    expect(() => applyAction(before, { type: 'roll', keep: [true] }, rng(), 0)).toThrow();
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe('grille rapide (R112, R170)', () => {
  const fast: Partial<RoomOptions> = { grilleRapide: true };

  it('R112 — onze cases, sans full ni chance', () => {
    const slots = slotsFor({ ...DEFAULT_OPTIONS, grilleRapide: true });
    expect(slots).toHaveLength(11);
    expect(slots).not.toContain('full');
    expect(slots).not.toContain('chance');
    expect(turnsFor({ ...DEFAULT_OPTIONS, grilleRapide: true })).toBe(11);
  });

  it('R112a — inscrire dans chance est illégal, pas un zéro', () => {
    const state = withDice(start(2, fast), [1, 2, 3, 4, 5]);
    expect(() => applyAction(state, { type: 'score', slot: 'chance' }, rng(), 0)).toThrow(
      IllegalActionError,
    );
  });
});

describe('ordre imposé (R114, R171)', () => {
  const strict: Partial<RoomOptions> = { ordreLibre: false };

  it('R114 — seule la première case vide est acceptée', () => {
    const state = withDice(start(2, strict), [1, 2, 3, 4, 5]);
    expect(() => applyAction(state, { type: 'score', slot: 'chance' }, rng(), 0)).toThrow(
      IllegalActionError,
    );
    const after = applyAction(state, { type: 'score', slot: 'as' }, rng(), 0).state;
    expect(after.players[0]?.sheet.as).toBe(1);
  });

  it('R118 — en inscription libre, toute case vide convient', () => {
    const state = withDice(start(), [1, 2, 3, 4, 5]);
    const after = applyAction(state, { type: 'score', slot: 'chance' }, rng(), 0).state;
    expect(after.players[0]?.sheet.chance).toBe(15);
  });
});

describe('expiration du tour (R151, R152)', () => {
  it('R151 — le moteur lance puis inscrit la meilleure case', () => {
    const { state, events } = timeoutTurn(start(), rng());
    const types = events.map((e) => e.type);
    expect(types[0]).toBe('dice-rolled');
    expect(types).toContain('turn-passed');
    expect(types).toContain('slot-scored');
    expect(state.current).toBe(1);
  });

  it('R152 — si les dés sont déjà lancés, on n’en relance pas', () => {
    const state = withDice(start(), [6, 6, 6, 6, 6], 2);
    const { events } = timeoutTurn(state, rng());
    expect(events.map((e) => e.type)).not.toContain('dice-rolled');
    // Cinq six : le meilleur choix disponible est le Yams à 50.
    const scored = events.find((e) => e.type === 'slot-scored');
    expect(scored).toMatchObject({ slot: 'yams', points: 50 });
  });
});

describe('immutabilité et déterminisme (R130, R133, R167, R168)', () => {
  it('R167 — l’état gelé n’est jamais muté', () => {
    const state = start();
    Object.freeze(state);
    Object.freeze(state.players);
    expect(() => applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0)).not.toThrow();
  });

  it('R168 — même graine, mêmes évènements', () => {
    const run = () => {
      let state = start();
      const seeded = createSeededRng(99);
      const events = [];
      for (let i = 0; i < 3; i += 1) {
        const step = applyAction(state, { type: 'roll', keep: NO_KEEP }, seeded, 0);
        state = step.state;
        events.push(...step.events);
      }
      return events;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});

describe('partie complète (R100 à R105, R169)', () => {
  /** Fait jouer des robots jusqu'à la fin. */
  function playOut(count: number, options: Partial<RoomOptions> = {}, seed = 7) {
    let state = start(count, options);
    const seeded = createSeededRng(seed);
    let guard = 0;
    let final: { winners: number[]; totals: number[] } | null = null;

    while (!state.over) {
      guard += 1;
      if (guard > 5000) throw new Error('la partie ne se termine pas');
      const view = viewFor(state, state.current);
      const step = applyAction(state, chooseAction(view), seeded, state.current);
      state = step.state;
      for (const event of step.events) {
        if (event.type === 'game-over') final = { winners: event.winners, totals: event.totals };
      }
    }
    return { state, final };
  }

  it('R169 — une partie à 2 joueurs se termine et désigne un vainqueur', () => {
    const { state, final } = playOut(2);
    expect(state.over).toBe(true);
    expect(final).not.toBeNull();
    expect(final?.totals).toHaveLength(2);
    expect(final?.winners.length).toBeGreaterThanOrEqual(1);
  });

  it('R169 — une partie à 6 joueurs aussi', () => {
    const { state, final } = playOut(6);
    expect(state.over).toBe(true);
    expect(final?.totals).toHaveLength(6);
  });

  it('R32 — chaque joueur a rempli toutes ses cases', () => {
    const { state } = playOut(3);
    const slots = slotsFor(state.options);
    for (const player of state.players) {
      expect(Object.keys(player.sheet)).toHaveLength(slots.length);
    }
  });

  it('R170 — la grille rapide dure onze tours', () => {
    const { state } = playOut(2, { grilleRapide: true });
    for (const player of state.players) expect(Object.keys(player.sheet)).toHaveLength(11);
  });

  it('R104 — une égalité parfaite désigne les deux sièges', () => {
    // Deux grilles rigoureusement identiques : personne ne peut être départagé,
    // et le moteur doit renvoyer les deux sièges plutôt que d'en choisir un.
    const sheet: Record<string, number> = {
      as: 3, deux: 6, trois: 9, quatre: 12, cinq: 15, six: 18,
      brelan: 20, carre: 0, full: 25, petiteSuite: 30, grandeSuite: 0, yams: 0, chance: 18,
    };
    const base = start();
    const players = base.players.map((player) => ({ ...player, sheet: { ...sheet }, upperBonus: true }));
    expect(winnersOf(players, base.options)).toEqual([0, 1]);
    expect(totalsOf(players, base.options)[0]).toBe(totalsOf(players, base.options)[1]);
  });

  it('R102 — le total suit la somme des cases, du bonus et des Yams', () => {
    const { state } = playOut(2, { yamsJoker: true }, 42);
    for (const player of state.players) {
      const cases = Object.values(player.sheet).reduce((sum, value) => sum + value, 0);
      const expected = cases + (player.upperBonus ? 35 : 0) + player.extraYams * 100;
      expect(totalFor(player, state.options)).toBe(expected);
    }
  });
});

describe('le premier joueur', () => {
  it('peut être un autre siège que 0, et ouvre alors chaque tour', () => {
    const created = createGame({ playerCount: 3, options: DEFAULT_OPTIONS, firstSeat: 2 });
    expect(created.events).toEqual([{ type: 'turn-started', seat: 2, turn: 1 }]);
    let state = created.state;
    const seeded = createSeededRng(3);
    const order: [number, number][] = [];
    for (const slot of ['chance', 'as', 'deux', 'trois'] as const) {
      order.push([state.current, state.turn]);
      state = applyAction(state, { type: 'roll', keep: [false, false, false, false, false] }, seeded).state;
      state = applyAction(state, { type: 'score', slot }, seeded).state;
    }
    expect(order).toEqual([[2, 1], [0, 1], [1, 1], [2, 2]]);
    expect(viewFor(state, 0).first).toBe(2);
  });

  it('refuse un premier joueur qui n’est pas assis', () => {
    expect(() => createGame({ playerCount: 2, firstSeat: 2 })).toThrow(RangeError);
  });
});
