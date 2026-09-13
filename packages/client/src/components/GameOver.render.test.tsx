/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  applyAction,
  chooseAction,
  createGame,
  DEFAULT_OPTIONS,
  viewFor,
  type RoomView,
} from '@yamstom/engine';

import { GameOver } from './GameOver.js';

const rng = { nextInt: (max: number) => Math.floor(Math.random() * max) };

function playToEnd(playerCount: number) {
  let { state } = createGame({ playerCount, options: DEFAULT_OPTIONS }, rng);
  while (!state.over) {
    const view = viewFor(state, state.current);
    const step = applyAction(state, chooseAction(view), rng, state.current);
    state = step.state;
  }
  return state;
}

function roomFixture(names: string[]): RoomView {
  return {
    code: 'TEST',
    status: 'finished',
    options: DEFAULT_OPTIONS,
    hostId: 'p0',
    minPlayers: 2,
    maxPlayers: 6,
    players: names.map((name, seat) => ({
      id: `p${String(seat)}`,
      name,
      seat,
      connected: true,
      isHost: seat === 0,
      isBot: false,
      standIn: false,
      disconnectedUntil: null,
    })),
    reconnectGraceMs: 60_000,
    deadlines: names.map(() => null),
    deadlineDurationMs: null,
  };
}

describe('<GameOver />', () => {
  it('affiche le classement final et « Revanche » pour l’hôte', () => {
    const state = playToEnd(2);
    const game = viewFor(state, 0);
    const room = roomFixture(['Alice', 'Bob']);
    const shownSheets = state.players.map((player) => player.sheet);

    render(<GameOver game={game} room={room} shownSheets={shownSheets} isHost />);

    expect(screen.getByRole('region', { name: 'Fin de partie' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revanche' })).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    // Le lien de retour commun : il rouvre le rack du hub sur la cartouche du
    // jeu, pas sur la première venue. C'est ce `#TBP-006` qui fait la collection.
    expect(screen.getByRole('link', { name: /arcade/i })).toHaveAttribute(
      'href',
      'https://arcade.tombp.fr/#TBP-006',
    );
    // Le verdict est écrit au serif du carnet : c'est un registre relié qu'on
    // referme, pas une notification.
    expect(screen.getByRole('heading', { level: 2 })).toHaveClass('font-serif-carnet');
  });

  it('affiche une raison de revenir : le meilleur total et une anecdote', () => {
    const state = playToEnd(2);
    const game = viewFor(state, 0);
    const room = roomFixture(['Alice', 'Bob']);
    const shownSheets = state.players.map((player) => player.sheet);

    render(<GameOver game={game} room={room} shownSheets={shownSheets} isHost />);

    // Un chiffre et un classement disent qui a gagné ; ils ne donnent aucune
    // raison de relancer. L'anecdote en donne une, tirée de ce que le moteur
    // sait déjà de la partie qu'on vient de jouer.
    expect(screen.getByTestId('anecdote-partie')).toBeInTheDocument();
  });

  it('le total du vainqueur porte deux traits soulignés', () => {
    const state = playToEnd(2);
    const game = viewFor(state, 0);
    const room = roomFixture(['Alice', 'Bob']);
    const shownSheets = state.players.map((player) => player.sheet);

    render(<GameOver game={game} room={room} shownSheets={shownSheets} isHost />);

    // Un souligné par vainqueur — la partie peut se partager — et deux traits
    // par souligné : c'est ainsi qu'on ferme un total sur une feuille.
    const soulignes = document.querySelectorAll('.total-souligne');
    expect(soulignes).toHaveLength(game.winners.length);
    for (const souligne of soulignes) {
      expect(souligne.querySelectorAll('path')).toHaveLength(2);
    }
  });

  it('propose de quitter mais pas de relancer à un invité', () => {
    const state = playToEnd(2);
    const game = viewFor(state, 0);
    const room = roomFixture(['Alice', 'Bob']);
    const shownSheets = state.players.map((player) => player.sheet);

    render(<GameOver game={game} room={room} shownSheets={shownSheets} isHost={false} />);

    expect(screen.queryByRole('button', { name: 'Revanche' })).not.toBeInTheDocument();
    expect(screen.getByText('L’hôte peut relancer une partie.')).toBeInTheDocument();
  });
});
