/**
 * Une table doit survivre à l'instance qui l'a vue naître.
 *
 * C'est tout le sujet : en hébergement de fonctions, le processus qui tient la
 * table peut disparaître à tout moment — expiration, redéploiement, mise à
 * l'échelle — et la reconnexion d'un joueur peut atterrir ailleurs. Si la table
 * ne vit que dans le tas de ce processus, six personnes perdent leur partie.
 *
 * Deux `RoomManager` partageant un même magasin, c'est exactement deux
 * instances partageant un même Redis. Le magasin en mémoire suffit à le prouver :
 * ce qu'on teste ici est le partage, pas le pilote Redis.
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
      /* les avis ne nous intéressent pas ici */
    },
    toSocket(socketId, event, payload) {
      if (event === 'sync') syncs.set(socketId, payload as SyncPayload);
    },
    syncFor: (socketId) => syncs.get(socketId) ?? null,
  };
}

let store: RoomStateStore;
let emitter: ReturnType<typeof recorder>;

/** Le processus est remplacé : nouveau gestionnaire, même magasin. */
function newInstance(): RoomManager {
  return new RoomManager(emitter, store);
}

beforeEach(() => {
  store = createMemoryRoomStore();
  emitter = recorder();
});

describe('une table partagée entre deux instances', () => {
  it('se retrouve par son code depuis une instance qui ne l’a pas créée', async () => {
    const first = newInstance();
    const table = await first.create('s-alice', '1.1.1.1', 'Alice', {});

    const second = newInstance();
    await expect(
      second.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined),
    ).resolves.toMatchObject({ code: table.code });
  });

  it('rend sa place au joueur dont la reconnexion atterrit ailleurs, en pleine partie', async () => {
    const first = newInstance();
    const table = await first.create('s-alice', '1.1.1.1', 'Alice', {});
    const bob = await first.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await first.start('s-alice');

    // L'instance disparaît en emportant les sockets, la partie est à mi-chemin.
    const second = newInstance();
    const back = await second.join('s-bob2', '2.2.2.2', table.code, 'Bob', bob.token);

    expect(back.playerId).toBe(bob.playerId);
    expect(emitter.syncFor('s-bob2')?.room.status).toBe('playing');
  });

  it('conserve la grille en cours, pas seulement les sièges', async () => {
    const first = newInstance();
    const table = await first.create('s-alice', '1.1.1.1', 'Alice', {});
    await first.addBot('s-alice');
    await first.start('s-alice');
    const before = emitter.syncFor('s-alice')?.game;

    const second = newInstance();
    await second.join('s-alice2', '1.1.1.1', table.code, 'Alice', table.token);

    const after = emitter.syncFor('s-alice2')?.game;
    expect(after?.turn).toBe(before?.turn);
    expect(after?.current).toBe(before?.current);
    expect(after?.dice).toEqual(before?.dice);
  });

  it('voit les coups joués sur l’autre instance', async () => {
    const first = newInstance();
    const table = await first.create('s-alice', '1.1.1.1', 'Alice', {});
    const bob = await first.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await first.start('s-alice');

    const current = emitter.syncFor('s-alice')?.game?.current ?? 0;
    const active = current === 0 ? 's-alice' : 's-bob';

    // Le joueur actif agit depuis la première instance…
    await first.roll(active, [false, false, false, false, false]);
    const rolls = emitter.syncFor('s-alice')?.game?.rollsLeft;
    expect(rolls).toBeLessThan(3);

    // …et Bob, revenu sur une instance neuve, doit voir le même état.
    const second = newInstance();
    await second.join('s-bob2', '2.2.2.2', table.code, 'Bob', bob.token);
    expect(emitter.syncFor('s-bob2')?.game?.rollsLeft).toBe(rolls);
  });
});
