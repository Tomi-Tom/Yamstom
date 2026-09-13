/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { createGame, DEFAULT_OPTIONS, viewFor, type GameView } from '@yamstom/engine';

import { useStore } from '../lib/store.js';
import { DiceScene } from './DiceScene.js';

const rng = { nextInt: (max: number) => Math.floor(max / 2) };

/** Une partie fraîche, avant tout lancer : c'est l'instant du gobelet. */
function vueFraiche(): GameView {
  const { state } = createGame({ playerCount: 2, options: DEFAULT_OPTIONS }, rng);
  return viewFor(state, 0);
}

describe('<DiceScene /> — le gobelet', () => {
  beforeEach(() => {
    useStore.getState().reset();
  });

  it('affiche le gobelet pendant l’envoi du premier lancer', () => {
    const game = vueFraiche();
    // `firstRollStuck` reste faux : l'envoi est en vol, pas en panne.
    render(
      <DiceScene game={game} activeName="Alice" mulliganLeft={false} armedNotice={null} />,
    );

    expect(game.myTurn).toBe(true);
    expect(game.rolls).toBe(0);
    expect(screen.getByTestId('gobelet')).toBeInTheDocument();
  });
});
