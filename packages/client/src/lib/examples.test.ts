/**
 * Les exemples des infobulles.
 *
 * Un exemple faux est pire qu'une absence d'exemple : le joueur le regarde une
 * fois, en tire une règle, et joue toute la partie dessus. Ces tests vérifient
 * donc la seule chose qui compte — que chaque exemple **est** bien la
 * combinaison qu'il prétend illustrer, et que son score suit les options.
 */

import { describe, expect, it } from 'vitest';

import { DEFAULT_OPTIONS, SLOTS, type Slot } from '@yamstom/engine';

import { counterExampleFor, exampleFor } from './examples.js';

const FRANCAIS = { ...DEFAULT_OPTIONS, brelanCarreFrancais: true };

describe('exampleFor', () => {
  it('donne cinq dés valides pour chaque case', () => {
    for (const slot of SLOTS) {
      const { dice, key } = exampleFor(slot, DEFAULT_OPTIONS);
      expect(dice).toHaveLength(5);
      expect(dice.every((die) => die >= 1 && die <= 6)).toBe(true);
      // Les positions mises en avant existent et ne se répètent pas.
      expect(new Set(key).size).toBe(key.length);
      expect(key.every((at) => at >= 0 && at < 5)).toBe(true);
    }
  });

  it('ne montre jamais un exemple qui rapporte zéro', () => {
    // Un exemple à zéro n'illustre pas la combinaison, il illustre son échec.
    for (const slot of SLOTS) {
      expect(exampleFor(slot, DEFAULT_OPTIONS).points).toBeGreaterThan(0);
    }
  });

  it('les cases hautes ne comptent que leur face', () => {
    // Trois as valent 3, trois six valent 18 : c'est la règle, et l'exemple
    // doit la porter exactement.
    expect(exampleFor('as' as Slot, DEFAULT_OPTIONS).points).toBe(3);
    expect(exampleFor('six' as Slot, DEFAULT_OPTIONS).points).toBe(18);
    expect(exampleFor('quatre' as Slot, DEFAULT_OPTIONS).points).toBe(12);
  });

  it('les figures fixes valent ce que la règle annonce', () => {
    expect(exampleFor('full' as Slot, DEFAULT_OPTIONS).points).toBe(25);
    expect(exampleFor('petiteSuite' as Slot, DEFAULT_OPTIONS).points).toBe(30);
    expect(exampleFor('grandeSuite' as Slot, DEFAULT_OPTIONS).points).toBe(40);
    expect(exampleFor('yams' as Slot, DEFAULT_OPTIONS).points).toBe(50);
  });

  it('le comptage français change le score du brelan et du carré', () => {
    // Le brelan de l'exemple est trois cinq, plus un 2 et un 6.
    expect(exampleFor('brelan' as Slot, DEFAULT_OPTIONS).points).toBe(23);
    expect(exampleFor('brelan' as Slot, FRANCAIS).points).toBe(15);
    // Le carré est quatre trois, plus un 6.
    expect(exampleFor('carre' as Slot, DEFAULT_OPTIONS).points).toBe(18);
    expect(exampleFor('carre' as Slot, FRANCAIS).points).toBe(12);
  });

  it('le Yams du premier coup ne fausse pas l’exemple', () => {
    // L'option vaut 100 au premier lancer seulement : l'infobulle doit montrer
    // le cas ordinaire, sinon elle promet 100 deux fois sur trois à tort.
    const sec = { ...DEFAULT_OPTIONS, yamsSec: true };
    expect(exampleFor('yams' as Slot, sec).points).toBe(50);
  });

  it('rend le même exemple à chaque appel', () => {
    // Une combinaison qui change de dés à chaque survol se relit entièrement.
    const first = exampleFor('brelan' as Slot, DEFAULT_OPTIONS);
    const second = exampleFor('brelan' as Slot, DEFAULT_OPTIONS);
    expect(first.dice).toEqual(second.dice);
  });
});

describe('counterExampleFor', () => {
  it('vaut zéro là où il existe', () => {
    for (const slot of ['brelan', 'carre', 'full', 'petiteSuite', 'grandeSuite', 'yams']) {
      const miss = counterExampleFor(slot as Slot, DEFAULT_OPTIONS);
      expect(miss).not.toBeNull();
      expect(miss?.points).toBe(0);
    }
  });

  it('n’existe pas là où il n’apprendrait rien', () => {
    // La chance prend n'importe quelle main, les cases hautes aussi : leur
    // montrer un « raté » n'aurait aucun sens.
    expect(counterExampleFor('chance' as Slot, DEFAULT_OPTIONS)).toBeNull();
    expect(counterExampleFor('as' as Slot, DEFAULT_OPTIONS)).toBeNull();
  });
});
