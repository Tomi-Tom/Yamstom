import { describe, expect, it } from 'vitest';

import {
  createGame,
  createSeededRng,
  DEFAULT_OPTIONS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECONNECT_GRACE_MS,
  viewFor,
  type GameEvent,
  type RoomView,
  type SyncPayload,
} from '@yamstom/engine';

import { HOLD, REDUCED_TEMPO } from '../anim/tokens.js';
import { createSyncQueue, expand, type Beat, type Scheduler } from './queue.js';

const room: RoomView = {
  code: 'ABCD',
  status: 'playing',
  options: DEFAULT_OPTIONS,
  hostId: 'host',
  minPlayers: MIN_PLAYERS,
  maxPlayers: MAX_PLAYERS,
  players: [],
  reconnectGraceMs: RECONNECT_GRACE_MS,
  deadlines: [],
  deadlineDurationMs: null,
};

/** Charge utile réelle : la vue de partie vient du moteur, pas d'un objet bricolé. */
function payload(events: GameEvent[]): SyncPayload {
  const { state } = createGame({ playerCount: 3, options: DEFAULT_OPTIONS }, createSeededRng(7));
  return { room, game: viewFor(state, 0), events, serverNow: 1_000 };
}

const ROLLED: GameEvent = {
  type: 'dice-rolled',
  seat: 1,
  dice: [4, 4, 2, 6, 4],
  kept: [true, true, false, false, true],
  rollIndex: 2,
};

const SCORED: GameEvent = {
  type: 'slot-scored',
  seat: 1,
  slot: 'quatre',
  points: 12,
  dice: [4, 4, 2, 6, 4],
};

describe('expand', () => {
  it('termine toujours par un battement de clôture, même sans évènement', () => {
    const beats = expand(payload([]));
    expect(beats).toHaveLength(1);
    expect(beats[0]?.event).toBeNull();
    expect(beats[0]?.hold).toBe(0);
  });

  it('pose les dés et dit à qui ils sont', () => {
    const beats = expand(payload([ROLLED]));
    expect(beats[0]?.reveal).toEqual({
      dice: [4, 4, 2, 6, 4],
      kept: [true, true, false, false, true],
      rolling: 1,
      scored: null,
    });
    expect(beats[0]?.hold).toBe(HOLD['dice-rolled']);
  });

  // Les tableaux du battement sont des copies : la file part vers le magasin,
  // et une mutation innocente ne doit pas remonter dans l'évènement du moteur.
  it('copie les dés plutôt que de partager la référence de l’évènement', () => {
    const event = { ...ROLLED, dice: [1, 2, 3, 4, 5], kept: [false, false, false, false, false] };
    const beats = expand(payload([event as GameEvent]));
    expect(beats[0]?.reveal.dice).not.toBe(event.dice);
    expect(beats[0]?.reveal.kept).not.toBe(event.kept);
  });

  it('inscrit la case sans toucher aux dés posés', () => {
    const beats = expand(payload([SCORED]));
    expect(beats[0]?.reveal).toEqual({
      dice: null,
      kept: null,
      rolling: null,
      scored: { seat: 1, slot: 'quatre', points: 12 },
    });
  });

  /**
   * L'ordre de R139 est l'ordre d'affichage : la case, puis les bonus qu'elle
   * déclenche, puis le passage de main. La file ne réordonne rien.
   */
  it('respecte l’ordre des évènements du moteur', () => {
    const beats = expand(
      payload([
        SCORED,
        { type: 'yams-bonus', seat: 1, points: 100 },
        { type: 'bonus-earned', seat: 1, points: 35 },
        { type: 'turn-started', seat: 2, turn: 4 },
      ]),
    );
    expect(beats.map((beat) => beat.event?.type ?? 'fin')).toEqual([
      'slot-scored',
      'yams-bonus',
      'bonus-earned',
      'turn-started',
      'fin',
    ]);
  });

  /**
   * Le passage de main ne se met pas en scène : à six joueurs il se produit 78
   * fois par partie, et lui donner une seconde coûterait une minute et demie
   * pour une information que la couleur du siège actif donne déjà.
   */
  it('laisse filer le passage de main', () => {
    const beats = expand(payload([{ type: 'turn-started', seat: 2, turn: 4 }]));
    expect(beats[0]?.hold).toBe(HOLD['turn-started']);
    expect(beats[0]?.hold).toBeLessThan(HOLD['slot-scored']);
    expect(beats[0]?.reveal.scored).toBeNull();
  });

  it('tient l’écran sur un Yams supplémentaire et sur la fin de partie', () => {
    expect(HOLD['yams-bonus']).toBeGreaterThan(HOLD['slot-scored']);
    expect(HOLD['game-over']).toBeGreaterThan(HOLD['yams-bonus']);
  });

  /**
   * Moins de mouvement : on pose au lieu d'animer. Aucune étape n'est retirée —
   * l'ordre des évènements est une information — et aucun battement ne tombe à
   * zéro, ce qui ferait passer deux annonces dans le même souffle.
   */
  it('comprime le tempo sans supprimer d’étape', () => {
    const events: GameEvent[] = [
      ROLLED,
      SCORED,
      { type: 'bonus-earned', seat: 1, points: 35 },
      { type: 'turn-started', seat: 2, turn: 4 },
    ];
    const plein = expand(payload(events));
    const reduit = expand(payload(events), REDUCED_TEMPO);

    expect(reduit).toHaveLength(plein.length);
    expect(reduit.map((beat) => beat.event?.type ?? 'fin')).toEqual(
      plein.map((beat) => beat.event?.type ?? 'fin'),
    );
    for (const [index, beat] of reduit.entries()) {
      const reference = plein[index]?.hold ?? 0;
      expect(beat.hold).toBeGreaterThanOrEqual(reference === 0 ? 0 : 1);
      expect(beat.hold).toBeLessThanOrEqual(reference);
    }
  });
});

/** Planificateur manuel : on avance le temps à la main, sans horloge réelle. */
function manualScheduler() {
  const queued: (() => void)[] = [];
  const holds: number[] = [];
  const schedule: Scheduler = (run, ms) => {
    queued.push(run);
    holds.push(ms);
    return () => {
      const index = queued.indexOf(run);
      if (index >= 0) {
        queued.splice(index, 1);
        holds.splice(index, 1);
      }
    };
  };
  const tick = (): void => {
    const run = queued.shift();
    holds.shift();
    run?.();
  };
  return { schedule, tick, pending: () => queued.length, holds };
}

function recordingSink() {
  const applied: SyncPayload[] = [];
  const played: Beat[] = [];
  const syncing: boolean[] = [];
  return {
    applied,
    played,
    syncing,
    sink: {
      applyState: (p: SyncPayload) => void applied.push(p),
      playBeat: (b: Beat) => void played.push(b),
      setSyncing: (value: boolean) => void syncing.push(value),
    },
  };
}

describe('createSyncQueue', () => {
  it('pose l’état avant de jouer le moindre battement', () => {
    const { schedule } = manualScheduler();
    const { applied, played, sink } = recordingSink();
    const queue = createSyncQueue(sink, { scheduler: schedule });

    queue.push(payload([ROLLED]));
    expect(applied).toHaveLength(1);
    expect(played[0]?.event?.type).toBe('dice-rolled');
  });

  it('joue les battements l’un après l’autre, au rythme donné', () => {
    const clock = manualScheduler();
    const { played, syncing, sink } = recordingSink();
    const queue = createSyncQueue(sink, { scheduler: clock.schedule });

    queue.push(payload([ROLLED, SCORED]));
    expect(played.map((beat) => beat.event?.type)).toEqual(['dice-rolled']);
    expect(clock.holds[0]).toBe(HOLD['dice-rolled']);

    clock.tick();
    expect(played.map((beat) => beat.event?.type)).toEqual(['dice-rolled', 'slot-scored']);

    clock.tick();
    expect(played[2]?.event).toBeNull();
    // Le dernier battement ne masque plus rien : la main est rendue tout de
    // suite, sans facturer au joueur actif la lecture de sa propre action.
    expect(syncing.at(-1)).toBe(false);
  });

  it('enchaîne les charges utiles arrivées pendant une mise en scène', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createSyncQueue(sink, { scheduler: clock.schedule });

    queue.push(payload([ROLLED]));
    queue.push(payload([SCORED]));
    expect(queue.pending()).toBe(1);

    while (clock.pending() > 0) clock.tick();
    expect(played.map((beat) => beat.event?.type ?? 'fin')).toEqual([
      'dice-rolled',
      'fin',
      'slot-scored',
      'fin',
    ]);
    expect(queue.pending()).toBe(0);
  });

  it('jette ce qui restait à jouer quand la liaison tombe', () => {
    const clock = manualScheduler();
    const { played, syncing, sink } = recordingSink();
    const queue = createSyncQueue(sink, { scheduler: clock.schedule });

    queue.push(payload([ROLLED, SCORED]));
    queue.clear();
    expect(queue.pending()).toBe(0);
    expect(syncing.at(-1)).toBe(false);

    clock.tick();
    expect(played.map((beat) => beat.event?.type)).toEqual(['dice-rolled']);
  });
});
