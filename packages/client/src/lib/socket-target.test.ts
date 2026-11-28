/**
 * Où le client va chercher le canal temps réel.
 *
 * C'est la seule chose qui change entre le développement et la production —
 * d'où une fonction pure, décidée au build et testable sans monter de socket.
 */

import { describe, expect, it } from 'vitest';

import { CHANNEL_PATH } from '@yamstom/engine';

import { channelUrl } from './socket-target.js';

const local = { origin: 'http://localhost:5176', protocol: 'http:' };
const enLigne = { origin: 'https://yamstom.tombp.fr', protocol: 'https:' };

describe('cible du canal temps réel', () => {
  it('reste sur la même origine quand rien n’est configuré (Vite relaie /ws)', () => {
    expect(channelUrl({}, local)).toBe(`ws://localhost:5176${CHANNEL_PATH}`);
  });

  it('vise le Worker quand on lui en donne l’adresse', () => {
    expect(channelUrl({ VITE_CHANNEL_URL: 'https://salon.example.com' }, enLigne)).toBe(
      `wss://salon.example.com${CHANNEL_PATH}`,
    );
  });

  it('garde le chemin du canal, quelle que soit l’adresse donnée', () => {
    expect(channelUrl({ VITE_CHANNEL_URL: 'wss://salon.example.com/' }, enLigne)).toBe(
      `wss://salon.example.com${CHANNEL_PATH}`,
    );
    expect(channelUrl({ VITE_CHANNEL_URL: 'wss://salon.example.com/ws' }, enLigne)).toBe(
      `wss://salon.example.com${CHANNEL_PATH}`,
    );
  });

  it('impose wss depuis une page sûre, même si l’adresse dit http', () => {
    expect(channelUrl({ VITE_CHANNEL_URL: 'http://salon.example.com' }, enLigne)).toBe(
      `wss://salon.example.com${CHANNEL_PATH}`,
    );
  });

  it('ignore une valeur vide comme si elle était absente', () => {
    expect(channelUrl({ VITE_CHANNEL_URL: '   ' }, local)).toBe(`ws://localhost:5176${CHANNEL_PATH}`);
  });

  it('ignore une valeur qui n’est pas du texte', () => {
    expect(channelUrl({ VITE_CHANNEL_URL: 42 }, local)).toBe(`ws://localhost:5176${CHANNEL_PATH}`);
  });
});
