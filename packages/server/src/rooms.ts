/**
 * Gestion des tables.
 *
 * Le serveur est l'unique autorité : il détient le `GameState` et c'est lui qui
 * demande au moteur de tirer les dés (R132). Le client n'envoie jamais de
 * valeurs, seulement des intentions — quels dés garder, quelle case remplir.
 *
 * Rien ici ne réimplémente une règle. La légalité d'un coup, le calcul des
 * cases et la fin de partie appartiennent au moteur ; le serveur ne décide que
 * de ce que le moteur ignore volontairement : qui est assis où, qui règle les
 * options, ce que fait le temps qui passe, et ce qu'on fait d'un joueur parti.
 *
 * ## Où vit une table
 *
 * Pas dans ce processus. En hébergement de fonctions, celui-ci peut disparaître
 * à tout moment et la reconnexion d'un joueur peut atterrir ailleurs : une table
 * gardée en mémoire vive serait perdue en pleine partie. L'état passe donc par
 * un `RoomStore` (voir `store.ts`), et chaque action suit le même cycle —
 * **lire, appliquer, écrire**.
 *
 * Deux choses restent volontairement locales à l'instance, parce qu'elles n'ont
 * de sens que là :
 *
 * - **les minuteries**, qui ne sont pas sérialisables. L'état ne retient que des
 *   échéances (`turnDeadline`, `disconnectedUntil`) ; le `setTimeout` n'est
 *   qu'une commodité, réarmée par l'instance qui tient une connexion vivante.
 * - **les compteurs de bridage**, dont l'approximation par instance suffit.
 */

import { randomInt, randomUUID } from 'node:crypto';

import {
  applyAction,
  chooseAction,
  createGame,
  displayHold,
  IllegalActionError,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECONNECT_GRACE_MS,
  SLOTS,
  sanitizeOptions,
  thinkingDelay,
  timeoutTurn,
  viewFor,
  type Action,
  type GameEvent,
  type GameState,
  type JoinResult,
  type PlayerInfo,
  type Rng,
  type RoomOptions,
  type RoomStatus,
  type RoomView,
  type Slot,
  type SyncPayload,
  type ThinkingKind,
} from '@yamstom/engine';

import { MemoryRoomStore, RoomConflictError, type RoomStore } from './store.js';

export { RoomConflictError, type RoomStore } from './store.js';

/* ------------------------------------------------------------------ */
/* Minuteries et garde-fous                                            */
/* ------------------------------------------------------------------ */

/**
 * Temps laissé pour jouer son tour, tel que la table l'a réglé.
 *
 * Un tour de Yams, c'est jusqu'à trois lancers et un choix de case : 45 s est
 * confortable sans faire attendre les cinq autres joueurs, et reste le défaut.
 * La table peut allonger, raccourcir, ou retirer la limite — auquel cas la
 * fonction rend `0` et personne n'est jamais pressé.
 */
export function turnBudgetMs(options: RoomOptions): number {
  return Math.max(0, options.tempsParTour) * 1000;
}

/** Délai de reconnexion avant qu'un robot ne prenne le relais. */
export const DISCONNECT_GRACE_MS = RECONNECT_GRACE_MS;

/**
 * Tours joués d'office d'affilée avant qu'un robot ne prenne la place.
 *
 * Un joueur parti sans fermer coûtait un plein chrono à chacun de ses tours,
 * jusqu'au bout : 13 × 45 s, près de dix minutes pour toute la table. Après
 * deux expirations de suite, un robot joue pour lui ; il reprend la main au
 * premier geste.
 */
export const MISSED_TURNS_BEFORE_RELAY = 2;

/**
 * Sans limite de temps, on ne presse personne — mais une table ne peut pas non
 * plus attendre indéfiniment un joueur qui a quitté son écran. Passé ce délai
 * sur son tour, un robot joue pour lui jusqu'à son retour.
 */
export const IDLE_RELAY_MS = 2 * 60_000; // Tom, 13 nov. : 2 min (au lieu de 5)

/** Une table que plus personne ne regarde est recyclée. */
export const EMPTY_ROOM_TTL_MS = 15 * 60_000;

const MAX_ROOMS = 500;
const MAX_ROOMS_PER_ORIGIN = 20;
const MAX_ROOMS_PER_ORIGIN_PER_MINUTE = 30;
const MAX_JOINS_PER_ORIGIN_PER_MINUTE = 60;
const RATE_WINDOW_MS = 60_000;

/**
 * Tentatives d'écriture avant d'abandonner.
 *
 * Un conflit veut dire qu'une autre instance a écrit entre notre lecture et
 * notre écriture. C'est rare et ça ne se répète pas : trois essais suffisent
 * très largement, et borner évite qu'un désaccord persistant ne tourne en rond.
 */
const MAX_WRITE_ATTEMPTS = 3;

const BOT_NAMES = ['Caramel', 'Éclair', 'Tempête', 'Bijou', 'Réglisse'];

/** Alphabet sans caractères confondables : ni O/0, ni I/1. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 4;
const MAX_NAME_LENGTH = 16;

/**
 * Aléa adossé au générateur cryptographique de Node.
 *
 * Il ne sert qu'au moteur, pour tirer les dés. Le serveur ne fabrique jamais
 * une valeur de dé lui-même.
 */
const rng: Rng = { nextInt: (maxExclusive: number) => randomInt(0, maxExclusive) };

/**
 * Le délai avant l'action d'un robot.
 *
 * D'abord le temps que les écrans montrent ce qui vient de se passer
 * (`displayHold`, le même tempo que le client), puis un temps de réflexion qui
 * dépend de la décision : ~500 ms pour prendre le gobelet, ~900 ms pour
 * choisir sa garde, ~1 000 ms pour choisir sa case. Un robot ne relance donc
 * jamais pendant que ses dés roulent encore à l'écran.
 *
 * `YAMSTOM_BOT_DELAY_MS` remplace le tout par une valeur fixe (± 20 %) : les
 * essais de fumée le mettent à zéro pour jouer une partie en une seconde.
 */
function botDelayMs(kind: ThinkingKind, events: readonly GameEvent[]): number {
  const raw = process.env.YAMSTOM_BOT_DELAY_MS;
  const fixed = raw === undefined || raw === '' ? NaN : Number(raw);
  if (Number.isFinite(fixed) && fixed >= 0) {
    return Math.round(fixed * (0.8 + Math.random() * 0.4));
  }
  return displayHold(events) + thinkingDelay(kind, Math.random);
}

/** Minuterie qui ne maintient pas le processus en vie à elle seule. */
function later(run: () => void, delay: number): NodeJS.Timeout {
  const timer = setTimeout(run, delay);
  timer.unref?.();
  return timer;
}

/**
 * Le carnet de minuteries de cette instance.
 *
 * Séparé de l'état parce qu'un `Timeout` ne se sérialise pas, et qu'il n'a de
 * sens que dans le processus qui l'a armé. Les clés portent le code de la table
 * pour qu'on puisse tout éteindre d'un coup quand elle disparaît.
 */
class TimerBook {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  arm(key: string, run: () => void, delay: number): void {
    this.clear(key);
    this.timers.set(key, later(run, delay));
  }

  clear(key: string): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
  }

  clearWhere(prefix: string): void {
    for (const key of [...this.timers.keys()]) if (key.startsWith(prefix)) this.clear(key);
  }
}

/* ------------------------------------------------------------------ */
/* Modèle interne                                                      */
/* ------------------------------------------------------------------ */

/**
 * Un joueur, tel qu'il est rangé dans le magasin.
 *
 * `turnDeadline` et `disconnectedUntil` sont des dates, donc sérialisables :
 * c'est ce qui permet à n'importe quelle instance de savoir où en est le temps
 * sans avoir armé elle-même la minuterie correspondante.
 */
interface ServerPlayer {
  id: string;
  /** Jeton secret de reconnexion, jamais diffusé aux autres joueurs. */
  token: string;
  name: string;
  seat: number;
  socketId: string | null;
  isBot: boolean;
  /** Vrai quand un robot joue à la place d'un humain absent. */
  standIn: boolean;
  disconnectedUntil: number | null;
  turnDeadline: number | null;
  /**
   * Tours joués d'office d'affilée. Facultatif pour relire les tables
   * enregistrées avant son ajout.
   */
  missedTurns?: number;
}

interface Room {
  code: string;
  status: RoomStatus;
  options: RoomOptions;
  hostId: string;
  players: ServerPlayer[];
  game: GameState | null;
  origin: string;
  /**
   * Le tour dont l'échéance court (`tour:siège`). L'échéance n'est armée
   * qu'une fois par tour : ni un lancer, ni un rechargement ne la remettent à
   * plein.
   */
  turnKey?: string | null;
  /** Temps qu'il restait au joueur actif quand la table s'est figée. */
  turnRemaining?: number | null;
  /** Siège qui a ouvert la dernière partie, pour alterner à la revanche. */
  firstSeat?: number | null;
}

export type { Room };

/** Le magasin tel que le gestionnaire l'attend, sans exposer le générique. */
export type RoomStateStore = RoomStore<Room>;

/**
 * Le magasin d'une seule instance — le défaut, et le comportement d'avant.
 *
 * Sans magasin partagé configuré, le serveur se comporte exactement comme il
 * l'a toujours fait : les tables vivent dans ce processus et disparaissent
 * avec lui.
 */
export function createMemoryRoomStore(): RoomStateStore {
  return new MemoryRoomStore<Room>();
}

export class RoomError extends Error {}

export interface Emitter {
  toRoom: (code: string, event: 'sync' | 'notice', payload: unknown) => void;
  toSocket: (socketId: string, event: 'sync' | 'notice', payload: unknown) => void;
}

/* ------------------------------------------------------------------ */
/* Nettoyage des entrées réseau                                        */
/* ------------------------------------------------------------------ */

function sanitizeName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim().slice(0, MAX_NAME_LENGTH) : '';
  if (name.length === 0) throw new RoomError('Il faut un pseudo');
  return name;
}

function sanitizeCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase().slice(0, CODE_LENGTH) : '';
}

/**
 * Le masque de conservation, vérifié avant d'atteindre le moteur.
 *
 * Le moteur le refuserait de toute façon, mais une charge utile venue du réseau
 * ne doit pas traverser trois couches avant d'être regardée.
 */
function sanitizeKeep(raw: unknown): boolean[] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    throw new RoomError('Le masque de conservation doit porter cinq entrées');
  }
  return raw.map((flag) => flag === true);
}

function sanitizeSlot(raw: unknown): Slot {
  if (typeof raw !== 'string') throw new RoomError('Case invalide');
  const slot = SLOTS.find((candidate) => candidate === raw);
  if (slot === undefined) throw new RoomError('Case inconnue');
  return slot;
}

/* ------------------------------------------------------------------ */
/* Gestionnaire de tables                                              */
/* ------------------------------------------------------------------ */

export class RoomManager {
  private readonly sessions = new Map<string, { code: string; playerId: string }>();
  private readonly creations = new Map<string, number[]>();
  private readonly joins = new Map<string, number[]>();
  private readonly timers = new TimerBook();
  /** Une file d'attente par table, pour ne jamais écrire deux fois la même version. */
  private readonly queues = new Map<string, Promise<void>>();

  /**
   * Les diffusions en attente d'écriture.
   *
   * On ne parle aux clients qu'une fois la table écrite : annoncer un état qui
   * n'a pas été retenu serait pire que de ne rien annoncer. Un seul tampon
   * suffit sans risque de mélange, parce que la fonction qui le remplit est
   * toujours strictement synchrone — rien ne peut s'intercaler.
   */
  private outbox: (() => void)[] = [];

  constructor(
    private readonly emitter: Emitter,
    private readonly store: RoomStore<Room> = new MemoryRoomStore<Room>(),
  ) {
    // `unref` n'existe pas partout : dans un Worker, `setInterval` rend un
    // nombre. On l'appelle donc si — et seulement si — l'hôte le propose.
    const sweeper: unknown = setInterval(() => this.sweep(), RATE_WINDOW_MS);
    (sweeper as { unref?: () => void }).unref?.();
  }

  /* ── le cycle lire / appliquer / écrire ─────────────────────────────── */

  /**
   * Charge la table, applique une transformation, la réécrit.
   *
   * `change` doit être **synchrone**. C'est la pièce maîtresse : entre le
   * moment où l'on vide le tampon de diffusion et celui où on le récupère,
   * aucun autre code ne peut s'exécuter, ce qui rend un tampon unique sûr
   * malgré des tables traitées en parallèle.
   *
   * Deux protections encadrent l'écriture, parce qu'il y a désormais une
   * attente entre la lecture et elle :
   *
   * - **on met en file les actions d'une même table** dans cette instance, ce
   *   qui supprime le cas courant — deux joueurs qui cliquent en même temps ;
   * - **on réessaie sur conflit**, pour le cas restant : une autre instance a
   *   écrit entre-temps. On relit et on rejoue.
   */
  private mutate<T>(code: string, change: (room: Room) => T): Promise<T> {
    return this.queue(code, () => this.attempt(code, change, MAX_WRITE_ATTEMPTS));
  }

  /**
   * Une tentative de lecture-application-écriture.
   *
   * Rien n'est diffusé tant que l'écriture n'a pas abouti : annoncer un état
   * qui vient d'être refusé serait pire que de ne rien annoncer.
   */
  private async attempt<T>(
    code: string,
    change: (room: Room) => T,
    tries: number,
  ): Promise<T> {
    const entry = await this.store.load(code);
    if (!entry) throw new RoomError('Cette table n’existe plus');

    // Fenêtre strictement synchrone : ni `await` ni rappel entre ces lignes.
    this.outbox = [];
    let result: T;
    let pending: (() => void)[];
    try {
      result = change(entry.room);
      pending = this.outbox;
    } finally {
      this.outbox = [];
    }

    try {
      await this.store.save(code, entry.room, entry.version);
    } catch (error) {
      // Une autre instance a écrit avant nous : ce qu'on vient de calculer part
      // à la poubelle, on repart de l'état à jour.
      if (error instanceof RoomConflictError && tries > 1) {
        return this.attempt(code, change, tries - 1);
      }
      throw error;
    }

    for (const send of pending) send();
    return result;
  }

  /**
   * Met les actions d'une même table à la queue leu leu.
   *
   * Deux actions sur deux tables différentes ne s'attendent pas : la file est
   * par code, jamais globale.
   */
  private queue<T>(code: string, run: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(code) ?? Promise.resolve();
    const result = previous.then(run, run);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(code, tail);
    void tail.then(() => {
      // Ne pas effacer une file que quelqu'un d'autre a déjà rallongée.
      if (this.queues.get(code) === tail) this.queues.delete(code);
    });
    return result;
  }

  /**
   * Même chose, en résolvant d'abord la session du socket.
   *
   * `async` à dessein : toute erreur de cette classe doit ressortir en rejet,
   * jamais en jet synchrone. Sans quoi l'appelant devrait attraper les deux.
   */
  private async mutateSession<T>(
    socketId: string,
    change: (room: Room, player: ServerPlayer) => T,
  ): Promise<T> {
    const session = this.sessions.get(socketId);
    if (!session) throw new RoomError('Vous n’êtes à aucune table');
    return this.mutate(session.code, (room) => {
      const player = room.players.find((entry) => entry.id === session.playerId);
      if (!player) throw new RoomError('Vous n’êtes plus à cette table');
      return change(room, player);
    });
  }

  // ── salon ──────────────────────────────────────────────────────────────

  /**
   * Ouvre une table.
   *
   * `imposed` sert aux hébergements où le code ne peut pas être tiré ici : dans
   * un Durable Object, un objet **est** une table, donc son nom — le code — est
   * décidé avant qu'on lui parle. L'appelant tire alors un code, tente, et
   * recommence si la place est prise. Sans `imposed`, rien ne change.
   */
  async create(
    socketId: string,
    origin: string,
    name: unknown,
    options: unknown,
    imposed?: string,
  ): Promise<JoinResult> {
    const clean = sanitizeName(name);
    await this.throttleCreation(origin);

    const code = imposed ?? (await this.freshCode());
    if (imposed !== undefined && (await this.store.has(code))) {
      throw new RoomError('Cette table existe déjà');
    }
    const player = this.newPlayer(clean, 0, socketId, false);
    const room: Room = {
      code,
      status: 'lobby',
      options: sanitizeOptions(options),
      hostId: player.id,
      players: [player],
      game: null,
      origin,
    };

    // La table est neuve : personne d'autre ne peut la modifier, donc pas de
    // file d'attente ni de tampon à mobiliser. On écrit, puis on annonce.
    await this.store.save(code, room, 0);
    this.sessions.set(socketId, { code, playerId: player.id });
    this.creations.set(origin, [...(this.creations.get(origin) ?? []), Date.now()]);
    this.deliver(this.syncMessages(room, []));
    return { code, playerId: player.id, token: player.token };
  }

  async join(
    socketId: string,
    origin: string,
    rawCode: unknown,
    name: unknown,
    token: unknown,
  ): Promise<JoinResult> {
    this.throttleJoin(origin);
    const code = sanitizeCode(rawCode);
    const exists = await this.store.has(code);
    if (!exists) throw new RoomError('Aucune table avec ce code');

    return this.mutate(code, (room) => {
      // Reconnexion : le jeton retrouve la place, même en pleine partie.
      if (typeof token === 'string' && token.length > 0) {
        const known = room.players.find((player) => player.token === token);
        if (known) {
          this.reattach(room, known, socketId);
          return { code, playerId: known.id, token: known.token };
        }
      }

      if (room.status !== 'lobby') throw new RoomError('La partie a déjà commencé');
      if (room.players.length >= MAX_PLAYERS) throw new RoomError('La table est complète');

      const player = this.newPlayer(sanitizeName(name), this.freeSeat(room), socketId, false);
      room.players.push(player);
      this.sessions.set(socketId, { code, playerId: player.id });
      this.cancelEmptyTimer(room.code);
      this.broadcast(room, []);
      return { code, playerId: player.id, token: player.token };
    });
  }

  addBot(socketId: string): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      this.requireHost(room, player);
      this.requireLobby(room);
      if (room.players.length >= MAX_PLAYERS) throw new RoomError('La table est complète');

      const taken = new Set(room.players.map((entry) => entry.name));
      const name = BOT_NAMES.find((candidate) => !taken.has(candidate)) ?? 'Robot';
      room.players.push(this.newPlayer(name, this.freeSeat(room), null, true));
      this.broadcast(room, []);
    });
  }

  removeBot(socketId: string, seat: unknown): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      this.requireHost(room, player);
      this.requireLobby(room);
      const target = room.players.find((entry) => entry.seat === seat && entry.isBot);
      if (!target) throw new RoomError('Aucun robot à cette place');
      this.clearTimers(room.code, target);
      room.players = room.players.filter((entry) => entry !== target);
      this.reseat(room);
      this.broadcast(room, []);
    });
  }

  setOptions(socketId: string, options: unknown): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      this.requireHost(room, player);
      this.requireLobby(room);
      room.options = sanitizeOptions(options);
      this.broadcast(room, []);
    });
  }

  start(socketId: string): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      this.requireHost(room, player);
      this.requireLobby(room);
      if (room.players.length < MIN_PLAYERS) {
        throw new RoomError(`Il faut au moins ${String(MIN_PLAYERS)} joueurs`);
      }
      this.reseat(room);
      // Premier joueur tiré au sort, puis alterné à chaque revanche : l'hôte
      // ne commence plus à tous les coups.
      const count = room.players.length;
      const previous = room.firstSeat;
      const firstSeat =
        typeof previous === 'number' ? (previous + 1) % count : randomInt(0, count);
      room.firstSeat = firstSeat;
      const { state, events } = createGame(
        { playerCount: count, options: room.options, firstSeat },
        rng,
      );
      room.game = state;
      room.status = 'playing';
      room.turnKey = null;
      room.turnRemaining = null;
      for (const entry of room.players) entry.missedTurns = 0;
      this.broadcast(room, events);
      this.armTurn(room, events);
    });
  }

  rematch(socketId: string): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      this.requireHost(room, player);
      if (room.status !== 'finished') throw new RoomError('La partie n’est pas terminée');
      room.game = null;
      room.status = 'lobby';
      room.turnKey = null;
      room.turnRemaining = null;
      for (const entry of room.players) this.clearTimers(room.code, entry);
      this.broadcast(room, []);
    });
  }

  // ── jeu ────────────────────────────────────────────────────────────────

  async roll(socketId: string, keep: unknown): Promise<void> {
    const clean = sanitizeKeep(keep);
    return this.mutateSession(socketId, (room, player) => {
      this.takeBack(room, player);
      this.runAction(room, player.seat, { type: 'roll', keep: clean });
    });
  }

  async score(socketId: string, slot: unknown): Promise<void> {
    const clean = sanitizeSlot(slot);
    return this.mutateSession(socketId, (room, player) => {
      this.takeBack(room, player);
      this.runAction(room, player.seat, { type: 'score', slot: clean });
    });
  }

  /**
   * « Je suis là » : le joueur reprend la main sur le robot qui le remplaçait.
   *
   * Un lancer ou une inscription le font aussi ; ce message sert au client
   * pour le geste qui n'est pas une action de jeu (un clic sur « je reprends »,
   * ou n'importe quelle interaction hors de son tour).
   */
  resume(socketId: string): Promise<void> {
    return this.mutateSession(socketId, (room, player) => {
      if (!this.takeBack(room, player)) return;
      this.broadcast(room, []);
      this.armTurn(room);
    });
  }

  /** Rend la main à un joueur présent que remplaçait un robot. */
  private takeBack(room: Room, player: ServerPlayer): boolean {
    player.missedTurns = 0;
    if (!player.standIn || player.socketId === null || room.status !== 'playing') return false;
    player.standIn = false;
    this.notice(room, `${player.name} reprend la main`, 'info');
    return true;
  }

  /**
   * Applique une action au moteur et diffuse le résultat.
   *
   * `actor` est toujours passé : c'est le moteur qui fait respecter « chacun
   * son tour », le serveur ne réimplémente pas ce contrôle.
   */
  private runAction(room: Room, seat: number, action: Action): void {
    if (!room.game || room.status !== 'playing') throw new RoomError('Aucune partie en cours');
    let step;
    try {
      step = applyAction(room.game, action, rng, seat);
    } catch (error) {
      if (error instanceof IllegalActionError) throw new RoomError(error.message);
      throw error;
    }
    room.game = step.state;
    this.afterStep(room, step.events);
  }

  /** Suites d'un pas de jeu : diffusion, fin de partie, minuterie, robots. */
  private afterStep(room: Room, events: GameEvent[]): void {
    if (room.game?.over === true) room.status = 'finished';
    // Armer avant de diffuser : le message porte ainsi l'échéance du tour
    // qui commence, au lieu de celle du tour qui vient de finir.
    if (room.status === 'playing') this.armTurn(room, events);
    else for (const player of room.players) this.clearTimers(room.code, player);
    this.broadcast(room, events);
  }

  // ── temps ──────────────────────────────────────────────────────────────

  /**
   * Arme la minuterie du seul joueur qui a la main, et déclenche le robot si
   * c'en est un.
   *
   * Le Yams n'a qu'un joueur actif : une seule minuterie court à la fois.
   *
   * **Une échéance par tour.** Elle est fixée quand le tour commence, puis
   * conservée : un lancer, une reconnexion — la sienne ou celle d'un autre —
   * ne la remettent pas à plein. Avant, « 45 s par tour » valait jusqu'à
   * 4 × 45 s, et un rechargement de page offrait un chrono neuf.
   *
   * **On ne fige que pour l'absent qui a la main.** Un joueur déconnecté hors
   * de son tour n'a rien à faire : la table continue sans lui. Si c'est son
   * tour, elle s'arrête, le temps qu'il lui restait est mis de côté, et lui
   * est rendu à son retour.
   *
   * `events` sont ceux qui viennent d'être produits : le robot attend qu'ils
   * aient été montrés, et le chrono d'un humain ne part qu'une fois la main
   * réellement passée à l'écran.
   *
   * L'échéance est écrite dans l'état, le `setTimeout` seulement dans cette
   * instance : une table reprise ailleurs retrouve son compte à rebours dès
   * la première interaction.
   */
  private armTurn(room: Room, events: readonly GameEvent[] = []): void {
    for (const player of room.players) this.clearTurnTimer(room.code, player);
    const game = room.game;
    if (!game || room.status !== 'playing') {
      for (const player of room.players) player.turnDeadline = null;
      return;
    }

    const active = room.players.find((player) => player.seat === game.current);
    if (!active) return;
    for (const player of room.players) if (player !== active) player.turnDeadline = null;

    const now = Date.now();
    const key = `${String(game.turn)}:${String(game.current)}`;
    if (room.turnKey !== key) {
      room.turnKey = key;
      room.turnRemaining = null;
      active.turnDeadline = null;
    }

    // L'absent qui a la main : la table l'attend, son temps est mis de côté.
    if (active.disconnectedUntil !== null && !active.standIn) {
      if (active.turnDeadline !== null) {
        room.turnRemaining = Math.max(0, active.turnDeadline - now);
        active.turnDeadline = null;
      }
      return;
    }

    const code = room.code;
    const playerId = active.id;
    if (active.isBot || active.standIn) {
      active.turnDeadline = null;
      this.timers.arm(
        `${code}:${playerId}:bot`,
        () => void this.playBot(code, playerId),
        botDelayMs(this.botIntent(game, active.seat), events),
      );
      return;
    }

    // Sans limite, aucune échéance n'est annoncée : le client n'affiche pas de
    // compte à rebours, ce que la table a demandé. Seul un très long silence
    // fait appel au robot, pour que la table ne reste pas bloquée.
    const budget = turnBudgetMs(room.options);
    if (budget === 0) {
      active.turnDeadline = null;
      this.timers.arm(
        `${code}:${playerId}:turn`,
        () => void this.onTurnTimeout(code, playerId, key, true),
        IDLE_RELAY_MS,
      );
      return;
    }

    if (typeof room.turnRemaining === 'number') {
      active.turnDeadline = now + room.turnRemaining;
      room.turnRemaining = null;
    } else if (active.turnDeadline === null) {
      active.turnDeadline = now + displayHold(events) + budget;
    }
    this.timers.arm(
      `${code}:${playerId}:turn`,
      () => void this.onTurnTimeout(code, playerId, key, false),
      Math.max(0, active.turnDeadline - now),
    );
  }

  /** Ce que le robot s'apprête à faire, pour régler son temps de réflexion. */
  private botIntent(game: GameState, seat: number): ThinkingKind {
    if (game.rolls === 0) return 'firstRoll';
    return chooseAction(viewFor(game, seat)).type === 'roll' ? 'reroll' : 'score';
  }

  /**
   * Le tour expire.
   *
   * Le moteur joue le tour à la place du joueur : il lance si besoin, puis
   * inscrit la meilleure case possible. On ne barre pas au hasard — perdre ses
   * relances est déjà la sanction. Après deux expirations d'affilée, un robot
   * prend la place jusqu'au retour du joueur.
   *
   * `idle` : table sans limite, le joueur n'a rien fait depuis
   * `IDLE_RELAY_MS`. Pas de tour joué d'office : le robot prend la place
   * directement, et joue ce tour comme les suivants.
   */
  private async onTurnTimeout(
    code: string,
    playerId: string,
    key: string,
    idle: boolean,
  ): Promise<void> {
    await this.quietly(code, (room) => {
      const player = room.players.find((entry) => entry.id === playerId);
      if (!player) return;
      if (!room.game || room.status !== 'playing' || room.game.current !== player.seat) return;
      // Une minuterie d'un autre tour, réveillée trop tard : on l'ignore.
      if (room.turnKey !== key) return;

      if (idle) {
        player.standIn = true;
        this.notice(room, `${player.name} ne répond plus : un robot joue à sa place`, 'info');
        this.broadcast(room, []);
        this.armTurn(room);
        return;
      }

      const step = timeoutTurn(room.game, rng);
      room.game = step.state;
      player.missedTurns = (player.missedTurns ?? 0) + 1;
      if (player.missedTurns >= MISSED_TURNS_BEFORE_RELAY) {
        player.standIn = true;
        this.notice(room, `${player.name} ne joue plus : un robot prend sa place jusqu’à son retour`, 'info');
      } else {
        this.notice(room, `${player.name} n’a pas joué à temps`, 'info');
      }
      this.afterStep(room, step.events);
    });
  }

  /** Un robot joue une action, puis se relance jusqu'à rendre la main. */
  private async playBot(code: string, playerId: string): Promise<void> {
    await this.quietly(code, (room) => {
      const player = room.players.find((entry) => entry.id === playerId);
      if (!player) return;
      if (!room.game || room.status !== 'playing' || room.game.current !== player.seat) return;
      const view = viewFor(room.game, player.seat);
      const step = applyAction(room.game, chooseAction(view), rng, player.seat);
      room.game = step.state;
      this.afterStep(room, step.events);
    });
  }

  /**
   * Une transformation déclenchée par le temps, pas par un joueur.
   *
   * Personne n'attend de réponse : une table disparue ou une écriture perdue de
   * vitesse ne doit pas remonter en exception non rattrapée.
   */
  private async quietly(code: string, change: (room: Room) => void): Promise<void> {
    try {
      await this.mutate(code, change);
    } catch (error) {
      if (error instanceof RoomError || error instanceof RoomConflictError) return;
      throw error;
    }
  }

  // ── présence ───────────────────────────────────────────────────────────

  private reattach(room: Room, player: ServerPlayer, socketId: string): void {
    if (player.socketId !== null) this.sessions.delete(player.socketId);
    player.socketId = socketId;
    player.disconnectedUntil = null;
    player.standIn = false;
    this.timers.clear(`${room.code}:${player.id}:grace`);
    this.sessions.set(socketId, { code: room.code, playerId: player.id });
    this.cancelEmptyTimer(room.code);
    // Armer avant de diffuser : sinon le joueur qui revient reçoit une
    // échéance à `null` et ne l'apprend qu'à la prochaine action de quelqu'un
    // d'autre (audit § C, « le robot joue » affiché à tort).
    this.armTurn(room);
    this.broadcast(room, []);
  }

  async disconnect(socketId: string): Promise<void> {
    const session = this.sessions.get(socketId);
    if (!session) return;
    this.sessions.delete(socketId);

    await this.quietly(session.code, (room) => {
      const player = room.players.find((entry) => entry.id === session.playerId);
      if (!player) return;

      player.socketId = null;
      if (room.status === 'lobby') {
        room.players = room.players.filter((entry) => entry !== player);
        this.reseat(room);
        this.handOverHost(room);
      } else {
        // En partie, la place est gardée : le jeton permet de revenir.
        player.disconnectedUntil = Date.now() + DISCONNECT_GRACE_MS;
        this.timers.arm(
          `${room.code}:${player.id}:grace`,
          () => void this.standIn(room.code, player.id),
          DISCONNECT_GRACE_MS,
        );
      }
      this.armTurn(room);
      this.broadcast(room, []);
      this.scheduleEmptyCheck(room);
    });
  }

  /**
   * Un robot prend le relais d'un joueur absent.
   *
   * Le Yams n'a aucune information cachée : confier une grille à un robot ne
   * révèle rien à personne, contrairement aux jeux à secret de la collection.
   * La partie peut donc continuer plutôt que de rester bloquée.
   */
  private async standIn(code: string, playerId: string): Promise<void> {
    await this.quietly(code, (room) => {
      const player = room.players.find((entry) => entry.id === playerId);
      if (!player || player.socketId !== null) return;
      player.standIn = true;
      player.disconnectedUntil = null;
      this.notice(room, `${player.name} est absent : un robot joue à sa place`, 'info');
      this.armTurn(room);
      this.broadcast(room, []);
    });
  }

  async leave(socketId: string): Promise<void> {
    const session = this.sessions.get(socketId);
    if (!session) return;
    this.sessions.delete(socketId);

    await this.quietly(session.code, (room) => {
      const player = room.players.find((entry) => entry.id === session.playerId);
      if (player) {
        this.clearTimers(room.code, player);
        // Quitter en cours de partie laisse un robot terminer la grille : la
        // partie des autres n'a pas à s'arrêter.
        if (room.status === 'playing') player.standIn = true;
        else room.players = room.players.filter((entry) => entry !== player);
        player.socketId = null;
        player.token = randomUUID();
      }
      if (room.status === 'lobby') this.reseat(room);
      this.handOverHost(room);
      this.armTurn(room);
      this.broadcast(room, []);
      this.scheduleEmptyCheck(room);
    });
  }

  // ── diffusion ──────────────────────────────────────────────────────────

  /**
   * Envoie l'état à chaque siège.
   *
   * Chacun reçoit `viewFor(state, seat)` : au Yams rien n'est secret, mais la
   * vue porte `preview` et `writable`, qui dépendent du destinataire.
   *
   * L'envoi est différé jusqu'à l'écriture de la table — voir `mutate`.
   */
  private broadcast(room: Room, events: GameEvent[]): void {
    const messages = this.syncMessages(room, events);
    this.outbox.push(() => {
      this.deliver(messages);
    });
  }

  /** Ce que chaque siège connecté doit recevoir, calculé sur l'état courant. */
  private syncMessages(
    room: Room,
    events: GameEvent[],
  ): { socketId: string; payload: SyncPayload }[] {
    const serverNow = Date.now();
    const view = this.roomView(room);
    return room.players
      .filter((player): player is ServerPlayer & { socketId: string } => player.socketId !== null)
      .map((player) => ({
        socketId: player.socketId,
        payload: {
          room: view,
          game: room.game ? viewFor(room.game, player.seat) : null,
          events,
          serverNow,
        } satisfies SyncPayload,
      }));
  }

  private deliver(messages: { socketId: string; payload: SyncPayload }[]): void {
    for (const message of messages) {
      this.emitter.toSocket(message.socketId, 'sync', message.payload);
    }
  }

  private notice(room: Room, message: string, tone: 'info' | 'error'): void {
    const code = room.code;
    this.outbox.push(() => {
      this.emitter.toRoom(code, 'notice', { message, tone });
    });
  }

  private roomView(room: Room): RoomView {
    const players: PlayerInfo[] = room.players.map((player) => ({
      id: player.id,
      name: player.name,
      seat: player.seat,
      connected: player.socketId !== null || player.isBot,
      isHost: player.id === room.hostId,
      isBot: player.isBot,
      standIn: player.standIn,
      disconnectedUntil: player.disconnectedUntil,
    }));
    const active = room.players.find((player) => player.turnDeadline !== null);
    return {
      code: room.code,
      status: room.status,
      options: room.options,
      hostId: room.hostId,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      players,
      reconnectGraceMs: DISCONNECT_GRACE_MS,
      deadlines: room.players.map((player) => player.turnDeadline),
      deadlineDurationMs: active ? turnBudgetMs(room.options) : null,
    };
  }

  // ── utilitaires ────────────────────────────────────────────────────────

  private newPlayer(
    name: string,
    seat: number,
    socketId: string | null,
    isBot: boolean,
  ): ServerPlayer {
    return {
      id: randomUUID(),
      token: randomUUID(),
      name,
      seat,
      socketId,
      isBot,
      standIn: false,
      disconnectedUntil: null,
      turnDeadline: null,
      missedTurns: 0,
    };
  }

  /** Le plus petit siège libre, pour ne jamais poser deux joueurs au même. */
  private freeSeat(room: Room): number {
    const taken = new Set(room.players.map((player) => player.seat));
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) if (!taken.has(seat)) return seat;
    throw new RoomError('La table est complète');
  }

  /**
   * Recale les sièges sur `0..n-1`.
   *
   * Le moteur déduit tout du numéro de siège : un trou dans la numérotation le
   * ferait sortir de son domaine. On ne recale donc qu'au salon, jamais en
   * cours de partie où les sièges sont figés.
   */
  private reseat(room: Room): void {
    if (room.status !== 'lobby') return;
    room.players
      .slice()
      .sort((a, b) => a.seat - b.seat)
      .forEach((player, index) => {
        player.seat = index;
      });
  }

  private handOverHost(room: Room): void {
    if (room.players.some((player) => player.id === room.hostId)) return;
    const heir = room.players.find((player) => !player.isBot) ?? room.players[0];
    if (heir) room.hostId = heir.id;
  }

  /** Éteint les minuteries de tour, sans toucher à l'échéance retenue. */
  private clearTurnTimer(code: string, player: ServerPlayer): void {
    this.timers.clear(`${code}:${player.id}:turn`);
    this.timers.clear(`${code}:${player.id}:bot`);
  }

  private clearTimers(code: string, player: ServerPlayer): void {
    this.clearTurnTimer(code, player);
    this.timers.clear(`${code}:${player.id}:grace`);
    player.turnDeadline = null;
  }

  private requireHost(room: Room, player: ServerPlayer): void {
    if (player.id !== room.hostId) throw new RoomError('Seul l’hôte peut faire cela');
  }

  private requireLobby(room: Room): void {
    if (room.status !== 'lobby') throw new RoomError('La partie a déjà commencé');
  }

  private async freshCode(): Promise<string> {
    if ((await this.store.count()) >= MAX_ROOMS) throw new RoomError('Trop de tables ouvertes');
    for (let attempt = 0; attempt < 200; attempt += 1) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i += 1) {
        code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)] ?? 'A';
      }
      if (!(await this.store.has(code))) return code;
    }
    throw new RoomError('Impossible de tirer un code libre');
  }

  /**
   * Bride les rafales de création.
   *
   * L'horodatage n'est enregistré qu'APRÈS le contrôle : un refus ne doit pas
   * consommer le quota, sans quoi une erreur de client bloque un foyer entier.
   */
  private async throttleCreation(origin: string): Promise<void> {
    const now = Date.now();
    const recent = (this.creations.get(origin) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
    if (recent.length >= MAX_ROOMS_PER_ORIGIN_PER_MINUTE) {
      throw new RoomError('Trop de tables créées, patientez une minute');
    }
    const held = await this.store.countByOrigin(origin);
    if (held >= MAX_ROOMS_PER_ORIGIN) throw new RoomError('Trop de tables ouvertes depuis ici');
    this.creations.set(origin, recent);
  }

  private throttleJoin(origin: string): void {
    const now = Date.now();
    const recent = (this.joins.get(origin) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
    if (recent.length >= MAX_JOINS_PER_ORIGIN_PER_MINUTE) {
      throw new RoomError('Trop de tentatives, patientez une minute');
    }
    // Enregistré avant la recherche : sonder des codes au hasard doit coûter.
    this.joins.set(origin, [...recent, now]);
  }

  private scheduleEmptyCheck(room: Room): void {
    this.cancelEmptyTimer(room.code);
    const humans = room.players.filter((player) => !player.isBot && player.socketId !== null);
    if (humans.length > 0) return;
    const code = room.code;
    this.timers.arm(`${code}:empty`, () => void this.dropIfEmpty(code), EMPTY_ROOM_TTL_MS);
  }

  private async dropIfEmpty(code: string): Promise<void> {
    const entry = await this.store.load(code);
    if (!entry) return;
    const still = entry.room.players.filter(
      (player) => !player.isBot && player.socketId !== null,
    );
    if (still.length > 0) return;
    this.timers.clearWhere(`${code}:`);
    await this.store.remove(code);
  }

  private cancelEmptyTimer(code: string): void {
    this.timers.clear(`${code}:empty`);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [origin, stamps] of this.creations) {
      const recent = stamps.filter((at) => now - at < RATE_WINDOW_MS);
      if (recent.length === 0) this.creations.delete(origin);
      else this.creations.set(origin, recent);
    }
    for (const [origin, stamps] of this.joins) {
      const recent = stamps.filter((at) => now - at < RATE_WINDOW_MS);
      if (recent.length === 0) this.joins.delete(origin);
      else this.joins.set(origin, recent);
    }
  }

  /** Pour les tests : l'état interne d'une table. */
  async peek(code: string): Promise<Room | undefined> {
    const entry = await this.store.load(code);
    return entry?.room;
  }
}
