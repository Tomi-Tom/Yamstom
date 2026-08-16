/**
 * Le magasin partagé : une table vit dans Redis, pas dans ce processus.
 *
 * C'est la pièce qui rend une partie survivable. Le serveur tourne en
 * fonctions : l'instance qui tient une table peut disparaître (expiration,
 * redéploiement, mise à l'échelle) et la reconnexion d'un joueur peut atterrir
 * ailleurs. Tant que l'état est ici, aucun de ces évènements ne coûte une
 * partie.
 *
 * ## Pourquoi un script Lua
 *
 * Écrire « lis la version, compare, écris » en trois commandes laisse une
 * fenêtre entre la comparaison et l'écriture. Redis exécute un script Lua de
 * façon atomique : la comparaison et l'écriture ne peuvent pas être séparées,
 * et deux instances ne peuvent pas se marcher dessus. `WATCH`/`MULTI` ferait
 * l'affaire aussi, mais demande une connexion dédiée par transaction — ce
 * qu'on ne veut pas quand une seule connexion sert tout le trafic.
 *
 * ## Ce que Redis nous donne en plus
 *
 * L'expiration. Une table abandonnée s'efface toute seule au bout de son délai,
 * ce qui remplace le balayage périodique qu'il fallait faire à la main — et qui
 * ne survivait de toute façon pas à la disparition de l'instance.
 */

import type { Redis } from 'ioredis';

import { RoomConflictError, type RoomStore, type StoredRoom } from './store.js';

/**
 * Durée de vie d'une table sans écriture.
 *
 * Rafraîchie à chaque sauvegarde : tant qu'on joue, la table reste. Assez large
 * pour couvrir une partie entière plus une longue pause, assez courte pour que
 * les tables mortes ne s'accumulent pas.
 */
const ROOM_TTL_SECONDS = 6 * 60 * 60;

const KEY_PREFIX = 'yamstom:room:';
const ORIGIN_PREFIX = 'yamstom:origin:';
const COUNT_KEY = 'yamstom:rooms:count';

/**
 * Écrit la table si — et seulement si — elle est restée dans la version
 * attendue. Rend la nouvelle version, ou -1 si quelqu'un est passé avant.
 *
 * Le contenu est rangé dans un champ de hachage et **jamais interprété par
 * Redis**. C'est délibéré : faire passer l'état par `cjson.decode` puis
 * `cjson.encode` le corromprait silencieusement — en Lua un tableau vide et un
 * objet vide sont la même table, donc un `[]` ressortirait en `{}`. Sur des
 * grilles de Yams, cela veut dire des données fausses sans la moindre erreur.
 * Le JSON reste donc une chaîne opaque, produite et relue par nous seuls.
 *
 * KEYS[1] table · KEYS[2] compteur global · KEYS[3] compteur par origine
 * ARGV[1] contenu · ARGV[2] version attendue · ARGV[3] durée de vie
 */
const CAS_SCRIPT = `
local seen = tonumber(redis.call('HGET', KEYS[1], 'version') or '0')
if seen ~= tonumber(ARGV[2]) then return -1 end
local version = seen + 1
redis.call('HSET', KEYS[1], 'version', version, 'room', ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[3])
if seen == 0 then
  redis.call('INCR', KEYS[2])
  redis.call('INCR', KEYS[3])
  redis.call('EXPIRE', KEYS[3], ARGV[3])
end
return version
`;

/**
 * Efface la table et décrémente les compteurs, sans jamais passer sous zéro.
 *
 * KEYS[1] table · KEYS[2] compteur global · KEYS[3] compteur par origine
 */
const DROP_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('DEL', KEYS[1])
if tonumber(redis.call('GET', KEYS[2]) or '0') > 0 then redis.call('DECR', KEYS[2]) end
if tonumber(redis.call('GET', KEYS[3]) or '0') > 0 then redis.call('DECR', KEYS[3]) end
return 1
`;

export class RedisRoomStore<T extends { origin: string }> implements RoomStore<T> {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds = ROOM_TTL_SECONDS,
  ) {}

  async load(code: string): Promise<StoredRoom<T> | null> {
    const fields = await this.redis.hmget(KEY_PREFIX + code, 'version', 'room');
    const version = fields[0];
    const raw = fields[1];
    // `hmget` rend un tableau de longueur fixe, mais son type autorise le vide :
    // une table absente et une table incomplète se traitent pareil.
    if (version === null || version === undefined) return null;
    if (raw === null || raw === undefined) return null;
    return { room: JSON.parse(raw) as T, version: Number(version) };
  }

  async save(code: string, room: T, expectedVersion: number): Promise<number> {
    const version = await this.redis.eval(
      CAS_SCRIPT,
      3,
      KEY_PREFIX + code,
      COUNT_KEY,
      ORIGIN_PREFIX + room.origin,
      JSON.stringify(room),
      String(expectedVersion),
      String(this.ttlSeconds),
    );
    if (Number(version) === -1) throw new RoomConflictError();
    return Number(version);
  }

  async remove(code: string): Promise<void> {
    // Il faut connaître l'origine pour décrémenter le bon compteur.
    const entry = await this.load(code);
    const origin = entry?.room.origin ?? '';
    await this.redis.eval(
      DROP_SCRIPT,
      3,
      KEY_PREFIX + code,
      COUNT_KEY,
      ORIGIN_PREFIX + origin,
    );
  }

  async has(code: string): Promise<boolean> {
    return (await this.redis.exists(KEY_PREFIX + code)) === 1;
  }

  /**
   * Un compteur, jamais un parcours de clés.
   *
   * `SCAN` sur une base partagée coûte cher et se dégrade avec le volume : on
   * tient un compteur à jour dans les scripts plutôt que de compter après coup.
   * Il peut dériver légèrement si une table expire sans passer par `remove` —
   * c'est un garde-fou anti-abus, pas une comptabilité.
   */
  async count(): Promise<number> {
    return Number((await this.redis.get(COUNT_KEY)) ?? 0);
  }

  async countByOrigin(origin: string): Promise<number> {
    return Number((await this.redis.get(ORIGIN_PREFIX + origin)) ?? 0);
  }
}
