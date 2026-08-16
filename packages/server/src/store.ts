/**
 * Où vit une table.
 *
 * Le serveur tourne en fonctions : le processus qui tient une table peut
 * disparaître à tout moment, et la reconnexion d'un joueur peut atterrir sur un
 * autre. Une table ne peut donc pas vivre dans le tas d'un processus — elle
 * vit ici, derrière une interface que deux instances peuvent partager.
 *
 * Deux règles gouvernent ce fichier :
 *
 * 1. **On lit et on écrit des copies.** Jamais une référence partagée. Le
 *    magasin en mémoire doit se comporter exactement comme Redis, sinon les
 *    tests prouvent quelque chose que la production ne fera pas — et une
 *    mutation partielle interrompue par une erreur se retrouverait persistée.
 * 2. **On écrit contre une version.** Deux instances peuvent charger la même
 *    table ; la seconde à écrire doit être refusée plutôt que d'écraser
 *    silencieusement la première.
 */

/** Ce qu'on range : un état, et le numéro de version qui l'accompagne. */
export interface StoredRoom<T> {
  room: T;
  version: number;
}

/** Levée quand la table a changé sous nos pieds. L'appelant relit et rejoue. */
export class RoomConflictError extends Error {
  constructor() {
    super('La table a été modifiée entre-temps');
  }
}

export interface RoomStore<T = unknown> {
  load: (code: string) => Promise<StoredRoom<T> | null>;
  /**
   * Écrit la table si elle est toujours dans la version attendue.
   *
   * `expectedVersion` valant 0 signifie « cette table est neuve » : l'écriture
   * échoue si une table existe déjà sous ce code.
   */
  save: (code: string, room: T, expectedVersion: number) => Promise<number>;
  remove: (code: string) => Promise<void>;
  has: (code: string) => Promise<boolean>;
  count: () => Promise<number>;
  countByOrigin: (origin: string) => Promise<number>;
}

/**
 * Le magasin d'une seule instance.
 *
 * C'est le comportement d'aujourd'hui, et il reste le défaut : sans Redis
 * configuré, le serveur fonctionne exactement comme avant. Il sert aussi de
 * doublure fidèle dans les tests, puisqu'il copie comme le ferait un vrai
 * magasin distant.
 */
export class MemoryRoomStore<T extends { origin: string }> implements RoomStore<T> {
  private readonly entries = new Map<string, StoredRoom<T>>();

  load(code: string): Promise<StoredRoom<T> | null> {
    const found = this.entries.get(code);
    if (!found) return Promise.resolve(null);
    return Promise.resolve({ room: structuredClone(found.room), version: found.version });
  }

  save(code: string, room: T, expectedVersion: number): Promise<number> {
    const current = this.entries.get(code);
    const seen = current?.version ?? 0;
    if (seen !== expectedVersion) return Promise.reject(new RoomConflictError());
    const version = seen + 1;
    this.entries.set(code, { room: structuredClone(room), version });
    return Promise.resolve(version);
  }

  remove(code: string): Promise<void> {
    this.entries.delete(code);
    return Promise.resolve();
  }

  has(code: string): Promise<boolean> {
    return Promise.resolve(this.entries.has(code));
  }

  count(): Promise<number> {
    return Promise.resolve(this.entries.size);
  }

  countByOrigin(origin: string): Promise<number> {
    let total = 0;
    for (const entry of this.entries.values()) if (entry.room.origin === origin) total += 1;
    return Promise.resolve(total);
  }
}
