/**
 * Deux actions au même instant sur la même table.
 *
 * Le passage à un magasin externe introduit une attente entre la lecture et
 * l'écriture. Deux joueurs qui agissent dans la même milliseconde peuvent donc
 * lire la même version, la faire évoluer chacun de son côté, et l'écrire l'un
 * après l'autre — le second effaçant le premier, ou se voyant refusé.
 *
 * Rien de tel ne pouvait arriver du temps où tout était synchrone. Ces tests
 * garantissent que le remaniement n'a pas troqué une perte de table contre une
 * perte de coup.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import type { SyncPayload } from '@yamstom/engine';

import {
  createMemoryRoomStore,
  RoomManager,
  type Emitter,
  type RoomStateStore,
} from './rooms.js';

function recorder(): Emitter & { syncFor: (socketId: string) => SyncPayload | null } {
  const syncs = new Map<string, SyncPayload>();
  return {
    toRoom() {
      /* sans objet ici */
    },
    toSocket(socketId, event, payload) {
      if (event === 'sync') syncs.set(socketId, payload as SyncPayload);
    },
    syncFor: (socketId) => syncs.get(socketId) ?? null,
  };
}

let store: RoomStateStore;
let emitter: ReturnType<typeof recorder>;
let manager: RoomManager;

beforeEach(() => {
  store = createMemoryRoomStore();
  emitter = recorder();
  manager = new RoomManager(emitter, store);
});

describe('deux actions simultanées sur une même table', () => {
  it('assoit les deux joueurs qui arrivent en même temps', async () => {
    const table = await manager.create('s-alice', '1.1.1.1', 'Alice', {});

    await Promise.all([
      manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined),
      manager.join('s-carole', '3.3.3.3', table.code, 'Carole', undefined),
    ]);

    const room = await manager.peek(table.code);
    expect(room?.players.map((player) => player.name).sort()).toEqual([
      'Alice',
      'Bob',
      'Carole',
    ]);
  });

  it('donne des sièges distincts aux arrivants simultanés', async () => {
    const table = await manager.create('s-alice', '1.1.1.1', 'Alice', {});

    await Promise.all([
      manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined),
      manager.join('s-carole', '3.3.3.3', table.code, 'Carole', undefined),
      manager.join('s-david', '4.4.4.4', table.code, 'David', undefined),
    ]);

    const room = await manager.peek(table.code);
    const seats = (room?.players ?? []).map((player) => player.seat).sort();
    expect(new Set(seats).size).toBe(seats.length);
  });

  it('ajoute bien les deux robots demandés coup sur coup', async () => {
    const table = await manager.create('s-alice', '1.1.1.1', 'Alice', {});

    await Promise.all([manager.addBot('s-alice'), manager.addBot('s-alice')]);

    const room = await manager.peek(table.code);
    expect(room?.players.filter((player) => player.isBot)).toHaveLength(2);
  });
});
