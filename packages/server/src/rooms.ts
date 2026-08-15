/**
 * Gestion des tables en mémoire.
 *
 * Le serveur est l'unique autorité : il détient le `GameState` et c'est lui qui
 * demande au moteur de tirer les dés (R132). Le client n'envoie jamais de
 * valeurs, seulement des intentions — quels dés garder, quelle case remplir.
 *
 * Rien ici ne réimplémente une règle. La légalité d'un coup, le calcul des
 * cases et la fin de partie appartiennent au moteur ; le serveur ne décide que
 * de ce que le moteur ignore volontairement : qui est assis où, qui règle les
 * options, ce que fait le temps qui passe, et ce qu'on fait d'un joueur parti.
 */

import { randomInt, randomUUID } from 'node:crypto';

import {
  applyAction,
  chooseAction,
  createGame,
  IllegalActionError,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECONNECT_GRACE_MS,
  SLOTS,
  sanitizeOptions,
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
} from '@yamstom/engine';

/* ------------------------------------------------------------------ */
/* Minuteries et garde-fous                                            */
/* ------------------------------------------------------------------ */

/**
 * Temps laissé pour jouer son tour.
 *
 * Un tour de Yams, c'est jusqu'à trois lancers et un choix de case : 45 s est
 * confortable sans faire attendre les cinq autres joueurs.
 */
export const TURN_TIMEOUT_MS = 45_000;

/** Délai de reconnexion avant qu'un robot ne prenne le relais. */
export const DISCONNECT_GRACE_MS = RECONNECT_GRACE_MS;

/** Une table que plus personne ne regarde est recyclée. */
export const EMPTY_ROOM_TTL_MS = 15 * 60_000;

const MAX_ROOMS = 500;
const MAX_ROOMS_PER_ORIGIN = 20;
const MAX_ROOMS_PER_ORIGIN_PER_MINUTE = 30;
const MAX_JOINS_PER_ORIGIN_PER_MINUTE = 60;
const RATE_WINDOW_MS = 60_000;

const DEFAULT_BOT_DELAY_MS = 650;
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

function botDelayMs(): number {
  const raw = Number(process.env.YAMSTOM_BOT_DELAY_MS);
  const base = Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_BOT_DELAY_MS;
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

/** Minuterie qui ne maintient pas le processus en vie à elle seule. */
function later(run: () => void, delay: number): NodeJS.Timeout {
  const timer = setTimeout(run, delay);
  timer.unref?.();
  return timer;
}

/* ------------------------------------------------------------------ */
/* Modèle interne                                                      */
/* ------------------------------------------------------------------ */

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
  graceTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
  turnDeadline: number | null;
  botTimer: NodeJS.Timeout | null;
}

interface Room {
  code: string;
  status: RoomStatus;
  options: RoomOptions;
  hostId: string;
  players: ServerPlayer[];
  game: GameState | null;
  origin: string;
  emptyTimer: NodeJS.Timeout | null;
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
  private readonly rooms = new Map<string, Room>();
  private readonly sessions = new Map<string, { code: string; playerId: string }>();
  private readonly creations = new Map<string, number[]>();
  private readonly joins = new Map<string, number[]>();

  constructor(private readonly emitter: Emitter) {
    setInterval(() => this.sweep(), RATE_WINDOW_MS).unref();
  }

  // ── salon ──────────────────────────────────────────────────────────────

  create(socketId: string, origin: string, name: unknown, options: unknown): JoinResult {
    const clean = sanitizeName(name);
    this.throttleCreation(origin);

    const code = this.freshCode();
    const player = this.newPlayer(clean, 0, socketId, false);
    const room: Room = {
      code,
      status: 'lobby',
      options: sanitizeOptions(options),
      hostId: player.id,
      players: [player],
      game: null,
      origin,
      emptyTimer: null,
    };
    this.rooms.set(code, room);
    this.sessions.set(socketId, { code, playerId: player.id });
    this.creations.set(origin, [...(this.creations.get(origin) ?? []), Date.now()]);
    this.broadcast(room, []);
    return { code, playerId: player.id, token: player.token };
  }

  join(socketId: string, origin: string, rawCode: unknown, name: unknown, token: unknown): JoinResult {
    this.throttleJoin(origin);
    const code = sanitizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) throw new RoomError('Aucune table avec ce code');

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
    this.cancelEmptyTimer(room);
    this.broadcast(room, []);
    return { code, playerId: player.id, token: player.token };
  }

  addBot(socketId: string): void {
    const { room, player } = this.requireSession(socketId);
    this.requireHost(room, player);
    this.requireLobby(room);
    if (room.players.length >= MAX_PLAYERS) throw new RoomError('La table est complète');

    const taken = new Set(room.players.map((entry) => entry.name));
    const name = BOT_NAMES.find((candidate) => !taken.has(candidate)) ?? 'Robot';
    room.players.push(this.newPlayer(name, this.freeSeat(room), null, true));
    this.broadcast(room, []);
  }

  removeBot(socketId: string, seat: unknown): void {
    const { room, player } = this.requireSession(socketId);
    this.requireHost(room, player);
    this.requireLobby(room);
    const target = room.players.find((entry) => entry.seat === seat && entry.isBot);
    if (!target) throw new RoomError('Aucun robot à cette place');
    this.clearTimers(target);
    room.players = room.players.filter((entry) => entry !== target);
    this.reseat(room);
    this.broadcast(room, []);
  }

  setOptions(socketId: string, options: unknown): void {
    const { room, player } = this.requireSession(socketId);
    this.requireHost(room, player);
    this.requireLobby(room);
    room.options = sanitizeOptions(options);
    this.broadcast(room, []);
  }

  start(socketId: string): void {
    const { room, player } = this.requireSession(socketId);
    this.requireHost(room, player);
    this.requireLobby(room);
    if (room.players.length < MIN_PLAYERS) {
      throw new RoomError(`Il faut au moins ${String(MIN_PLAYERS)} joueurs`);
    }
    this.reseat(room);
    const { state, events } = createGame(
      { playerCount: room.players.length, options: room.options },
      rng,
    );
    room.game = state;
    room.status = 'playing';
    this.broadcast(room, events);
    this.armTurn(room);
  }

  rematch(socketId: string): void {
    const { room, player } = this.requireSession(socketId);
    this.requireHost(room, player);
    if (room.status !== 'finished') throw new RoomError('La partie n’est pas terminée');
    room.game = null;
    room.status = 'lobby';
    for (const entry of room.players) this.clearTimers(entry);
    this.broadcast(room, []);
  }

  // ── jeu ────────────────────────────────────────────────────────────────

  roll(socketId: string, keep: unknown): void {
    const clean = sanitizeKeep(keep);
    const { room, player } = this.requireSession(socketId);
    this.runAction(room, player.seat, { type: 'roll', keep: clean });
  }

  score(socketId: string, slot: unknown): void {
    const clean = sanitizeSlot(slot);
    const { room, player } = this.requireSession(socketId);
    this.runAction(room, player.seat, { type: 'score', slot: clean });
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
    this.broadcast(room, events);
    if (room.status === 'playing') this.armTurn(room);
    else for (const player of room.players) this.clearTimers(player);
  }

  // ── temps ──────────────────────────────────────────────────────────────

  /**
   * Arme la minuterie du seul joueur qui a la main, et déclenche le robot si
   * c'en est un.
   *
   * Contrairement aux jeux simultanés de la collection, le Yams n'a qu'un
   * joueur actif : une seule minuterie court à la fois.
   */
  private armTurn(room: Room): void {
    for (const player of room.players) this.clearTurnTimer(player);
    const game = room.game;
    if (!game || room.status !== 'playing') return;

    const active = room.players.find((player) => player.seat === game.current);
    if (!active) return;

    // Table gelée : un humain manque, personne ne joue à sa place tant que le
    // délai de reconnexion court.
    if (room.players.some((player) => player.disconnectedUntil !== null && !player.standIn)) return;

    if (active.isBot || active.standIn) {
      active.botTimer = later(() => this.playBot(room, active), botDelayMs());
      return;
    }
    active.turnDeadline = Date.now() + TURN_TIMEOUT_MS;
    active.turnTimer = later(() => this.onTurnTimeout(room, active), TURN_TIMEOUT_MS);
  }

  /**
   * Le tour expire.
   *
   * Le moteur joue le tour à la place du joueur : il lance si besoin, puis
   * inscrit la meilleure case possible. On ne barre pas au hasard — perdre ses
   * relances est déjà la sanction.
   */
  private onTurnTimeout(room: Room, player: ServerPlayer): void {
    if (!room.game || room.status !== 'playing' || room.game.current !== player.seat) return;
    const step = timeoutTurn(room.game, rng);
    room.game = step.state;
    this.notice(room, `${player.name} n’a pas joué à temps`, 'info');
    this.afterStep(room, step.events);
  }

  /** Un robot joue une action, puis se relance jusqu'à rendre la main. */
  private playBot(room: Room, player: ServerPlayer): void {
    if (!room.game || room.status !== 'playing' || room.game.current !== player.seat) return;
    const view = viewFor(room.game, player.seat);
    const step = applyAction(room.game, chooseAction(view), rng, player.seat);
    room.game = step.state;
    this.afterStep(room, step.events);
  }

  // ── présence ───────────────────────────────────────────────────────────

  private reattach(room: Room, player: ServerPlayer, socketId: string): void {
    if (player.socketId !== null) this.sessions.delete(player.socketId);
    player.socketId = socketId;
    player.disconnectedUntil = null;
    player.standIn = false;
    if (player.graceTimer) clearTimeout(player.graceTimer);
    player.graceTimer = null;
    this.sessions.set(socketId, { code: room.code, playerId: player.id });
    this.cancelEmptyTimer(room);
    this.broadcast(room, []);
    this.armTurn(room);
  }

  disconnect(socketId: string): void {
    const session = this.sessions.get(socketId);
    if (!session) return;
    this.sessions.delete(socketId);
    const room = this.rooms.get(session.code);
    if (!room) return;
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
      player.graceTimer = later(() => this.standIn(room, player), DISCONNECT_GRACE_MS);
    }
    this.armTurn(room);
    this.broadcast(room, []);
    this.scheduleEmptyCheck(room);
  }

  /**
   * Un robot prend le relais d'un joueur absent.
   *
   * Le Yams n'a aucune information cachée : confier une grille à un robot ne
   * révèle rien à personne, contrairement aux jeux à secret de la collection.
   * La partie peut donc continuer plutôt que de rester bloquée.
   */
  private standIn(room: Room, player: ServerPlayer): void {
    if (player.socketId !== null) return;
    player.standIn = true;
    player.disconnectedUntil = null;
    player.graceTimer = null;
    this.notice(room, `${player.name} est absent : un robot joue à sa place`, 'info');
    this.broadcast(room, []);
    this.armTurn(room);
  }

  leave(socketId: string): void {
    const session = this.sessions.get(socketId);
    if (!session) return;
    const room = this.rooms.get(session.code);
    if (!room) return;
    const player = room.players.find((entry) => entry.id === session.playerId);
    if (player) {
      this.clearTimers(player);
      // Quitter en cours de partie laisse un robot terminer la grille : la
      // partie des autres n'a pas à s'arrêter.
      if (room.status === 'playing') player.standIn = true;
      else room.players = room.players.filter((entry) => entry !== player);
      player.socketId = null;
      player.token = randomUUID();
    }
    this.sessions.delete(socketId);
    if (room.status === 'lobby') this.reseat(room);
    this.handOverHost(room);
    this.broadcast(room, []);
    this.armTurn(room);
    this.scheduleEmptyCheck(room);
  }

  // ── diffusion ──────────────────────────────────────────────────────────

  /**
   * Envoie l'état à chaque siège.
   *
   * Chacun reçoit `viewFor(state, seat)` : au Yams rien n'est secret, mais la
   * vue porte `preview` et `writable`, qui dépendent du destinataire.
   */
  private broadcast(room: Room, events: GameEvent[]): void {
    const serverNow = Date.now();
    const view = this.roomView(room);
    for (const player of room.players) {
      if (player.socketId === null) continue;
      const payload: SyncPayload = {
        room: view,
        game: room.game ? viewFor(room.game, player.seat) : null,
        events,
        serverNow,
      };
      this.emitter.toSocket(player.socketId, 'sync', payload);
    }
  }

  private notice(room: Room, message: string, tone: 'info' | 'error'): void {
    this.emitter.toRoom(room.code, 'notice', { message, tone });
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
      deadlineDurationMs: active ? TURN_TIMEOUT_MS : null,
    };
  }

  // ── utilitaires ────────────────────────────────────────────────────────

  private newPlayer(name: string, seat: number, socketId: string | null, isBot: boolean): ServerPlayer {
    return {
      id: randomUUID(),
      token: randomUUID(),
      name,
      seat,
      socketId,
      isBot,
      standIn: false,
      disconnectedUntil: null,
      graceTimer: null,
      turnTimer: null,
      turnDeadline: null,
      botTimer: null,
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

  private clearTurnTimer(player: ServerPlayer): void {
    if (player.turnTimer) clearTimeout(player.turnTimer);
    player.turnTimer = null;
    player.turnDeadline = null;
    if (player.botTimer) clearTimeout(player.botTimer);
    player.botTimer = null;
  }

  private clearTimers(player: ServerPlayer): void {
    this.clearTurnTimer(player);
    if (player.graceTimer) clearTimeout(player.graceTimer);
    player.graceTimer = null;
  }

  private requireSession(socketId: string): { room: Room; player: ServerPlayer } {
    const session = this.sessions.get(socketId);
    if (!session) throw new RoomError('Vous n’êtes à aucune table');
    const room = this.rooms.get(session.code);
    if (!room) throw new RoomError('Cette table n’existe plus');
    const player = room.players.find((entry) => entry.id === session.playerId);
    if (!player) throw new RoomError('Vous n’êtes plus à cette table');
    return { room, player };
  }

  private requireHost(room: Room, player: ServerPlayer): void {
    if (player.id !== room.hostId) throw new RoomError('Seul l’hôte peut faire cela');
  }

  private requireLobby(room: Room): void {
    if (room.status !== 'lobby') throw new RoomError('La partie a déjà commencé');
  }

  private freshCode(): string {
    if (this.rooms.size >= MAX_ROOMS) throw new RoomError('Trop de tables ouvertes');
    for (let attempt = 0; attempt < 200; attempt += 1) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i += 1) {
        code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)] ?? 'A';
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new RoomError('Impossible de tirer un code libre');
  }

  /**
   * Bride les rafales de création.
   *
   * L'horodatage n'est enregistré qu'APRÈS le contrôle : un refus ne doit pas
   * consommer le quota, sans quoi une erreur de client bloque un foyer entier.
   */
  private throttleCreation(origin: string): void {
    const now = Date.now();
    const recent = (this.creations.get(origin) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
    if (recent.length >= MAX_ROOMS_PER_ORIGIN_PER_MINUTE) {
      throw new RoomError('Trop de tables créées, patientez une minute');
    }
    const held = [...this.rooms.values()].filter((room) => room.origin === origin).length;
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
    this.cancelEmptyTimer(room);
    const humans = room.players.filter((player) => !player.isBot && player.socketId !== null);
    if (humans.length > 0) return;
    room.emptyTimer = later(() => {
      const still = room.players.filter((player) => !player.isBot && player.socketId !== null);
      if (still.length === 0) {
        for (const player of room.players) this.clearTimers(player);
        this.rooms.delete(room.code);
      }
    }, EMPTY_ROOM_TTL_MS);
  }

  private cancelEmptyTimer(room: Room): void {
    if (room.emptyTimer) clearTimeout(room.emptyTimer);
    room.emptyTimer = null;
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
  peek(code: string): Room | undefined {
    return this.rooms.get(code);
  }
}
