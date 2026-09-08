import { describe, expect, it } from 'vitest';

import {
  applyAction,
  chooseAction,
  createGame,
  DEFAULT_OPTIONS,
  SLOTS,
  totalsOf,
  viewFor,
} from '@yamstom/engine';

import {
  armedPhrase,
  bonusOutlook,
  cellTone,
  defaultLayout,
  diceDock,
  facePlacement,
  faceSpin,
  faceTallies,
  gaugeRatio,
  keptCount,
  needsArming,
  padKeep,
  rerollCount,
  rollLabel,
  spinJitter,
  toggleFace,
  totalsOfSheet,
  tumbleTurns,
  turnClockPhrase,
  turnClockReason,
} from './table.js';

describe('padKeep', () => {
  it('rend toujours cinq booléens francs', () => {
    expect(padKeep([])).toEqual([false, false, false, false, false]);
    expect(padKeep([true])).toEqual([true, false, false, false, false]);
    expect(padKeep([true, true, true, true, true, true])).toHaveLength(5);
  });
});

describe('faceTallies', () => {
  it('compte chaque face et ce qui en est gardé', () => {
    const dice = [4, 4, 2, 6, 4];
    const keep = [true, false, false, false, true];
    const tallies = faceTallies(dice, keep);

    expect(tallies).toHaveLength(6);
    const quatre = tallies[3];
    expect(quatre).toMatchObject({ face: 4, count: 3, kept: 2, all: false });
    const deux = tallies[1];
    expect(deux).toMatchObject({ face: 2, count: 1, kept: 0, all: false });
    const un = tallies[0];
    expect(un).toMatchObject({ face: 1, count: 0, all: false });
  });

  it('ne déclare « tout gardé » que pour une face présente', () => {
    const tallies = faceTallies([3, 3], [true, true, false, false, false]);
    expect(tallies[2]?.all).toBe(true);
    // Une face absente n'est pas « intégralement gardée » : elle n'existe pas.
    expect(tallies[5]?.all).toBe(false);
  });
});

describe('toggleFace', () => {
  const dice = [4, 4, 2, 6, 4];

  it('garde toute la face quand un seul dé traîne encore dehors', () => {
    const keep = [true, false, false, false, false];
    expect(toggleFace(dice, keep, 4)).toEqual([true, true, false, false, true]);
  });

  it('relâche toute la face quand elle est intégralement gardée', () => {
    const keep = [true, true, false, false, true];
    expect(toggleFace(dice, keep, 4)).toEqual([false, false, false, false, false]);
  });

  it('ne touche jamais aux autres faces', () => {
    const keep = [false, false, true, false, false];
    expect(toggleFace(dice, keep, 6)).toEqual([false, false, true, true, false]);
  });

  it('ne fait rien pour une face absente du tapis', () => {
    const keep = [true, false, false, false, false];
    expect(toggleFace(dice, keep, 5)).toEqual(keep);
  });
});

describe('rerollCount / keptCount', () => {
  it('compte les dés qui partiraient', () => {
    expect(rerollCount([1, 2, 3, 4, 5], [true, true, false, false, false])).toBe(3);
    expect(rerollCount([], [true, true, true, true, true])).toBe(0);
    expect(keptCount([true, false, true, false, true])).toBe(3);
  });
});

describe('rollLabel', () => {
  it('dit ce qui part et ce qu’il reste', () => {
    expect(rollLabel(3, 2)).toBe('Relancer 3 dés · 2 lancers restants');
    expect(rollLabel(1, 1)).toBe('Relancer 1 dé · 1 lancer restant');
  });

  it('explique pourquoi le bouton est éteint', () => {
    expect(rollLabel(0, 2)).toBe('Tous les dés sont gardés');
  });
});

describe('cellTone', () => {
  it('sépare la case remplie de la case barrée', () => {
    expect(cellTone(24, undefined)).toBe('ecrite');
    expect(cellTone(0, undefined)).toBe('barree');
  });

  it('sépare l’aperçu du barrage à venir', () => {
    expect(cellTone(undefined, 12)).toBe('apercu');
    expect(cellTone(undefined, 0)).toBe('barrer');
    expect(cellTone(undefined, undefined)).toBe('attente');
  });

  it('n’arme que le barrage', () => {
    expect(needsArming(cellTone(undefined, 0))).toBe(true);
    expect(needsArming(cellTone(undefined, 12))).toBe(false);
    expect(needsArming(cellTone(0, undefined))).toBe(false);
  });
});

describe('defaultLayout', () => {
  it('garde toutes les colonnes jusqu’à quatre joueurs', () => {
    expect(defaultLayout(4, 380)).toBe('complet');
    expect(defaultLayout(2, 320)).toBe('complet');
  });

  it('passe au résumé à cinq ou six sur écran étroit', () => {
    expect(defaultLayout(5, 380)).toBe('resume');
    expect(defaultLayout(6, 899)).toBe('resume');
  });

  it('rend les colonnes dès que la place existe', () => {
    expect(defaultLayout(6, 1200)).toBe('complet');
  });
});

describe('armedPhrase', () => {
  it('nomme le geste que l’appareil sait vraiment faire', () => {
    // À la souris on clique et l'on a une touche Échap ; au doigt, ni l'un ni
    // l'autre. Une consigne qui décrit une sortie inexistante n'en est pas une.
    expect(armedPhrase('les as', false)).toContain('second clic');
    expect(armedPhrase('les as', false)).toContain('Échap');
    expect(armedPhrase('les as', true)).not.toContain('clic');
    expect(armedPhrase('les as', true)).not.toContain('Échap');
    expect(armedPhrase('les as', true)).toContain('Touchez à nouveau');
  });

  it('dit toujours ce qu’on barre et ce que ça coûte', () => {
    for (const coarse of [false, true]) {
      const phrase = armedPhrase('la grande suite', coarse);
      expect(phrase).toContain('la grande suite');
      expect(phrase).toContain('0 point');
    }
  });
});

describe('diceDock', () => {
  it('amarre la scène en bas sur un téléphone debout', () => {
    // Le bouton de lancer tombe alors dans la zone du pouce, et la grille
    // défile toute seule au-dessus au lieu d'entraîner la page entière.
    expect(diceDock(390, 844)).toBe('amarre');
    expect(diceDock(360, 800)).toBe('amarre');
    expect(diceDock(768, 1024)).toBe('amarre');
  });

  it('met la grille et la scène côte à côte sur un téléphone couché', () => {
    // 390 px de haut ne portent pas un empilement ; 844 de large portent deux
    // colonnes sans serrer.
    expect(diceDock(844, 390)).toBe('colonnes');
    expect(diceDock(800, 360)).toBe('colonnes');
  });

  it('laisse le grand écran à sa disposition de bureau', () => {
    expect(diceDock(1280, 900)).toBe('bureau');
    expect(diceDock(1024, 600)).toBe('bureau');
  });

  it('retombe sur le défilement de page quand l’écran est court et étroit', () => {
    // Ni la hauteur d'un empilement ni la largeur de deux colonnes : mieux vaut
    // une page qui déroule que des commandes hors de l'écran.
    expect(diceDock(640, 360)).toBe('page');
    expect(diceDock(480, 400)).toBe('page');
  });
});

describe('gaugeRatio / bonusOutlook', () => {
  const pace = (total: number, filled: number) => ({
    total,
    pace: 0,
    filled,
    remaining: 6 - filled,
    threshold: 63,
  });

  it('borne la jauge', () => {
    expect(gaugeRatio(pace(0, 0))).toBe(0);
    expect(gaugeRatio(pace(63, 6))).toBe(1);
    expect(gaugeRatio(pace(80, 6))).toBe(1);
  });

  it('dit ce qui manque, jamais où le chercher', () => {
    expect(bonusOutlook(pace(41, 4), false)).toBe('22 points à trouver sur 2 cases');
    expect(bonusOutlook(pace(62, 6), false)).toBe('Bonus manqué de 1 point');
    expect(bonusOutlook(pace(63, 6), true)).toBe('Bonus acquis · +35 points');
    expect(bonusOutlook(pace(70, 5), false)).toBe('Les 63 sont atteints');
  });
});

describe('le cube', () => {
  it('pose la face demandée : la rotation est l’inverse du placement', () => {
    for (const value of [1, 2, 3, 4, 5, 6]) {
      const placed = facePlacement(value);
      const spin = faceSpin(value);
      expect(spin).toEqual({ x: -placed.x, y: -placed.y, z: -placed.z });
    }
  });

  it('place les faces opposées à sept, sur un seul axe chacune', () => {
    const axes = (spin: { x: number; y: number; z: number }) =>
      [spin.x, spin.y, spin.z].filter((angle) => angle !== 0).length;
    for (const value of [1, 2, 3, 4, 5, 6]) {
      expect(axes(facePlacement(value))).toBeLessThanOrEqual(1);
    }
    // 1/6 et 3/4 se répondent sur l'axe Y, 5/2 sur l'axe X.
    expect(facePlacement(1).y + 180).toBe(facePlacement(6).y);
    expect(facePlacement(3).y).toBe(-facePlacement(4).y);
    expect(facePlacement(5).x).toBe(-facePlacement(2).x);
  });

  it('tolère une valeur aberrante plutôt que de casser le rendu', () => {
    expect(facePlacement(0)).toEqual(facePlacement(1));
    expect(facePlacement(99)).toEqual(facePlacement(6));
    expect(facePlacement(Number.NaN)).toEqual(facePlacement(1));
  });

  it('donne un travers discret et un culbutage franc, reproductibles', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      expect(Math.abs(spinJitter(seed))).toBeLessThanOrEqual(9);
      expect(tumbleTurns(seed)).toBeGreaterThanOrEqual(2);
      expect(tumbleTurns(seed)).toBeLessThanOrEqual(3);
    }
    expect(spinJitter(42)).toBe(spinJitter(42));
    expect(tumbleTurns(42)).toBe(tumbleTurns(42));
  });
});

describe('turnClockReason / turnClockPhrase', () => {
  it('dit « robot » quand le siège actif est un robot ou un remplaçant', () => {
    expect(turnClockReason({ isBot: true, standIn: false }, false, 45)).toBe('robot');
    expect(turnClockReason({ isBot: false, standIn: true }, false, 45)).toBe('robot');
  });

  it('dit « gelee » quand la table attend un humain, même si le siège actif est humain', () => {
    expect(turnClockReason({ isBot: false, standIn: false }, true, 45)).toBe('gelee');
  });

  it('un robot actif reste « robot » même si un autre siège est déconnecté', () => {
    expect(turnClockReason({ isBot: true, standIn: false }, true, 45)).toBe('robot');
  });

  it('dit « illimitee » seulement quand la table n’a réglé aucune limite', () => {
    expect(turnClockReason({ isBot: false, standIn: false }, false, 0)).toBe('illimitee');
  });

  it('ne dit jamais « illimitee » quand une limite existe : repli explicite', () => {
    expect(turnClockReason({ isBot: false, standIn: false }, false, 45)).toBe('attente');
  });

  it('une phrase par raison, jamais la même deux fois', () => {
    const raisons = ['robot', 'gelee', 'illimitee', 'attente'] as const;
    expect(new Set(raisons.map(turnClockPhrase)).size).toBe(4);
  });
});

describe('totalsOfSheet', () => {
  it('rejoint le total que le moteur calcule pour la même grille', () => {
    const rng = { nextInt: (max: number) => Math.floor(Math.random() * max) };
    let { state } = createGame({ playerCount: 3, options: DEFAULT_OPTIONS }, rng);
    while (!state.over) {
      const view = viewFor(state, state.current);
      const step = applyAction(state, chooseAction(view), rng, state.current);
      state = step.state;
    }
    const engineTotals = totalsOf(state.players, DEFAULT_OPTIONS);
    state.players.forEach((player, seat) => {
      const totals = totalsOfSheet(player.sheet, SLOTS, DEFAULT_OPTIONS, player.extraYams);
      expect(totals.total).toBe(engineTotals[seat]);
    });
  });
});
