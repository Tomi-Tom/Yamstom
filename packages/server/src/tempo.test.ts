/**
 * Le temps qui passe à la table : chrono, pauses, absents, rythme des robots.
 *
 * Horloge simulée : on avance le temps à la main, et `Date.now()` suit. Le
 * premier joueur étant tiré au sort, les scénarios s'adaptent à qui a la main
 * plutôt que de supposer le siège 0.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  displayHold,
  slotsFor,
  THINKING,
  type GameEvent,
  type SyncPayload,
} from '@yamstom/engine';

import {
  IDLE_RELAY_MS,
  RoomManager,
  type Emitter,
  type Room,
} from './rooms.js';

const NO_KEEP = [false, false, false, false, false];

interface Sent {
  at: number;
  socketId: string;
  payload: SyncPayload;
}

let sent: Sent[];
let notices: string[];
let manager: RoomManager;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-12T20:00:00Z'));
  sent = [];
  notices = [];
  const emitter: Emitter = {
    toRoom(_code, event, payload) {
      if (event === 'notice') notices.push((payload as { message: string }).message);
    },
    toSocket(socketId, event, payload) {
      if (event === 'sync') sent.push({ at: Date.now(), socketId, payload: payload as SyncPayload });
    },
  };
  manager = new RoomManager(emitter);
});

afterEach(() => {
  vi.useRealTimers();
});

async function room(code: string): Promise<Room> {
  const found = await manager.peek(code);
  if (!found) throw new Error('table introuvable');
  return found;
}

function activeOf(table: Room) {
  const active = table.players.find((player) => player.seat === table.game?.current);
  if (!active) throw new Error('personne n’a la main');
  return active;
}

/** Inscrit dans la première case libre du joueur qui a la main (humain connecté). */
async function playHumanTurn(table: Room): Promise<void> {
  const active = activeOf(table);
  if (!active.socketId || !table.game) throw new Error('pas un humain présent');
  const sheet = table.game.players[active.seat]?.sheet ?? {};
  const slot = slotsFor(table.options).find((candidate) => sheet[candidate] === undefined);
  await manager.roll(active.socketId, NO_KEEP);
  await manager.score(active.socketId, slot);
}

/** Fait avancer la partie (humains présents qui jouent vite, robots à leur rythme). */
async function advanceUntil(code: string, done: (table: Room) => boolean): Promise<Room> {
  for (let guard = 0; guard < 2000; guard += 1) {
    const table = await room(code);
    if (done(table)) return table;
    const active = table.game ? activeOf(table) : null;
    if (active && !active.isBot && !active.standIn && active.socketId && table.status === 'playing') {
      await playHumanTurn(table);
    } else {
      await vi.advanceTimersByTimeAsync(250);
    }
  }
  throw new Error('la condition n’arrive jamais');
}

async function twoHumans(tempsParTour = 30) {
  const alice = await manager.create('s-alice', '1.1.1.1', 'Alice', {});
  const bob = await manager.join('s-bob', '2.2.2.2', alice.code, 'Bob', undefined);
  await manager.setOptions('s-alice', { tempsParTour });
  await manager.start('s-alice');
  const table = await room(alice.code);
  const active = activeOf(table);
  const socket = active.name === 'Alice' ? 's-alice' : 's-bob';
  const token = active.name === 'Alice' ? alice.token : bob.token;
  return { code: alice.code, active, socket, token };
}

describe('le chrono : une échéance par tour (audit P1 n°3)', () => {
  it('un lancer ne remet pas le chrono à plein', async () => {
    const { code, socket } = await twoHumans(30);
    const deadline = activeOf(await room(code)).turnDeadline;
    expect(deadline).not.toBeNull();

    await vi.advanceTimersByTimeAsync(10_000);
    await manager.roll(socket, NO_KEEP);
    expect(activeOf(await room(code)).turnDeadline).toBe(deadline);
  });

  it('se recharger la page ne rend pas un chrono neuf : le temps restant est conservé', async () => {
    const { code, socket, token, active } = await twoHumans(30);
    const deadline = activeOf(await room(code)).turnDeadline ?? 0;

    await vi.advanceTimersByTimeAsync(10_000);
    const left = deadline - Date.now();
    await manager.disconnect(socket);
    // La table est figée : plus d'échéance annoncée pendant l'absence.
    expect(activeOf(await room(code)).turnDeadline).toBeNull();

    await vi.advanceTimersByTimeAsync(5_000);
    await manager.join(`${socket}-2`, '9.9.9.9', code, active.name, token);
    const back = activeOf(await room(code)).turnDeadline ?? 0;
    // Il lui restait ~20 s ; on les lui rend, pas 30.
    expect(back - Date.now()).toBe(left);
    expect(back - Date.now()).toBeLessThan(21_000);
  });

  it('la reconnexion d’un autre joueur ne touche pas au chrono de celui qui joue', async () => {
    const { code, socket } = await twoHumans(30);
    const deadline = activeOf(await room(code)).turnDeadline;
    const other = socket === 's-alice' ? 's-bob' : 's-alice';
    const otherPlayer = (await room(code)).players.find((p) => p.socketId === other);
    await vi.advanceTimersByTimeAsync(3_000);
    await manager.disconnect(other);
    await manager.join(`${other}-2`, '9.9.9.9', code, otherPlayer?.name, otherPlayer?.token);
    expect(activeOf(await room(code)).turnDeadline).toBe(deadline);
  });

  it('le tour suivant repart avec un chrono plein', async () => {
    const { code } = await twoHumans(30);
    await vi.advanceTimersByTimeAsync(12_000);
    await playHumanTurn(await room(code));
    const next = activeOf(await room(code)).turnDeadline ?? 0;
    expect(next - Date.now()).toBeGreaterThanOrEqual(30_000);
  });
});

describe('les absents (audit P2 n°8 et n°9)', () => {
  it('un absent hors de son tour ne fige pas la table', async () => {
    const alice = await manager.create('s-alice', '1.1.1.1', 'Alice', {});
    await manager.join('s-bob', '2.2.2.2', alice.code, 'Bob', undefined);
    await manager.addBot('s-alice');
    await manager.setOptions('s-alice', { tempsParTour: 30 });
    await manager.start('s-alice');

    // On attend que ce soit au robot de jouer, puis Bob s'en va.
    const before = await advanceUntil(alice.code, (table) => activeOf(table).isBot);
    await manager.disconnect('s-bob');
    const turn = before.game?.turn;
    const seat = before.game?.current;
    await vi.advanceTimersByTimeAsync(12_000);
    const after = await room(alice.code);
    // Le robot a joué son tour malgré l'absence de Bob.
    expect(after.game?.current !== seat || after.game?.turn !== turn).toBe(true);
  });

  it('deux tours expirés d’affilée : un robot prend la place, le joueur la reprend en jouant', async () => {
    const { code, active, socket } = await twoHumans(30);
    const other = socket === 's-alice' ? 's-bob' : 's-alice';

    // Premier tour expiré.
    await vi.advanceTimersByTimeAsync(31_000);
    expect(notices.some((message) => message.includes('n’a pas joué à temps'))).toBe(true);
    // L'autre joue, puis second tour expiré.
    await playHumanTurn(await room(code));
    await vi.advanceTimersByTimeAsync(32_000);
    let table = await room(code);
    expect(table.players.find((p) => p.id === active.id)?.standIn).toBe(true);

    // L'autre joue ; le robot joue alors le tour de l'inactif, en quelques secondes.
    await playHumanTurn(await room(code));
    table = await room(code);
    expect(activeOf(table).id).toBe(active.id);
    const turn = table.game?.turn;
    // Un tour de robot : trois jets d'une seconde, ses réflexions, et la fête
    // d'un Yams s'il en tombe un (2,2 s) — 12 s couvrent le pire cas.
    await vi.advanceTimersByTimeAsync(12_000);
    table = await room(code);
    expect(activeOf(table).socketId).toBe(other);
    expect(table.game?.turn).toBe(turn);

    // Il revient : « je suis là ».
    await manager.resume(socket);
    table = await room(code);
    expect(table.players.find((p) => p.id === active.id)?.standIn).toBe(false);
    expect(notices.some((message) => message.includes('reprend la main'))).toBe(true);
  });

  it('sans limite de temps, un très long silence fait aussi appel au robot', async () => {
    const { code, active } = await twoHumans(0);
    expect(activeOf(await room(code)).turnDeadline).toBeNull();
    await vi.advanceTimersByTimeAsync(IDLE_RELAY_MS - 1_000);
    expect((await room(code)).players.find((p) => p.id === active.id)?.standIn).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await room(code)).players.find((p) => p.id === active.id)?.standIn).toBe(true);
  });
});

describe('le premier joueur', () => {
  it('alterne à chaque revanche', async () => {
    const alice = await manager.create('s-alice', '1.1.1.1', 'Alice', { tempsParTour: 0 });
    await manager.addBot('s-alice');
    await manager.setOptions('s-alice', { tempsParTour: 0, grilleRapide: true });
    await manager.start('s-alice');
    const first = (await room(alice.code)).game?.first;
    await advanceUntil(alice.code, (table) => table.status === 'finished');
    await manager.rematch('s-alice');
    await manager.start('s-alice');
    const second = (await room(alice.code)).game?.first;
    expect(second).toBe(((first ?? 0) + 1) % 2);
  });
});

describe('le rythme des robots (pacing)', () => {
  it('un robot n’agit jamais avant que l’action précédente ait été montrée', async () => {
    const alice = await manager.create('s-alice', '1.1.1.1', 'Alice', {});
    await manager.addBot('s-alice');
    await manager.setOptions('s-alice', { tempsParTour: 0, grilleRapide: true });
    await manager.start('s-alice');
    await advanceUntil(alice.code, (table) => table.status === 'finished');

    const mine = sent.filter((entry) => entry.socketId === 's-alice' && entry.payload.events.length > 0);
    const botSeat = mine[0]?.payload.room.players.find((player) => player.isBot)?.seat;
    const fastest = Math.min(...Object.values(THINKING).map(([floor]) => floor));
    let checked = 0;
    for (let i = 1; i < mine.length; i += 1) {
      const previous = mine[i - 1];
      const current = mine[i];
      if (!previous || !current) continue;
      const first = current.payload.events[0] as GameEvent;
      const byBot = 'seat' in first && first.seat === botSeat && first.type !== 'turn-started';
      if (!byBot) continue;
      checked += 1;
      expect(current.at - previous.at).toBeGreaterThanOrEqual(
        displayHold(previous.payload.events) + fastest,
      );
    }
    expect(checked).toBeGreaterThan(20);
  }, 20_000);
});
