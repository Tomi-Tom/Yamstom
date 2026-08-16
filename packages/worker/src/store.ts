/**
 * Le magasin de tables, adossé au stockage d'un Durable Object.
 *
 * Troisième implémentation du même contrat, après celle en mémoire et celle
 * sur Redis — et de loin la plus simple, pour une raison qui tient à la nature
 * de l'objet : **un Durable Object est monofilaire**. Deux écritures ne peuvent
 * pas s'y croiser, et le numéro de version n'a donc plus rien à arbitrer. On le
 * tient quand même, parce que le contrat le demande et que les tests communs le
 * vérifient, mais aucun conflit ne peut survenir ici.
 *
 * C'est aussi ce qui rend Redis inutile de ce côté : le stockage vit dans
 * l'objet, à côté de l'état, sans service tiers ni palier gratuit à surveiller.
 */

import type { Room, RoomStateStore } from '@yamstom/server';
import { RoomConflictError, type StoredRoom } from '@yamstom/server';

const ROOM_PREFIX = 'room:';
const COUNT_KEY = 'rooms:count';
const ORIGIN_PREFIX = 'origin:';

export class DurableRoomStore implements RoomStateStore {
  constructor(private readonly storage: DurableObjectStorage) {}

  async load(code: string): Promise<StoredRoom<Room> | null> {
    const found = await this.storage.get<StoredRoom<Room>>(ROOM_PREFIX + code);
    return found ?? null;
  }

  async save(code: string, room: Room, expectedVersion: number): Promise<number> {
    const current = await this.load(code);
    const seen = current?.version ?? 0;
    if (seen !== expectedVersion) throw new RoomConflictError();

    const version = seen + 1;
    await this.storage.put(ROOM_PREFIX + code, { room, version });
    if (seen === 0) {
      await this.bump(COUNT_KEY, 1);
      await this.bump(ORIGIN_PREFIX + room.origin, 1);
    }
    return version;
  }

  async remove(code: string): Promise<void> {
    const current = await this.load(code);
    if (!current) return;
    await this.storage.delete(ROOM_PREFIX + code);
    await this.bump(COUNT_KEY, -1);
    await this.bump(ORIGIN_PREFIX + current.room.origin, -1);
  }

  async has(code: string): Promise<boolean> {
    return (await this.load(code)) !== null;
  }

  async count(): Promise<number> {
    return (await this.storage.get<number>(COUNT_KEY)) ?? 0;
  }

  async countByOrigin(origin: string): Promise<number> {
    return (await this.storage.get<number>(ORIGIN_PREFIX + origin)) ?? 0;
  }

  /** Un compteur qui ne descend jamais sous zéro. */
  private async bump(key: string, by: number): Promise<void> {
    const current = (await this.storage.get<number>(key)) ?? 0;
    const next = Math.max(0, current + by);
    if (next === 0) await this.storage.delete(key);
    else await this.storage.put(key, next);
  }
}
