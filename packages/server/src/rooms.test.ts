/**
 * Filet de sécurité du gestionnaire de tables.
 *
 * Ces tests décrivent le comportement **actuel** du serveur, celui qui tourne
 * en production. Ils ne cherchent pas à le corriger : ils le figent, pour qu'un
 * remaniement de la persistance ne le change pas sans qu'on s'en aperçoive.
 *
 * Ce que le moteur sait déjà faire n'est pas retesté ici. On ne vérifie que ce
 * dont le serveur est seul responsable : qui est assis où, qui commande, ce que
 * fait le temps qui passe, et ce qu'on fait d'un joueur parti.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_PLAYERS, MIN_PLAYERS, type SyncPayload } from '@yamstom/engine';

import { RoomError, RoomManager, type Emitter } from './rooms.js';

/** Un émetteur qui garde tout ce qu'on lui donne, pour pouvoir l'interroger. */
function recorder(): Emitter & {
  syncFor: (socketId: string) => SyncPayload | null;
  noticesOf: (code: string) => string[];
} {
  const syncs = new Map<string, SyncPayload>();
  const notices = new Map<string, string[]>();
  return {
    toRoom(code, event, payload) {
      if (event !== 'notice') return;
      const { message } = payload as { message: string };
      notices.set(code, [...(notices.get(code) ?? []), message]);
    },
    toSocket(socketId, event, payload) {
      if (event !== 'sync') return;
      syncs.set(socketId, payload as SyncPayload);
    },
    syncFor: (socketId) => syncs.get(socketId) ?? null,
    noticesOf: (code) => notices.get(code) ?? [],
  };
}

let emitter: ReturnType<typeof recorder>;
let manager: RoomManager;

/** Une table avec un hôte, et rien d'autre. */
function openTable(host = 's-alice'): Promise<{ code: string; token: string; playerId: string }> {
  return manager.create(host, '1.1.1.1', 'Alice', {});
}

beforeEach(() => {
  emitter = recorder();
  manager = new RoomManager(emitter);
});

describe('ouverture d’une table', () => {
  it('donne un code, une place et un jeton au créateur', async () => {
    const table = await openTable();
    expect(table.code).toMatch(/^[A-Z]{4}$/);
    expect(table.playerId).not.toHaveLength(0);
    expect(table.token).not.toHaveLength(0);
  });

  it('fait du créateur l’hôte, assis au premier siège', async () => {
    const table = await openTable();
    const view = emitter.syncFor('s-alice')?.room;
    expect(view?.hostId).toBe(table.playerId);
    expect(view?.players[0]?.seat).toBe(0);
  });

  it('refuse un pseudo vide', async () => {
    await expect(manager.create('s-x', '1.1.1.1', '   ', {})).rejects.toThrow(RoomError);
  });
});

describe('arrivée à une table', () => {
  it('assoit le second joueur au siège suivant', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    const players = emitter.syncFor('s-bob')?.room.players ?? [];
    expect(players).toHaveLength(2);
    expect(players[1]?.seat).toBe(1);
  });

  it('refuse un code inconnu', async () => {
    await expect(manager.join('s-bob', '2.2.2.2', 'ZZZZ', 'Bob', undefined)).rejects.toThrow(
      /Aucune table/,
    );
  });

  it('accepte le code en minuscules', async () => {
    const table = await openTable();
    await expect(
      manager.join('s-bob', '2.2.2.2', table.code.toLowerCase(), 'Bob', undefined),
    ).resolves.toBeDefined();
  });

  it('refuse un nouveau venu quand la partie a commencé', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');
    await expect(
      manager.join('s-eve', '3.3.3.3', table.code, 'Eve', undefined),
    ).rejects.toThrow(/déjà commencé/);
  });

  it('refuse au-delà du nombre maximum de joueurs', async () => {
    const table = await openTable();
    for (let i = 1; i < MAX_PLAYERS; i += 1) {
      await manager.join(`s-${String(i)}`, '2.2.2.2', table.code, `J${String(i)}`, undefined);
    }
    await expect(
      manager.join('s-trop', '2.2.2.2', table.code, 'Trop', undefined),
    ).rejects.toThrow(/complète/);
  });
});

describe('le jeton de reconnexion', () => {
  it('rend sa place au joueur revenu, en pleine partie', async () => {
    const table = await openTable();
    const bob = await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');

    await manager.disconnect('s-bob');
    const back = await manager.join('s-bob2', '2.2.2.2', table.code, 'Bob', bob.token);

    expect(back.playerId).toBe(bob.playerId);
    const me = emitter
      .syncFor('s-bob2')
      ?.room.players.find((player) => player.id === bob.playerId);
    expect(me?.connected).toBe(true);
    expect(me?.disconnectedUntil).toBeNull();
  });

  it('ne rend rien à un jeton inventé', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');
    await expect(
      manager.join('s-eve', '3.3.3.3', table.code, 'Eve', 'jeton-inventé'),
    ).rejects.toThrow(/déjà commencé/);
  });
});

describe('les pouvoirs de l’hôte', () => {
  it('interdit à un invité de lancer la partie', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await expect(manager.start('s-bob')).rejects.toThrow(/hôte/);
  });

  it('interdit à un invité de changer les options', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await expect(manager.setOptions('s-bob', { grilleRapide: true })).rejects.toThrow(/hôte/);
  });

  it('exige le nombre minimum de joueurs pour commencer', async () => {
    await openTable();
    await expect(manager.start('s-alice')).rejects.toThrow(
      new RegExp(`au moins ${String(MIN_PLAYERS)}`),
    );
  });

  it('passe la main au joueur suivant quand l’hôte s’en va du salon', async () => {
    const table = await openTable();
    const bob = await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.leave('s-alice');
    expect(emitter.syncFor('s-bob')?.room.hostId).toBe(bob.playerId);
  });
});

describe('les robots', () => {
  it('complètent la table et permettent de lancer à un seul humain', async () => {
    await openTable();
    await manager.addBot('s-alice');
    await manager.start('s-alice');
    const view = emitter.syncFor('s-alice')?.room;
    expect(view?.status).toBe('playing');
    expect(view?.players.filter((player) => player.isBot)).toHaveLength(1);
  });

  it('ne peuvent plus être ajoutés une fois la partie lancée', async () => {
    await openTable();
    await manager.addBot('s-alice');
    await manager.start('s-alice');
    await expect(manager.addBot('s-alice')).rejects.toThrow(/déjà commencé/);
  });
});

describe('le déroulement d’une partie', () => {
  it('refuse une action à qui n’a pas la main', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');

    const current = emitter.syncFor('s-alice')?.game?.current;
    const idle = current === 0 ? 's-bob' : 's-alice';
    await expect(manager.roll(idle, [false, false, false, false, false])).rejects.toThrow(
      RoomError,
    );
  });

  it('refuse un masque de conservation mal formé', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');
    await expect(manager.roll('s-alice', [true, false])).rejects.toThrow(/cinq/);
  });

  it('refuse une case inconnue', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');
    await expect(manager.score('s-alice', 'pas-une-case')).rejects.toThrow(/inconnue/);
  });
});

describe('le départ d’un joueur', () => {
  it('libère la place au salon et recale les sièges', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    const carole = await manager.join('s-carole', '3.3.3.3', table.code, 'Carole', undefined);

    await manager.disconnect('s-bob');

    const players = emitter.syncFor('s-carole')?.room.players ?? [];
    expect(players).toHaveLength(2);
    expect(players.map((player) => player.seat)).toEqual([0, 1]);
    expect(players.find((player) => player.id === carole.playerId)?.seat).toBe(1);
  });

  it('garde la place en cours de partie et annonce le retour possible', async () => {
    const table = await openTable();
    const bob = await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');

    await manager.disconnect('s-bob');

    const me = emitter
      .syncFor('s-alice')
      ?.room.players.find((player) => player.id === bob.playerId);
    expect(me?.connected).toBe(false);
    expect(me?.disconnectedUntil).toBeGreaterThan(Date.now());
  });

  it('laisse un robot terminer la grille de qui quitte en cours de partie', async () => {
    const table = await openTable();
    const bob = await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.start('s-alice');

    await manager.leave('s-bob');

    const me = emitter
      .syncFor('s-alice')
      ?.room.players.find((player) => player.id === bob.playerId);
    expect(me?.standIn).toBe(true);
  });
});

describe('la revanche', () => {
  it('n’est pas possible tant que la partie n’est pas finie', async () => {
    await openTable();
    await manager.addBot('s-alice');
    await manager.start('s-alice');
    await expect(manager.rematch('s-alice')).rejects.toThrow(/pas terminée/);
  });
});

describe('le code imposé de l’extérieur', () => {
  it('ouvre la table sous le code demandé', async () => {
    const table = await manager.create('s-alice', '1.1.1.1', 'Alice', {}, 'ZZZZ');
    expect(table.code).toBe('ZZZZ');
    await expect(manager.peek('ZZZZ')).resolves.toBeDefined();
  });

  it('refuse un code déjà pris, pour que l’appelant en tire un autre', async () => {
    await manager.create('s-alice', '1.1.1.1', 'Alice', {}, 'ZZZZ');
    await expect(
      manager.create('s-bob', '2.2.2.2', 'Bob', {}, 'ZZZZ'),
    ).rejects.toThrow(/déjà/i);
  });

  it('tire un code lui-même quand on ne lui en impose pas', async () => {
    const table = await manager.create('s-alice', '1.1.1.1', 'Alice', {});
    expect(table.code).toMatch(/^[A-Z]{4}$/);
  });
});

describe('le temps par tour', () => {
  /**
   * On interroge la table, pas le message.
   *
   * `start` diffuse l'état **avant** d'armer la minuterie : le premier `sync`
   * ne porte donc pas encore d'échéance, et c'est le suivant qui l'annonce.
   * La table, elle, la retient dès l'armement.
   */
  it('arme une échéance quand la table en a réglé une', async () => {
    // Deux humains : le premier joueur est tiré au sort, et un robot qui
    // commencerait n'aurait pas d'échéance.
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.setOptions('s-alice', { tempsParTour: 30 });
    await manager.start('s-alice');

    const room = await manager.peek(table.code);
    const active = room?.players.find((player) => player.turnDeadline !== null);
    expect(active).toBeDefined();
    expect((active?.turnDeadline ?? 0) - Date.now()).toBeGreaterThan(25_000);
  });

  it('n’en arme aucune quand la table joue sans limite', async () => {
    const table = await openTable();
    await manager.addBot('s-alice');
    await manager.setOptions('s-alice', { tempsParTour: 0 });
    await manager.start('s-alice');

    const room = await manager.peek(table.code);
    expect(room?.players.every((player) => player.turnDeadline === null)).toBe(true);
  });

  it('refuse une durée qui n’est pas au menu', async () => {
    // Une milliseconde de tour ferait jouer le serveur à la place de tout le
    // monde : une valeur hors liste retombe sur le défaut.
    const table = await openTable();
    await manager.setOptions('s-alice', { tempsParTour: 0.001 });
    const room = await manager.peek(table.code);
    expect(room?.options.tempsParTour).toBe(45);
  });
});

describe('la reconnexion', () => {
  /**
   * Le trou trouvé par l'audit (§ C) : `reattach()` diffusait l'état avant
   * d'armer la minuterie. Le joueur qui revient recevait donc des échéances
   * à `null` et ne les apprenait qu'au prochain coup de quelqu'un d'autre —
   * mesuré : `chrono = null` après F5, `chrono = 0:40` après un lancer.
   */
  it('retrouve sa minuterie dès la reconnexion, pas au coup suivant', async () => {
    const table = await openTable();
    await manager.join('s-bob', '2.2.2.2', table.code, 'Bob', undefined);
    await manager.setOptions('s-alice', { tempsParTour: 30 });
    await manager.start('s-alice');

    // Le premier joueur est tiré au sort : on déconnecte celui qui a la main.
    const before = await manager.peek(table.code);
    const active = before?.players.find((player) => player.seat === before.game?.current);
    if (!active) throw new Error('joueur actif introuvable');
    const socket = active.name === 'Alice' ? 's-alice' : 's-bob';

    await manager.disconnect(socket);
    await manager.join(`${socket}-2`, '1.1.1.1', table.code, active.name, active.token);

    const view = emitter.syncFor(`${socket}-2`)?.room;
    expect(view?.deadlines[active.seat]).not.toBeNull();
  });
});
