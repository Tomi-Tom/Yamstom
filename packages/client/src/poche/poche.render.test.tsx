/* @vitest-environment jsdom */
/** Les écrans du téléphone : ce qui doit s'y trouver, et ce que le doigt déclenche. */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyAction, createGame, DEFAULT_OPTIONS, viewFor, type GameState } from '@yamstom/engine';

import { useStore } from '../lib/store.js';
import { vueLocale } from '../local/table.js';
import { Table } from '../screens/Table.js';
import { Accueil } from './Accueil.js';
import { Autour } from './Autour.js';

const rng = { nextInt: () => 4 };
const PLACES = [
  { nom: 'Léa', robot: false },
  { nom: 'Tom', robot: false },
];

/** Une partie sur un seul téléphone, posée telle que la file d'affichage la laisse. */
function poser(game: GameState): ReturnType<typeof vueLocale>['room'] {
  const vue = vueLocale({ places: PLACES, game });
  useStore.setState({
    local: true,
    playerId: 'ici-0',
    room: vue.room,
    game: viewFor(game, game.current),
    shownSheets: game.players.map((p) => ({ ...p.sheet })),
    shownDice: [...game.dice],
    shownKept: game.dice.map(() => false),
    shownRolls: game.rolls,
    beat: null,
    syncing: false,
    clockOffset: 0,
  });
  return vue.room;
}

const neuve = () => createGame({ playerCount: 2, options: DEFAULT_OPTIONS, firstSeat: 1 }).state;

beforeEach(() => {
  localStorage.clear();
  useStore.getState().reset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe('la partie au téléphone', () => {
  it('nomme qui joue, montre sa fiche entière et propose de lancer', () => {
    render(<Table room={poser(neuve())} />);
    expect(screen.getByText('À toi, Tom !')).toBeInTheDocument();
    expect(screen.getByLabelText('La fiche de Tom').querySelectorAll('[data-case]')).toHaveLength(13);
    expect(screen.getByRole('button', { name: /Lancer les dés/ })).toBeEnabled();
  });

  it('après le lancer, chaque case libre s’inscrit d’un bouton qui dit ses points', () => {
    const { state } = applyAction(neuve(), { type: 'roll', keep: [false, false, false, false, false] }, rng, 1);
    render(<Table room={poser(state)} />);
    expect(screen.getByRole('button', { name: /^Inscrire 25 dans les cinq/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Barrer les as/i })).toBeInTheDocument();
  });

  it('on lit la fiche d’un autre sans pouvoir y écrire', () => {
    const { state } = applyAction(neuve(), { type: 'roll', keep: [false, false, false, false, false] }, rng, 1);
    render(<Table room={poser(state)} />);
    fireEvent.click(screen.getByRole('button', { name: /^Fiche de Léa/ }));
    expect(screen.getByLabelText('La fiche de Léa').querySelectorAll('button')).toHaveLength(0);
  });
});

describe('l’accueil au téléphone', () => {
  it('offre les deux façons de jouer, et réclame le nom sans rien griser', () => {
    render(<Accueil initialCode="" />);
    expect(screen.getByRole('button', { name: /Un seul téléphone/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /Chacun le sien/ }));
    expect(screen.getByLabelText(/Écrivez votre nom/)).toHaveFocus();
  });

  it('arrivé par une invitation, on rejoint cette table d’abord', () => {
    render(<Accueil initialCode="ABCD" />);
    expect(screen.getByRole('button', { name: /Rejoindre la table ABCD/ })).toBeInTheDocument();
  });

  it('le code se compose sans clavier', () => {
    render(<Accueil initialCode="" />);
    fireEvent.click(screen.getByRole('button', { name: 'J’ai un code' }));
    for (const lettre of ['K', 'L']) fireEvent.click(screen.getByRole('button', { name: lettre }));
    expect(screen.getByLabelText('Code : K L')).toBeInTheDocument();
  });
});

describe('autour d’un seul téléphone', () => {
  it('de deux à six places, robots compris', () => {
    render(<Autour />);
    expect(screen.queryByRole('button', { name: /^Retirer/ })).toBeNull();
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Un robot en plus' }));
    expect(screen.queryByRole('button', { name: 'Un robot en plus' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Retirer/ })).toHaveLength(6);
  });
});
