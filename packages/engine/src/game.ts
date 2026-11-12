/**
 * La machine à états d'une partie.
 *
 * Une règle de conception traverse tout ce fichier : `applyAction` ne modifie
 * jamais l'état reçu (R130). Elle en construit un nouveau. Les tests gèlent
 * l'état d'entrée pour le vérifier, et le serveur peut donc garder l'ancien
 * sans crainte.
 */

import { scoreFor, isYams } from './score.js';
import {
  DEFAULT_OPTIONS,
  bestSlotFor,
  contextFor,
  hasUpperBonus,
  isPlayableSlot,
  isSheetComplete,
  nextSeat,
  playerAt,
  slotsFor,
  totalsOf,
  turnsFor,
  winnersOf,
  writableSlots,
  yamsScored,
  TEMPS_PAR_TOUR,
} from './rules.js';
import {
  DICE_COUNT,
  EXTRA_YAMS_POINTS,
  IllegalActionError,
  MAX_ROLLS,
  SLOTS,
  UPPER_BONUS_POINTS,
  type Action,
  type GameEvent,
  type GameState,
  type GameStep,
  type PlayerState,
  type Rng,
  type RoomOptions,
  type Slot,
} from './types.js';

export { DEFAULT_OPTIONS, turnsFor, slotsFor };

/**
 * Normalise des options venues du réseau.
 *
 * Tout ce qui n'est pas un booléen franc retombe sur le défaut : une option
 * mal formée ne doit jamais faire échouer la création d'une table.
 */
export function sanitizeOptions(raw: unknown): RoomOptions {
  const source: Record<string, unknown> =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const read = (key: keyof RoomOptions): boolean =>
    typeof source[key] === 'boolean' ? (source[key] as boolean) : (DEFAULT_OPTIONS[key] as boolean);

  /**
   * La durée du tour, prise dans la liste ou rejetée.
   *
   * On n'accepte pas n'importe quel nombre : une valeur libre venue du réseau
   * ouvrirait la porte à un tour d'un millième de seconde, où personne ne joue
   * jamais et où le serveur inscrit tout à la place de tout le monde.
   */
  const temps =
    typeof source.tempsParTour === 'number' &&
    TEMPS_PAR_TOUR.includes(source.tempsParTour)
      ? source.tempsParTour
      : DEFAULT_OPTIONS.tempsParTour;

  return {
    bonusSuperieur: read('bonusSuperieur'),
    yamsJoker: read('yamsJoker'),
    grilleRapide: read('grilleRapide'),
    ordreLibre: read('ordreLibre'),
    brelanCarreFrancais: read('brelanCarreFrancais'),
    yamsSec: read('yamsSec'),
    mulligan: read('mulligan'),
    departageEgalites: read('departageEgalites'),
    tempsParTour: temps,
  };
}

function emptyPlayer(options: RoomOptions): PlayerState {
  return {
    sheet: {},
    yamsCount: 0,
    // Un seul quatrième lancer par partie, et seulement si l'option est active.
    mulligans: options.mulligan ? 1 : 0,
    extraYams: 0,
    upperBonus: false,
  };
}

export interface CreateOptions {
  playerCount: number;
  options?: unknown;
  /**
   * Le siège qui ouvre la partie (0 par défaut). Le serveur le tire au sort à
   * la première partie, puis le fait tourner à chaque revanche : l'hôte
   * n'a pas à commencer à chaque fois.
   */
  firstSeat?: number;
}

/** Une partie neuve, plus l'évènement d'ouverture du premier tour (R139a). */
export function createGame(
  { playerCount, options, firstSeat = 0 }: CreateOptions,
  _rng?: Rng,
): GameStep {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 6) {
    throw new RangeError('Une partie de Yams se joue de 2 à 6 joueurs');
  }
  if (!Number.isInteger(firstSeat) || firstSeat < 0 || firstSeat >= playerCount) {
    throw new RangeError('Le premier joueur doit être assis à la table');
  }
  const clean = sanitizeOptions(options);
  const state: GameState = {
    options: clean,
    players: Array.from({ length: playerCount }, () => emptyPlayer(clean)),
    current: firstSeat,
    first: firstSeat,
    turn: 1,
    dice: [],
    rolls: 0,
    over: false,
  };
  return { state, events: [{ type: 'turn-started', seat: firstSeat, turn: 1 }] };
}

function requireLive(state: GameState): void {
  if (state.over) throw new IllegalActionError('game-over', 'La partie est terminée');
}

function requireActor(state: GameState, actor: number | undefined): void {
  if (actor !== undefined && actor !== state.current) {
    throw new IllegalActionError('not-your-turn', "Ce n'est pas votre tour");
  }
}

/** Le masque de conservation, validé (R22, R142, R147). */
function readKeep(action: Extract<Action, { type: 'roll' }>, rolls: number): boolean[] {
  const { keep } = action;
  if (!Array.isArray(keep) || keep.length !== DICE_COUNT) {
    throw new IllegalActionError('bad-keep', 'Le masque de conservation doit porter cinq entrées');
  }
  if (!keep.every((flag) => typeof flag === 'boolean')) {
    throw new IllegalActionError('bad-keep', 'Le masque ne doit contenir que des booléens');
  }
  const mask = [...keep];
  if (rolls === 0 && mask.some((flag) => flag)) {
    throw new IllegalActionError(
      'keep-on-first-roll',
      "Rien à garder : le premier lancer part de zéro",
    );
  }
  return mask;
}

/** Relance les dés non conservés, en gardant leur position (R23, R25). */
function rollDice(dice: readonly number[], keep: readonly boolean[], rng: Rng): number[] {
  const next: number[] = [];
  for (let i = 0; i < DICE_COUNT; i += 1) {
    const kept = keep[i] === true;
    const previous = dice[i];
    next.push(kept && previous !== undefined ? previous : rng.nextInt(6) + 1);
  }
  return next;
}

function applyRoll(state: GameState, action: Extract<Action, { type: 'roll' }>, rng: Rng): GameStep {
  const player = playerAt(state.players, state.current);
  // Le jeton de relance n'est consommé qu'au moment où il sert vraiment.
  const usesMulligan = state.rolls >= MAX_ROLLS && player.mulligans > 0;
  if (state.rolls >= MAX_ROLLS && !usesMulligan) {
    throw new IllegalActionError('no-rolls-left', 'Plus de lancer disponible pour ce tour');
  }
  const keep = readKeep(action, state.rolls);
  const dice = rollDice(state.dice, keep, rng);
  const rollIndex = state.rolls + 1;

  const players = usesMulligan
    ? state.players.map((entry, index) =>
        index === state.current ? { ...entry, mulligans: entry.mulligans - 1 } : entry,
      )
    : state.players;

  // Les tableaux de l'évènement sont des copies : partager la référence de
  // l'état laisserait un consommateur corrompre la partie en la lisant.
  return {
    state: { ...state, players, dice, rolls: rollIndex },
    events: [
      { type: 'dice-rolled', seat: state.current, dice: [...dice], kept: [...keep], rollIndex },
    ],
  };
}

function requireWritable(state: GameState, slot: Slot): void {
  const player = playerAt(state.players, state.current);
  if (!SLOTS.includes(slot)) {
    throw new IllegalActionError('unknown-slot', 'Case inconnue');
  }
  if (!isPlayableSlot(slot, state.options)) {
    throw new IllegalActionError('unknown-slot', "Cette case n'existe pas en grille courte");
  }
  if (player.sheet[slot] !== undefined) {
    throw new IllegalActionError('slot-taken', 'Cette case est déjà remplie');
  }
  if (!writableSlots(player.sheet, state.options).includes(slot)) {
    throw new IllegalActionError(
      'out-of-order',
      "L'inscription se fait dans l'ordre : ce n'est pas la prochaine case",
    );
  }
}

function applyScore(state: GameState, slot: Slot): GameStep {
  if (state.rolls === 0) {
    throw new IllegalActionError('no-dice', "Il faut lancer les dés avant d'inscrire");
  }
  requireWritable(state, slot);

  const seat = state.current;
  const player = playerAt(state.players, seat);
  const { dice, options } = state;
  const ctx = contextFor(player.sheet, dice, options, state.rolls);
  const points = scoreFor(dice, slot, options, ctx);

  const sheet = { ...player.sheet, [slot]: points };
  const events: GameEvent[] = [{ type: 'slot-scored', seat, slot, points, dice: [...dice] }];

  // Le bonus récompense le Yams, pas la case : il tombe même sur une case
  // barrée à zéro, y compris en partie haute (R113g).
  const extra = options.yamsJoker && isYams(dice) && yamsScored(player.sheet) ? 1 : 0;
  if (extra === 1) {
    events.push({ type: 'yams-bonus', seat, points: EXTRA_YAMS_POINTS });
  }

  // Acquis dès le franchissement du seuil, pas en fin de partie : la somme de
  // la partie haute ne peut que croître (R58).
  const upperBonus = player.upperBonus || hasUpperBonus(sheet, options);
  if (upperBonus && !player.upperBonus) {
    events.push({ type: 'bonus-earned', seat, points: UPPER_BONUS_POINTS });
  }

  const updated: PlayerState = {
    ...player,
    sheet,
    yamsCount: player.yamsCount + (isYams(dice) ? 1 : 0),
    extraYams: player.extraYams + extra,
    upperBonus,
  };
  const players = state.players.map((entry, index) => (index === seat ? updated : entry));

  const done = players.every((entry) => isSheetComplete(entry.sheet, options));
  if (done) {
    events.push({
      type: 'game-over',
      winners: winnersOf(players, options),
      totals: totalsOf(players, options),
    });
    return {
      state: { ...state, players, dice: [], rolls: 0, over: true },
      events,
    };
  }

  const { seat: next, wrapped } = nextSeat(seat, players.length, state.first ?? 0);
  const turn = wrapped ? state.turn + 1 : state.turn;
  events.push({ type: 'turn-started', seat: next, turn });

  return {
    state: { ...state, players, current: next, turn, dice: [], rolls: 0 },
    events,
  };
}

/**
 * Applique une action et rend un nouvel état.
 *
 * `actor` est facultatif pour permettre le rejeu d'un journal, mais le serveur
 * le passe toujours : c'est lui qui fait respecter « chacun son tour » (R131).
 */
export function applyAction(
  state: GameState,
  action: Action,
  rng: Rng,
  actor?: number,
): GameStep {
  requireLive(state);
  requireActor(state, actor);

  switch (action.type) {
    case 'roll':
      return applyRoll(state, action, rng);
    case 'score':
      return applyScore(state, action.slot);
    default:
      // Un type d'action inconnu n'est pas une case inconnue : le distinguer
      // évite de faire chercher au client une erreur de grille inexistante.
      throw new IllegalActionError('unknown-action', 'Action inconnue');
  }
}

/**
 * Joue d'office le tour d'un joueur qui n'a pas répondu à temps (R151).
 *
 * On ne saute pas le tour : la règle veut qu'une case soit remplie à chaque
 * tour. On lance si nécessaire, puis on inscrit la meilleure case possible.
 * Punir davantage un joueur déjà pénalisé par la perte de ses relances n'aurait
 * pas de sens.
 */
export function timeoutTurn(state: GameState, rng: Rng): GameStep {
  requireLive(state);
  const seat = state.current;
  const events: GameEvent[] = [];

  let current = state;
  if (current.rolls === 0) {
    const rolled = applyRoll(current, { type: 'roll', keep: new Array<boolean>(DICE_COUNT).fill(false) }, rng);
    current = rolled.state;
    events.push(...rolled.events);
  }

  events.push({ type: 'turn-passed', seat, reason: 'timeout' });

  const player = playerAt(current.players, seat);
  const slot = bestSlotFor(player.sheet, current.dice, current.options, current.rolls);
  const scored = applyScore(current, slot);

  return { state: scored.state, events: [...events, ...scored.events] };
}
