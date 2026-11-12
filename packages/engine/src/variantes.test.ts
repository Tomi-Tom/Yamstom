/**
 * Les variantes de règles, et les trous que l'audit a signalés dans la
 * première salve de tests : la vue, les aperçus, l'évènement de bonus, les
 * codes d'erreur oubliés et une immutabilité qui ne prouvait pas grand-chose.
 */

import { describe, expect, it } from 'vitest';

import { applyAction, createGame, sanitizeOptions } from './game.js';
import { createSeededRng } from './rng.js';
import { DEFAULT_OPTIONS, previewFor, winnersOf } from './rules.js';
import { scoreFor } from './score.js';
import { viewFor } from './views.js';
import {
  IllegalActionError,
  MAX_ROLLS,
  SLOTS,
  type GameState,
  type PlayerState,
  type RoomOptions,
} from './types.js';

const NO_KEEP = [false, false, false, false, false];
const rng = () => createSeededRng(4242);

function start(count = 2, options: Partial<RoomOptions> = {}): GameState {
  return createGame({ playerCount: count, options: { ...DEFAULT_OPTIONS, ...options } }).state;
}

function withDice(state: GameState, dice: number[], rolls = 1): GameState {
  return { ...state, dice, rolls };
}

function player(sheet: PlayerState['sheet'], extra: Partial<PlayerState> = {}): PlayerState {
  return { sheet, yamsCount: 0, mulligans: 0, extraYams: 0, upperBonus: false, ...extra };
}

describe('comptage français du brelan et du carré', () => {
  const fr: RoomOptions = { ...DEFAULT_OPTIONS, brelanCarreFrancais: true };

  it('le brelan ne paie que ses trois dés', () => {
    // [4,4,4,2,1] : 12 au barème français, 15 au barème international.
    expect(scoreFor([4, 4, 4, 2, 1], 'brelan', fr)).toBe(12);
    expect(scoreFor([4, 4, 4, 2, 1], 'brelan', DEFAULT_OPTIONS)).toBe(15);
  });

  it('le carré ne paie que ses quatre dés', () => {
    expect(scoreFor([3, 3, 3, 3, 6], 'carre', fr)).toBe(12);
    expect(scoreFor([3, 3, 3, 3, 6], 'carre', DEFAULT_OPTIONS)).toBe(18);
  });

  it('la condition ne change pas, seul le barème change', () => {
    expect(scoreFor([2, 2, 3, 3, 4], 'brelan', fr)).toBe(0);
    expect(scoreFor([5, 5, 5, 1, 2], 'carre', fr)).toBe(0);
  });

  it('sur un Yams, on retient la face du brelan', () => {
    expect(scoreFor([5, 5, 5, 5, 5], 'brelan', fr)).toBe(15);
    expect(scoreFor([5, 5, 5, 5, 5], 'carre', fr)).toBe(20);
  });

  it('avec deux faces éligibles, la plus haute l’emporte', () => {
    // Un full de 2 et de 5 : le brelan est celui de 2, mais si l'on cherchait
    // « au moins trois » sur les 5 on n'en trouverait pas.
    expect(scoreFor([2, 2, 2, 5, 5], 'brelan', fr)).toBe(6);
  });
});

describe('Yams sec', () => {
  const sec: RoomOptions = { ...DEFAULT_OPTIONS, yamsSec: true };

  it('cent points au premier lancer', () => {
    expect(scoreFor([4, 4, 4, 4, 4], 'yams', sec, { rollIndex: 1 })).toBe(100);
  });

  it('cinquante points aux lancers suivants', () => {
    expect(scoreFor([4, 4, 4, 4, 4], 'yams', sec, { rollIndex: 2 })).toBe(50);
    expect(scoreFor([4, 4, 4, 4, 4], 'yams', sec, { rollIndex: 3 })).toBe(50);
  });

  it('sans le rang de lancer, on applique le barème de base', () => {
    expect(scoreFor([4, 4, 4, 4, 4], 'yams', sec)).toBe(50);
  });

  it('sans l’option, un Yams du premier coup vaut cinquante', () => {
    expect(scoreFor([4, 4, 4, 4, 4], 'yams', DEFAULT_OPTIONS, { rollIndex: 1 })).toBe(100 - 50);
  });

  it('l’aperçu annonce bien cent dès le premier lancer', () => {
    const preview = previewFor({}, [6, 6, 6, 6, 6], sec, 1);
    expect(preview.yams).toBe(100);
  });
});

describe('quatrième lancer (mulligan)', () => {
  const mull: Partial<RoomOptions> = { mulligan: true };

  function afterThreeRolls(options: Partial<RoomOptions>): GameState {
    let state = start(2, options);
    for (let i = 0; i < MAX_ROLLS; i += 1) {
      state = applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    }
    return state;
  }

  it('un quatrième lancer est possible une fois, puis plus jamais', () => {
    const state = afterThreeRolls(mull);
    expect(state.players[0]?.mulligans).toBe(1);

    const fourth = applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    expect(fourth.rolls).toBe(4);
    expect(fourth.players[0]?.mulligans).toBe(0);

    expect(() => applyAction(fourth, { type: 'roll', keep: NO_KEEP }, rng(), 0)).toThrow(
      IllegalActionError,
    );
  });

  it('sans l’option, le quatrième lancer est refusé', () => {
    const state = afterThreeRolls({});
    expect(state.players[0]?.mulligans).toBe(0);
    expect(() => applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 0)).toThrow(
      IllegalActionError,
    );
  });

  it('le jeton n’est pas consommé par les trois lancers ordinaires', () => {
    const state = afterThreeRolls(mull);
    expect(state.players[0]?.mulligans).toBe(1);
  });
});

describe('départage des égalités', () => {
  const tie: RoomOptions = { ...DEFAULT_OPTIONS, departageEgalites: true };
  const share: RoomOptions = DEFAULT_OPTIONS;

  // Deux totaux identiques à 38, mais des parties hautes différentes :
  // 18 + 20 pour le siège 0, 24 + 14 pour le siège 1.
  const players: PlayerState[] = [
    player({ as: 3, deux: 6, trois: 9, chance: 20 }),
    player({ as: 4, deux: 8, trois: 12, chance: 14 }),
  ];

  it('par défaut la victoire est partagée', () => {
    expect(winnersOf(players, share)).toEqual([0, 1]);
  });

  it('avec l’option, la partie haute départage', () => {
    expect(winnersOf(players, tie)).toEqual([1]);
  });

  it('à partie haute égale, le nombre de Yams départage', () => {
    const sameUpper: PlayerState[] = [
      player({ as: 5, chance: 20 }, { yamsCount: 0 }),
      player({ as: 5, chance: 20 }, { yamsCount: 2 }),
    ];
    expect(winnersOf(sameUpper, tie)).toEqual([1]);
  });

  it('à tout égal, le plus petit siège l’emporte', () => {
    const identical: PlayerState[] = [player({ as: 5 }), player({ as: 5 })];
    expect(winnersOf(identical, tie)).toEqual([0]);
  });
});

describe('la vue (R136, R137)', () => {
  it('R137 — aucun aperçu tant que rien n’a été lancé', () => {
    const view = viewFor(start(), 0);
    expect(view.preview).toEqual({});
    expect(view.dice).toEqual([]);
    expect(view.rollsLeft).toBe(MAX_ROLLS);
  });

  it('l’aperçu apparaît dès le premier lancer et suit la main', () => {
    const state = withDice(start(), [1, 2, 3, 4, 5]);
    const view = viewFor(state, 0);
    expect(view.preview.chance).toBe(15);
    expect(view.preview.grandeSuite).toBe(40);
    expect(view.preview.yams).toBe(0);
  });

  it('l’aperçu décrit la grille de celui qui joue, pas celle qui regarde', () => {
    // Ce qu'on regarde quand le voisin vient de lancer, c'est ce que *lui* peut
    // en faire. Un aperçu calculé sur ma propre feuille affichait des chiffres
    // qui ne correspondaient à aucun coup jouable : les dés étaient à l'autre
    // bout de la table, et les cases proposées étaient les miennes.
    const state = withDice(start(), [6, 6, 6, 6, 6]);
    const spectator = viewFor(state, 1);
    expect(spectator.myTurn).toBe(false);
    expect(spectator.previewSeat).toBe(0);
    expect(spectator.preview.yams).toBe(50);
    // En revanche il n'a le droit d'inscrire nulle part.
    expect(spectator.writable).toEqual([]);
  });

  it('l’aperçu ne tient pas compte des cases déjà remplies de celui qui joue', () => {
    // Le siège 0 a déjà posé son Yams : la case ne doit plus apparaître dans
    // l'aperçu, quelle que soit la personne qui regarde.
    const state = withDice(start(), [6, 6, 6, 6, 6]);
    const played: GameState = {
      ...state,
      players: state.players.map((entry, index) =>
        index === 0 ? { ...entry, sheet: { ...entry.sheet, yams: 50 } } : entry,
      ),
    };
    const spectator = viewFor(played, 1);
    expect(spectator.previewSeat).toBe(0);
    expect(spectator.preview.yams).toBeUndefined();
    // Et le spectateur, lui, a toujours sa propre case Yams libre.
    expect(spectator.players[1]?.sheet.yams).toBeUndefined();
  });

  it('les deux vues d’une même partie décrivent le même aperçu', () => {
    // L'aperçu est une information publique : le joueur actif et celui qui
    // regarde doivent voir exactement les mêmes chiffres, au même endroit.
    const state = withDice(start(), [3, 3, 3, 5, 5]);
    const active = viewFor(state, 0);
    const spectator = viewFor(state, 1);
    expect(active.preview).toEqual(spectator.preview);
    expect(active.previewSeat).toBe(spectator.previewSeat);
  });

  it('la vue est entièrement détachée de l’état', () => {
    const state = withDice(start(), [1, 2, 3, 4, 5]);
    const view = viewFor(state, 0);
    view.dice[0] = 6;
    view.options.grilleRapide = true;
    expect(state.dice[0]).toBe(1);
    expect(state.options.grilleRapide).toBe(false);
    // `slots` est typé `readonly`, mais la vue doit aussi en rendre une copie :
    // le type protège le code d'ici, pas celui qui reçoit la vue sur le réseau.
    expect(view.slots).not.toBe(SLOTS);
    expect(view.slots).toHaveLength(13);
  });
});

describe('évènements et codes d’erreur oubliés', () => {
  it('bonus-earned est bien émis au franchissement', () => {
    // Cinq six puis cinq cinq puis cinq quatre : 30 + 25 + 20 = 75 ≥ 63.
    let state = start();
    const runs: [number, 'six' | 'cinq' | 'quatre'][] = [
      [6, 'six'],
      [5, 'cinq'],
      [4, 'quatre'],
    ];
    let seen = false;
    for (const [face, slot] of runs) {
      const step = applyAction(
        withDice({ ...state, current: 0 }, [face, face, face, face, face]),
        { type: 'score', slot },
        rng(),
        0,
      );
      state = { ...step.state, current: 0 };
      if (step.events.some((event) => event.type === 'bonus-earned')) seen = true;
    }
    expect(seen).toBe(true);
  });

  it('le bonus n’est annoncé qu’une seule fois', () => {
    let state = start();
    let count = 0;
    const runs: ['six' | 'cinq' | 'quatre' | 'trois', number][] = [
      ['six', 6],
      ['cinq', 5],
      ['quatre', 4],
      ['trois', 3],
    ];
    for (const [slot, face] of runs) {
      const step = applyAction(
        withDice({ ...state, current: 0 }, [face, face, face, face, face]),
        { type: 'score', slot },
        rng(),
        0,
      );
      state = { ...step.state, current: 0 };
      count += step.events.filter((event) => event.type === 'bonus-earned').length;
    }
    expect(count).toBe(1);
  });

  it('no-rolls-left, unknown-slot et out-of-order sont bien distingués', () => {
    const codeOf = (run: () => unknown): string => {
      try {
        run();
      } catch (error) {
        if (error instanceof IllegalActionError) return error.code;
      }
      return 'aucune';
    };

    let three = start();
    for (let i = 0; i < MAX_ROLLS; i += 1) {
      three = applyAction(three, { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    }
    expect(codeOf(() => applyAction(three, { type: 'roll', keep: NO_KEEP }, rng(), 0))).toBe(
      'no-rolls-left',
    );

    const fast = withDice(start(2, { grilleRapide: true }), [1, 2, 3, 4, 5]);
    expect(codeOf(() => applyAction(fast, { type: 'score', slot: 'chance' }, rng(), 0))).toBe(
      'unknown-slot',
    );

    const strict = withDice(start(2, { ordreLibre: false }), [1, 2, 3, 4, 5]);
    expect(codeOf(() => applyAction(strict, { type: 'score', slot: 'chance' }, rng(), 0))).toBe(
      'out-of-order',
    );

    const bad = start();
    expect(
      codeOf(() =>
        applyAction(bad, { type: 'roll', keep: [1, 0, 0, 0, 0] as unknown as boolean[] }, rng(), 0),
      ),
    ).toBe('bad-keep');
  });

  it('l’évènement de lancer ne partage aucune référence avec l’état', () => {
    const step = applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 0);
    const event = step.events[0];
    if (event?.type !== 'dice-rolled') throw new Error('évènement attendu');
    event.dice[0] = 99;
    expect(step.state.dice[0]).not.toBe(99);
  });
});

describe('immutabilité en profondeur (R130, R167)', () => {
  /** Gel récursif : le gel superficiel ne prouve à peu près rien. */
  function deepFreeze<T>(value: T): T {
    if (typeof value !== 'object' || value === null) return value;
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    return value;
  }

  it('un état gelé en profondeur survit à un lancer et à une inscription', () => {
    const rolled = applyAction(start(), { type: 'roll', keep: NO_KEEP }, rng(), 0).state;
    const frozen = deepFreeze({ ...rolled, dice: [...rolled.dice] });
    expect(() => applyAction(frozen, { type: 'score', slot: 'chance' }, rng(), 0)).not.toThrow();
    expect(() =>
      applyAction(frozen, { type: 'roll', keep: [true, false, true, false, false] }, rng(), 0),
    ).not.toThrow();
  });

  it('les options sanitisées ne partagent rien avec l’entrée', () => {
    const raw = { grilleRapide: true };
    const clean = sanitizeOptions(raw);
    clean.grilleRapide = false;
    expect(raw.grilleRapide).toBe(true);
  });
});

describe('Yams du premier coup combiné au Yams supplémentaire (audit P1 n°1)', () => {
  const both: Partial<RoomOptions> = { yamsSec: true, yamsJoker: true, ordreLibre: true };

  /** Un générateur qui rend toujours la même face : cinq dés identiques. */
  const always = (face: number) => ({ nextInt: () => face - 1 });

  it('un Yams sec inscrit vaut 100, et le Yams suivant ouvre bonus et joker', () => {
    let state = start(2, both);
    // Siège 0 : Yams de 3 au premier lancer, inscrit en case Yams → 100.
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, always(3), 0).state;
    const first = applyAction(state, { type: 'score', slot: 'yams' }, rng(), 0);
    expect(first.events).toContainEqual(
      expect.objectContaining({ type: 'slot-scored', slot: 'yams', points: 100 }),
    );
    state = first.state;
    // Siège 1 joue un coup quelconque.
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 1).state;
    state = applyAction(state, { type: 'score', slot: 'chance' }, rng(), 1).state;

    // Siège 0 : un nouveau Yams, de 5 cette fois.
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, always(5), 0).state;
    const preview = previewFor(state.players[0]?.sheet ?? {}, state.dice, state.options, state.rolls);
    expect(preview.full).toBe(25);
    expect(preview.petiteSuite).toBe(30);
    expect(preview.grandeSuite).toBe(40);

    const second = applyAction(state, { type: 'score', slot: 'full' }, rng(), 0);
    expect(second.events).toContainEqual(
      expect.objectContaining({ type: 'slot-scored', slot: 'full', points: 25 }),
    );
    expect(second.events).toContainEqual({ type: 'yams-bonus', seat: 0, points: 100 });
    expect(second.state.players[0]?.extraYams).toBe(1);
  });

  it('une case Yams barrée à zéro n’ouvre toujours aucun droit', () => {
    let state = start(2, both);
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, createSeededRng(1), 0).state;
    // Main quelconque (pas un Yams avec cette graine) barrée en Yams.
    expect(state.dice.every((die) => die === state.dice[0])).toBe(false);
    state = applyAction(state, { type: 'score', slot: 'yams' }, rng(), 0).state;
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 1).state;
    state = applyAction(state, { type: 'score', slot: 'chance' }, rng(), 1).state;
    state = applyAction(state, { type: 'roll', keep: NO_KEEP }, always(2), 0).state;
    const step = applyAction(state, { type: 'score', slot: 'full' }, rng(), 0);
    expect(step.events.some((event) => event.type === 'yams-bonus')).toBe(false);
    expect(step.events).toContainEqual(
      expect.objectContaining({ type: 'slot-scored', slot: 'full', points: 0 }),
    );
  });

  it('chaque combinaison des deux options donne le bon compte', () => {
    for (const yamsSec of [false, true]) {
      for (const yamsJoker of [false, true]) {
        let state = start(2, { yamsSec, yamsJoker });
        state = applyAction(state, { type: 'roll', keep: NO_KEEP }, always(4), 0).state;
        state = applyAction(state, { type: 'score', slot: 'yams' }, rng(), 0).state;
        expect(state.players[0]?.sheet.yams).toBe(yamsSec ? 100 : 50);
        state = applyAction(state, { type: 'roll', keep: NO_KEEP }, rng(), 1).state;
        state = applyAction(state, { type: 'score', slot: 'chance' }, rng(), 1).state;
        state = applyAction(state, { type: 'roll', keep: NO_KEEP }, always(6), 0).state;
        const step = applyAction(state, { type: 'score', slot: 'grandeSuite' }, rng(), 0);
        const bonus = step.events.filter((event) => event.type === 'yams-bonus');
        expect(bonus).toHaveLength(yamsJoker ? 1 : 0);
        expect(step.state.players[0]?.sheet.grandeSuite).toBe(yamsJoker ? 40 : 0);
      }
    }
  });
});
