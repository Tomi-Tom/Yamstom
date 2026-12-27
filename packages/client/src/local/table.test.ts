/** La table sur un seul téléphone : mêmes messages que le salon, sans serveur. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { chooseAction, DEFAULT_OPTIONS, type Rng, type SyncPayload } from '@yamstom/engine';

import { nommer, relire, robotLibre, TableLocale, type PartieLocale, type PlaceLocale } from './table.js';

const LEA: PlaceLocale = { nom: 'Léa', robot: false };
const TOM: PlaceLocale = { nom: 'Tom', robot: false };
const CARAMEL: PlaceLocale = { nom: 'Caramel', robot: true };

/** Un tirage reproductible, pour que la même partie se rejoue à l'identique. */
function hasard(graine: number): Rng {
  let x = graine;
  return {
    nextInt: (max) => {
      x = (x * 48_271) % 2_147_483_647;
      return x % max;
    },
  };
}

function table(graine = 7) {
  const recus: SyncPayload[] = [];
  const gardees: (PartieLocale | null)[] = [];
  const t = new TableLocale({ sync: (p) => recus.push(p), garder: (p) => gardees.push(p) }, hasard(graine));
  return { t, recus, gardees, dernier: () => recus[recus.length - 1] as SyncPayload };
}

/** Joue comme une personne : à partir de sa vue, et de rien d'autre. */
function jouer(t: TableLocale, payload: SyncPayload): void {
  if (payload.game === null) throw new Error('aucune partie');
  t.jouer(chooseAction(payload.game));
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('un seul téléphone', () => {
  it('donne toujours la vue de celui qui a la main', () => {
    const { t, dernier } = table();
    t.commencer([LEA, TOM], DEFAULT_OPTIONS);
    const vus = new Set<number>();
    for (let i = 0; i < 300 && dernier().room.status === 'playing'; i += 1) {
      const { game } = dernier();
      expect(game?.seat).toBe(game?.current);
      expect(game?.myTurn).toBe(true);
      vus.add(game?.current ?? -1);
      jouer(t, dernier());
    }
    expect([...vus].sort()).toEqual([0, 1]);
    expect(dernier().room.status).toBe('finished');
  });

  it('fait jouer le robot tout seul, après l’affichage, sans prêter ses coups', () => {
    const { t, recus, dernier } = table(3);
    t.commencer([LEA, CARAMEL], DEFAULT_OPTIONS, 0);
    while (dernier().game?.current === 0) jouer(t, dernier());
    expect(dernier().game?.seat).toBe(0);
    expect(dernier().game?.myTurn).toBe(false);
    const avant = recus.length;
    vi.advanceTimersByTime(100);
    expect(recus).toHaveLength(avant);
    vi.advanceTimersByTime(20_000);
    expect(recus.length).toBeGreaterThan(avant);
  });

  it('se joue jusqu’au bout, oublie la partie gardée, et la revanche passe la main', () => {
    const { t, gardees, dernier } = table(11);
    t.commencer([LEA, TOM, CARAMEL], DEFAULT_OPTIONS, 0);
    for (let i = 0; i < 3000 && dernier().room.status === 'playing'; i += 1) {
      if (dernier().game?.myTurn === true) jouer(t, dernier());
      else vi.advanceTimersByTime(20_000);
    }
    expect(dernier().room.status).toBe('finished');
    expect(dernier().game?.players.every((p) => Object.keys(p.sheet).length === 13)).toBe(true);
    expect(gardees[gardees.length - 1]).toBeNull();
    t.rejouer();
    expect(dernier().room.status).toBe('playing');
    expect(dernier().game?.current).toBe(1);
    expect(dernier().room.players.map((p) => p.name)).toEqual(['Léa', 'Tom', 'Caramel']);
  });

  it('reprend à l’identique après un rechargement, dés compris', () => {
    const { t, gardees, dernier } = table(5);
    t.commencer([LEA, TOM], DEFAULT_OPTIONS);
    for (let i = 0; i < 9; i += 1) jouer(t, dernier());
    const relue = relire(JSON.parse(JSON.stringify(gardees[gardees.length - 1])));
    expect(relue).not.toBeNull();
    const autre = table();
    autre.t.reprendre(relue as PartieLocale);
    expect(autre.dernier().game).toEqual(dernier().game);
    expect(autre.dernier().events).toEqual([]);
  });

  it('ne met jamais de minuterie', () => {
    const { t, dernier } = table();
    t.commencer([LEA, TOM], { ...DEFAULT_OPTIONS, tempsParTour: 45 });
    expect(dernier().room.options.tempsParTour).toBe(0);
    expect(dernier().room.deadlines).toEqual([null, null]);
  });

  it('un robot cesse de jouer quand on ferme la table', () => {
    const { t, recus, dernier } = table(3);
    t.commencer([LEA, CARAMEL], DEFAULT_OPTIONS, 0);
    while (dernier().game?.current === 0) jouer(t, dernier());
    const avant = recus.length;
    t.fermer();
    vi.advanceTimersByTime(60_000);
    expect(recus).toHaveLength(avant);
  });

  it('refuse une table de robots et une partie gardée illisible', () => {
    const { t } = table();
    expect(() => t.commencer([CARAMEL, { ...CARAMEL, nom: 'Nougat' }], DEFAULT_OPTIONS)).toThrow();
    for (const brut of [null, 3, {}, { places: [LEA], game: {} }]) expect(relire(brut)).toBeNull();
  });

  it('donne à chacun un nom, jamais deux fois le même', () => {
    const noms = nommer([LEA, { ...LEA }, { nom: '  ', robot: false }]).map((p) => p.nom);
    expect(noms).toEqual(['Léa', 'Léa 2', 'Joueur 3']);
    expect(robotLibre([CARAMEL])).not.toBe('Caramel');
  });
});
