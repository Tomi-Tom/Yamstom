/**
 * Le contrat d'un magasin de tables.
 *
 * Les deux implémentations doivent se comporter à l'identique, sans quoi les
 * tests passés sur celle en mémoire ne prouveraient rien de la production. Le
 * même corps de tests tourne donc sur les deux.
 *
 * Le magasin Redis n'est éprouvé que si `REDIS_URL` est fourni :
 *
 *     REDIS_URL=redis://127.0.0.1:6379 npm test -w @yamstom/server
 *
 * Sans URL, cette moitié est **sautée, pas réputée verte** — la sortie de
 * vitest le dit explicitement.
 */

import { Redis } from 'ioredis';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { RedisRoomStore } from './redis-store.js';
import { MemoryRoomStore, RoomConflictError, type RoomStore } from './store.js';

interface Sample {
  origin: string;
  code: string;
  /** Un tableau vide : le piège exact que `cjson` corromprait côté Redis. */
  dice: number[];
  players: { name: string; sheet: Record<string, number> }[];
}

function sample(origin = '1.1.1.1'): Sample {
  return {
    origin,
    code: 'ABCD',
    dice: [],
    players: [{ name: 'Alice', sheet: {} }],
  };
}

/** Le corps de tests, applicable à n'importe quelle implémentation. */
function contract(
  name: string,
  make: () => Promise<RoomStore<Sample>> | RoomStore<Sample>,
  skip = false,
): void {
  describe.skipIf(skip)(name, () => {
    let store: RoomStore<Sample>;

    beforeEach(async () => {
      store = await make();
    });

    it('ne rend rien pour une table inconnue', async () => {
      await expect(store.load('NOPE')).resolves.toBeNull();
    });

    it('range une table neuve en version 1', async () => {
      await expect(store.save('AAAA', sample(), 0)).resolves.toBe(1);
      const entry = await store.load('AAAA');
      expect(entry?.version).toBe(1);
      expect(entry?.room.code).toBe('ABCD');
    });

    it('refuse une écriture fondée sur une version dépassée', async () => {
      await store.save('AAAA', sample(), 0);
      await store.save('AAAA', sample(), 1);
      await expect(store.save('AAAA', sample(), 1)).rejects.toBeInstanceOf(RoomConflictError);
    });

    it('refuse de créer deux fois la même table', async () => {
      await store.save('AAAA', sample(), 0);
      await expect(store.save('AAAA', sample(), 0)).rejects.toBeInstanceOf(RoomConflictError);
    });

    it('rend une copie, jamais la référence rangée', async () => {
      const room = sample();
      await store.save('AAAA', room, 0);
      room.code = 'MODIFIÉ APRÈS COUP';
      const entry = await store.load('AAAA');
      expect(entry?.room.code).toBe('ABCD');
    });

    it('conserve un tableau vide comme un tableau, pas comme un objet', async () => {
      await store.save('AAAA', sample(), 0);
      const entry = await store.load('AAAA');
      expect(Array.isArray(entry?.room.dice)).toBe(true);
      expect(entry?.room.dice).toHaveLength(0);
      expect(entry?.room.players[0]?.sheet).toEqual({});
    });

    it('oublie une table effacée', async () => {
      await store.save('AAAA', sample(), 0);
      await store.remove('AAAA');
      await expect(store.load('AAAA')).resolves.toBeNull();
      await expect(store.has('AAAA')).resolves.toBe(false);
    });

    it('compte les tables ouvertes', async () => {
      await store.save('AAAA', sample(), 0);
      await store.save('BBBB', sample(), 0);
      await expect(store.count()).resolves.toBe(2);
      // Une mise à jour n'ajoute pas une table de plus.
      await store.save('AAAA', sample(), 1);
      await expect(store.count()).resolves.toBe(2);
      await store.remove('AAAA');
      await expect(store.count()).resolves.toBe(1);
    });

    it('compte les tables par origine', async () => {
      await store.save('AAAA', sample('1.1.1.1'), 0);
      await store.save('BBBB', sample('1.1.1.1'), 0);
      await store.save('CCCC', sample('2.2.2.2'), 0);
      await expect(store.countByOrigin('1.1.1.1')).resolves.toBe(2);
      await expect(store.countByOrigin('2.2.2.2')).resolves.toBe(1);
      await expect(store.countByOrigin('9.9.9.9')).resolves.toBe(0);
    });
  });
}

contract('magasin en mémoire', () => new MemoryRoomStore<Sample>());

const url = process.env.REDIS_URL;
const redis = url === undefined || url.length === 0 ? null : new Redis(url);

afterAll(async () => {
  if (redis) await redis.quit();
});

contract(
  'magasin Redis',
  async () => {
    // Chaque cas repart d'une base propre : les compteurs sont globaux.
    await (redis as Redis).flushdb();
    return new RedisRoomStore<Sample>(redis as Redis);
  },
  redis === null,
);
