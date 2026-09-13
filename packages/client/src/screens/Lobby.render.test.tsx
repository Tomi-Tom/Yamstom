/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_OPTIONS, type RoomView } from '@yamstom/engine';

import { useStore } from '../lib/store.js';
import { Lobby } from './Lobby.js';

function roomFixture(count: number): RoomView {
  return {
    code: 'TEST',
    status: 'lobby',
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

describe('<Lobby /> — repli mobile', () => {
  // Le salon lit l'identité du joueur dans le magasin, pas dans ses propriétés :
  // sans elle, tout le monde est invité et le bouton de lancement n'existe pas.
  beforeEach(() => {
    useStore.setState({ playerId: 'p0' });
  });

  it('garde le bouton de lancement toujours joignable, collé en bas', () => {
    render(<Lobby room={roomFixture(6)} />);

    const bouton = screen.getByRole('button', { name: /lancer la partie/i });
    expect(bouton.closest('.lobby-launch-dock')).not.toBeNull();
  });

  it('compte les places libres au lieu de répéter la même ligne', () => {
    render(<Lobby room={roomFixture(2)} />);

    // Quatre sièges vides tenaient quatre cartes identiques, soit près d'un
    // écran de téléphone pour une seule information : « il reste quatre places ».
    expect(screen.getByText(/4 places libres/i)).toBeInTheDocument();
    expect(screen.queryAllByText('Place libre')).toHaveLength(0);
  });

  it('replie les huit variantes derrière le résumé de ce qui change', () => {
    render(<Lobby room={roomFixture(6)} />);

    const repli = screen.getByTestId('repli-variantes');
    expect(repli.tagName).toBe('DETAILS');
    expect(repli).not.toHaveAttribute('open');
    expect(screen.getByText(/réglages par défaut/i)).toBeInTheDocument();
  });
});
