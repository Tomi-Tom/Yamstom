/**
 * La durée d'une partie, mesurée sans écran.
 *
 * Deux temps s'additionnent : celui que l'écran impose — les poses réglées
 * par le moteur (`pacing.ts`, `displayHold`) — et celui que chaque joueur prend pour
 * décider, qui ne se règle pas et n'est pas mesuré ici. La simulation joue
 * une partie complète avec l'adversaire honnête du moteur (`chooseAction`,
 * celui des robots) au siège courant : aucune valeur n'est inventée, R132
 * s'applique comme en production.
 */
import {
  applyAction,
  chooseAction,
  createGame,
  DEFAULT_OPTIONS,
  displayHold,
  viewFor,
  type Rng,
} from '@yamstom/engine';


export interface RhythmReport {
  turns: number;
  rolls: number;
  floorMs: number;
}

/** Aléa reproductible : la même graine rejoue la même partie. */
function seededRng(seed: number): Rng {
  let state = seed || 1;
  return {
    nextInt: (maxExclusive: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % maxExclusive;
    },
  };
}

export function simulateFloor(playerCount: number, seed: number): RhythmReport {
  const rng = seededRng(seed);
  let { state } = createGame({ playerCount, options: DEFAULT_OPTIONS }, rng);
  let floorMs = 0;
  let rolls = 0;
  // Le premier tour est déjà en cours à la sortie de `createGame` : il compte
  // pour un, avant même la première itération de la boucle.
  let turns = 1;
  let lastTurn = state.turn;

  while (!state.over) {
    const view = viewFor(state, state.current);
    const action = chooseAction(view);
    const step = applyAction(state, action, rng, state.current);
    state = step.state;
    if (action.type === 'roll') rolls += 1;
    // L'horloge du serveur : celle qui fait attendre les robots (garde comprise).
    floorMs += displayHold(step.events);
    if (state.turn !== lastTurn) {
      turns += 1;
      lastTurn = state.turn;
    }
  }
  return { turns, rolls, floorMs };
}
