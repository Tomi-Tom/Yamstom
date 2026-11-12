/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createGame,
  DEFAULT_OPTIONS,
  viewFor,
  type GameState,
  type RoomView,
} from '@yamstom/engine';

import { useStore } from '../lib/store.js';
import { Table } from './Table.js';

const rng = { nextInt: (max: number) => Math.floor(max / 2) };

function roomFixture(count: number): RoomView {
  return {
    code: 'TEST',
    status: 'playing',
    options: DEFAULT_OPTIONS,
    hostId: 'p0',
    minPlayers: 2,
    maxPlayers: 6,
    players: Array.from({ length: count }, (_, seat) => ({
      id: `p${String(seat)}`,
      name: `J${String(seat)}`,
      seat,
      connected: true,
      isHost: seat === 0,
      isBot: false,
      standIn: false,
      disconnectedUntil: null,
    })),
    reconnectGraceMs: 60_000,
    deadlines: Array.from({ length: count }, () => null),
    deadlineDurationMs: null,
  };
}

/** Une partie fraîche, vue par le joueur du siège 0, posée dans le magasin. */
function seed(count: number): { room: RoomView; state: GameState } {
  const { state } = createGame({ playerCount: count, options: DEFAULT_OPTIONS }, rng);
  useStore.setState({
    playerId: 'p0',
    game: viewFor(state, 0),
    shownSheets: state.players.map((player) => ({ ...player.sheet })),
    shownDice: [...state.dice],
    shownKept: state.dice.map(() => false),
    beat: null,
    syncing: false,
    clockOffset: 0,
  });
  return { room: roomFixture(count), state };
}

describe('<Table /> — le bureau', () => {
  beforeEach(() => {
    useStore.getState().reset();
    // jsdom n'implémente pas `scrollIntoView` : la barre des sièges s'en sert
    // pour ramener le siège actif dans le champ. Ce n'est pas ce qu'on mesure.
    Element.prototype.scrollIntoView = vi.fn();
  });

  // jsdom rend dans une fenêtre de 1024×768 : c'est exactement le format
  // « bureau » du calcul d'amarrage, celui que l'audit a capturé (capture 42).
  it('en bureau, la scène des dés remplit sa colonne au lieu d’y laisser du tapis vide', () => {
    const { room } = seed(2);
    render(<Table room={room} />);

    const colonne = screen.getByTestId('colonne-des');
    expect(colonne.className).toMatch(/desk-dice-col/);
    expect(document.querySelector('.dice-scene--roomy')).toBeInTheDocument();
  });

  it('donne à chaque joueur une colonne de largeur fixe, qui ne saute pas au passage de main', () => {
    const { room } = seed(3);
    render(<Table room={room} />);

    const table = document.querySelector('table');
    expect(table).toHaveClass('table-fixed');
    // La colonne des noms, puis une colonne par joueur, sans largeur propre.
    expect(table?.querySelectorAll('colgroup col')).toHaveLength(4);
  });

  it('le siège actif porte un halo qui glisse, aucun voile plein écran', () => {
    const { room } = seed(2);
    render(<Table room={room} />);

    // Le voile décolorait tout l'écran pendant 1 400 ms au moment précis où le
    // joueur veut lancer. La suspension glisse à sa place, sur le siège actif.
    expect(screen.queryByText('À vous de jouer')).not.toBeInTheDocument();
    expect(document.querySelector('.seat-halo')).toBeInTheDocument();
  });

  it('un Yams inscrit allume sa ligne, sans voiler la table', () => {
    const { room } = seed(2);
    useStore.setState({
      beat: {
        id: 1,
        event: { type: 'slot-scored', seat: 0, slot: 'yams', points: 50, dice: [5, 5, 5, 5, 5] },
      },
    });
    render(<Table room={room} />);

    // La ligne Yams s'allume ; aucun voile plein écran ne cache la grille.
    expect(document.querySelector('.row-celebre')).toBeInTheDocument();
    expect(document.querySelector('.fixed.inset-0')).not.toBeInTheDocument();
  });
});
