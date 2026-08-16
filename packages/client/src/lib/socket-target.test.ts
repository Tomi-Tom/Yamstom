/**
 * Où le client va chercher le canal temps réel.
 *
 * Trois hébergements, trois réponses, et c'est la seule chose qui change quand
 * on déplace le serveur — d'où une fonction pure, décidée au build et testable
 * sans monter de socket.
 */

import { describe, expect, it } from 'vitest';

import { CHANNEL_PATH, SOCKET_PATH_STANDALONE } from '@yamstom/engine';

import { socketTarget } from './socket-target.js';

describe('cible du canal temps réel', () => {
  it('reste sur la même origine quand rien n’est configuré', () => {
    expect(socketTarget({})).toEqual({ url: undefined, path: SOCKET_PATH_STANDALONE });
  });

  it('suit le chemin imposé par un hébergement en fonctions', () => {
    expect(socketTarget({ VITE_SOCKET_PATH: '/api/socket' })).toEqual({
      url: undefined,
      path: '/api/socket',
    });
  });

  it('vise un serveur séparé quand on lui en donne l’adresse', () => {
    expect(socketTarget({ VITE_SOCKET_URL: 'wss://jeu.example.com' })).toEqual({
      url: 'wss://jeu.example.com',
      // Une adresse séparée veut dire canal natif : son chemin, pas celui de
      // Socket.IO, sinon on frapperait à une porte qui n'existe pas.
      path: CHANNEL_PATH,
    });
  });

  it('ignore le chemin de Socket.IO dès qu’une adresse est donnée', () => {
    // `VITE_SOCKET_PATH` dit où vit Socket.IO **sur la même origine** — c'est
    // le `buildCommand` de Vercel qui le pose. Il n'a rien à dire sur un autre
    // hôte : le laisser écraser le chemin du canal envoyait le client frapper
    // une porte que le Worker ne sert pas, et la connexion ne s'ouvrait jamais.
    expect(
      socketTarget({ VITE_SOCKET_URL: 'wss://jeu.example.com', VITE_SOCKET_PATH: '/api/socket' }),
    ).toEqual({ url: 'wss://jeu.example.com', path: CHANNEL_PATH });
  });

  it('retire la barre finale, qui ferait doubler le chemin', () => {
    expect(socketTarget({ VITE_SOCKET_URL: 'wss://jeu.example.com/' }).url).toBe(
      'wss://jeu.example.com',
    );
  });

  it('ignore une valeur vide comme si elle était absente', () => {
    expect(socketTarget({ VITE_SOCKET_URL: '', VITE_SOCKET_PATH: '   ' })).toEqual({
      url: undefined,
      path: SOCKET_PATH_STANDALONE,
    });
  });

  it('ignore une valeur qui n’est pas du texte', () => {
    expect(socketTarget({ VITE_SOCKET_URL: 42, VITE_SOCKET_PATH: null })).toEqual({
      url: undefined,
      path: SOCKET_PATH_STANDALONE,
    });
  });
});
