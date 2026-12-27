/**
 * État client.
 *
 * Deux vérités cohabitent ici, et il faut les distinguer pour comprendre le
 * reste : `game` est l'état du serveur, immédiatement à jour, seul autorisé à
 * décider ce qui est jouable ; `shownDice` et `shownSheets` sont ce qu'on
 * *voit*, qui traîne derrière le temps des animations. C'est la file
 * (`queue.ts`) qui rapproche l'un de l'autre, battement par battement, et qui
 * les recale à la fin de chaque lot.
 *
 * Aucun composant ne doit dessiner les dés depuis `game.dice` : il verrait la
 * valeur avant que le dé ne se pose. On passe par `shownDice`. En revanche,
 * `game.writable`, `game.preview` et `game.myTurn` se lisent toujours en
 * direct : ce sont des droits et des faits arithmétiques, pas une mise en
 * scène, et les retarder rendrait l'écran menteur.
 */

import { create } from 'zustand';

import {
  bestSlotFor,
  FACE_OF,
  UPPER_BONUS_THRESHOLD,
  UPPER_SLOTS,
  type Combo,
  type GameEvent,
  type GameView,
  type RoomView,
  type Sheet,
  type Slot,
  type SyncPayload,
} from '@yamstom/engine';

import { SLOT_COPY } from '../anim/tokens.js';
import { nextClockOffset } from './clock.js';
import {
  applyTheme,
  loadDiceNumerals,
  loadTheme,
  saveDiceNumerals,
  saveTheme,
  type Theme,
} from './identity.js';
import type { Beat } from './queue.js';
import { enumerate } from './table.js';

export interface Notice {
  id: number;
  message: string;
  tone: 'info' | 'error';
}

/** Ce que la file donne à annoncer, une fois traduit en français. */
export interface Announcement {
  id: number;
  text: string;
  detail: string | null;
  /** Siège concerné, pour teinter la bannière. `null` si la table entière est visée. */
  seat: number | null;
  tone: 'good' | 'bad' | 'neutral';
  /**
   * Vrai si l'annonce mérite une bannière à l'écran.
   *
   * La plupart ne la méritent pas : un chiffre qui s'inscrit dans une case se
   * lit dans la case, et une bannière par inscription ferait soixante-dix-huit
   * interruptions par partie. Elles restent pourtant énoncées à la région
   * vocale, qui, elle, ne voit pas la grille.
   */
  visible: boolean;
}

/** Évènement en cours de mise en scène, tel que la file le sert. */
export interface BeatView {
  /** Change à chaque battement, même à évènement identique : c'est la clé d'animation. */
  id: number;
  event: GameEvent;
}

interface StoreState {
  connected: boolean;
  /** Partie sur un seul téléphone : aucune table en ligne derrière. */
  local: boolean;
  playerId: string | null;
  room: RoomView | null;
  game: GameView | null;

  /** Les dés tels qu'ils sont posés à l'écran. Jamais `game.dice` directement. */
  shownDice: number[];
  /** Masque de conservation du dernier lancer joué à l'écran. */
  shownKept: boolean[];
  /** Siège dont les dés viennent de rouler : la scène prend sa couleur. */
  rollingSeat: number | null;
  /**
   * Numéro de jet, incrémenté à chaque `dice-rolled` mis en scène.
   *
   * C'est la clé d'animation des dés : deux jets consécutifs peuvent donner la
   * même face, et sans ce compteur le second ne relancerait rien.
   */
  rollId: number;
  /** Les grilles telles qu'elles sont écrites à l'écran, par siège. */
  shownSheets: Sheet[];
  /**
   * Le dernier jet dont **tous** les dés se sont posés.
   *
   * Tant qu'il est en retard sur `rollId`, le résultat ne se lit nulle part :
   * ni l'aperçu de la grille, ni les compteurs de face, ni la fête d'une belle
   * main. Ce sont les dés eux-mêmes qui le font avancer, à l'arrêt du dernier
   * (et la table, au pire, à l'échéance que le moteur donne).
   */
  settledRollId: number;
  /** Numéro du lancer montré (1 à 4), qui suit les dés et non le serveur. */
  shownRolls: number;
  /**
   * Un adversaire montre sa garde avant de relancer : ses dés libres montent
   * déjà vers le gobelet. Faux dès que le jet part.
   */
  staging: boolean;
  /** Le jet en cours de pose : quand il se pose, et ce qu'il y aura à fêter. */
  landing: { rollId: number; landsAtMs: number; combo: Combo | null; celebrateMs: number } | null;

  beat: BeatView | null;
  /** Vrai tant que l'affichage n'a pas rattrapé le serveur : on neutralise les actions. */
  syncing: boolean;
  /**
   * Le premier lancer automatique n'est pas parti.
   *
   * Sans dé sur la table, la scène ne montre aucun bouton : c'est ce drapeau
   * qui en fait apparaître un, faute de quoi le tour n'a plus de recours.
   */
  firstRollStuck: boolean;
  /** `serverNow - Date.now()` au moment de l'ancrage. `null` avant le premier `sync`. */
  clockOffset: number | null;

  notices: Notice[];
  announcements: Announcement[];
  /**
   * Le texte de l'unique région `role="status"` de l'application.
   *
   * Alimentée par la file, jamais par le `sync` brut : un lecteur d'écran doit
   * entendre les évènements dans l'ordre où ils se produisent à l'écran, pas
   * les cinq d'un coup au moment où le paquet arrive.
   */
  live: { id: number; text: string } | null;

  /** Préférence locale : chiffres surimprimés sur les dés, en plus des points. */
  diceNumerals: boolean;
  theme: Theme;

  setConnected: (connected: boolean) => void;
  setPlayerId: (playerId: string | null) => void;
  setSyncing: (syncing: boolean) => void;
  setFirstRollStuck: (stuck: boolean) => void;
  setDiceNumerals: (value: boolean) => void;
  setTheme: (theme: Theme) => void;
  pushNotice: (message: string, tone?: 'info' | 'error') => void;
  dismissNotice: (id: number) => void;
  dismissAnnouncement: (id: number) => void;
  applyState: (payload: SyncPayload) => void;
  playBeat: (beat: Beat) => void;
  /** Les dés du jet `rollId` sont tous posés. */
  settleDice: (rollId: number) => void;
  reset: () => void;
}

/** Au-delà, les messages se recouvrent au lieu d'informer. */
const MAX_NOTICES = 3;
const MAX_ANNOUNCEMENTS = 2;

let sequence = 0;
const nextId = (): number => (sequence += 1);

const NO_KEEP: boolean[] = [false, false, false, false, false];

/**
 * Ce que l'écran a le droit d'afficher, après la vérité du serveur.
 *
 * On ne laisse jamais l'affichage *dépasser* la vérité — une revanche vide les
 * grilles et il faut suivre — mais on ne le fait jamais avancer non plus :
 * c'est le battement de clôture qui s'en charge, une fois les évènements joués.
 * Une case affichée dont la valeur ne correspond plus est retirée.
 */
function clampSheets(shown: readonly Sheet[], game: GameView | null): Sheet[] {
  if (game === null) return [];
  return game.players.map((player, seat) => {
    const displayed = shown[seat];
    if (displayed === undefined) return {};
    const kept: Sheet = {};
    for (const [slot, value] of Object.entries(displayed)) {
      if (player.sheet[slot as Slot] === value) kept[slot as Slot] = value;
    }
    return kept;
  });
}

export const useStore = create<StoreState>((set) => ({
  connected: false,
  local: false,
  playerId: null,
  room: null,
  game: null,

  shownDice: [],
  shownKept: [...NO_KEEP],
  rollingSeat: null,
  rollId: 0,
  shownSheets: [],
  settledRollId: 0,
  shownRolls: 0,
  staging: false,
  landing: null,

  beat: null,
  syncing: false,
  firstRollStuck: false,
  clockOffset: null,

  notices: [],
  announcements: [],
  live: null,

  diceNumerals: loadDiceNumerals(),
  theme: loadTheme(),

  setConnected: (connected) => set({ connected }),
  setPlayerId: (playerId) => set({ playerId }),
  setSyncing: (syncing) => set({ syncing }),
  setFirstRollStuck: (firstRollStuck) => set({ firstRollStuck }),

  setDiceNumerals: (value) => {
    saveDiceNumerals(value);
    set({ diceNumerals: value });
  },

  setTheme: (theme) => {
    saveTheme(theme);
    applyTheme(theme);
    set({ theme });
  },

  // Un joueur qui s'acharne sur une action interdite ne doit pas noyer l'écran :
  // on ignore la répétition immédiate et on ne garde que les derniers messages.
  pushNotice: (message, tone = 'info') =>
    set((state) => {
      const last = state.notices[state.notices.length - 1];
      if (last !== undefined && last.message === message) return state;
      return {
        notices: [...state.notices, { id: nextId(), message, tone }].slice(-MAX_NOTICES),
        live: { id: nextId(), text: message },
      };
    }),

  dismissNotice: (id) =>
    set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) })),

  dismissAnnouncement: (id) =>
    set((state) => ({
      announcements: state.announcements.filter((announcement) => announcement.id !== id),
    })),

  applyState: (payload) =>
    set((state) => ({
      room: payload.room,
      game: payload.game,
      clockOffset: nextClockOffset(state.clockOffset, payload.serverNow, Date.now()),
      shownSheets: clampSheets(state.shownSheets, payload.game),
      ...(payload.game === null
        ? { shownDice: [], shownKept: [...NO_KEEP], rollingSeat: null }
        : {}),
    })),

  playBeat: (beat) =>
    set((state) => {
      // Battement de clôture : l'affichage se recale sur la vérité du serveur.
      // C'est ce qui rend la file auto-réparatrice, sans jamais dériver.
      if (beat.event === null) {
        const game = state.game;
        return {
          shownDice: game === null ? [] : [...game.dice],
          shownSheets: game === null ? [] : game.players.map((player) => ({ ...player.sheet })),
          // La couleur de la scène suit la main : celle du jet montré s'il y en
          // a un, sinon celle de qui a le gobelet.
          rollingSeat: game === null ? null : game.dice.length === 0 ? game.current : state.rollingSeat,
          shownRolls: game === null ? 0 : game.rolls,
          staging: false,
          beat: null,
        };
      }

      const { reveal } = beat;

      // La garde d'un adversaire : seul le masque change, aucun dé ne roule
      // encore, et rien ne s'annonce — le jet qui suit le fera.
      if (beat.stage === 'garde') {
        return {
          shownKept: reveal.kept ?? state.shownKept,
          rollingSeat: reveal.rolling ?? state.rollingSeat,
          staging: true,
        };
      }

      const rolls = reveal.dice !== null && reveal.dice.length > 0;
      const nextRollId = rolls ? state.rollId + 1 : state.rollId;
      const shownSheets = reveal.scored === null ? state.shownSheets : [...state.shownSheets];
      if (reveal.scored !== null) {
        const { seat, slot, points } = reveal.scored;
        shownSheets[seat] = { ...(shownSheets[seat] ?? {}), [slot]: points };
      }

      const announcement = describe(beat.event, state.room, state.game, state.local);

      return {
        shownDice: reveal.dice === null ? state.shownDice : reveal.dice,
        shownKept: reveal.kept === null ? state.shownKept : reveal.kept,
        rollingSeat: reveal.rolling === null ? state.rollingSeat : reveal.rolling,
        rollId: nextRollId,
        // Un tapis vidé (passage de main) n'a rien à poser : il est « posé ».
        settledRollId: reveal.dice !== null && !rolls ? nextRollId : state.settledRollId,
        shownRolls:
          beat.event.type === 'dice-rolled'
            ? beat.event.rollIndex
            : beat.event.type === 'turn-started'
              ? 0
              : state.shownRolls,
        staging: false,
        landing:
          rolls && beat.landing !== undefined
            ? { rollId: nextRollId, ...beat.landing }
            : state.landing,
        shownSheets,
        beat: { id: nextId(), event: beat.event },
        announcements:
          announcement === null || !announcement.visible
            ? state.announcements
            : [...state.announcements, announcement].slice(-MAX_ANNOUNCEMENTS),
        live:
          announcement === null
            ? state.live
            : {
                id: announcement.id,
                text:
                  announcement.detail === null
                    ? announcement.text
                    : `${announcement.text}. ${announcement.detail}`,
              },
      };
    }),

  settleDice: (rollId) =>
    set((state) => (rollId <= state.settledRollId || rollId > state.rollId ? state : { settledRollId: rollId })),

  reset: () =>
    set({
      local: false,
      room: null,
      game: null,
      playerId: null,
      shownDice: [],
      shownKept: [...NO_KEEP],
      rollingSeat: null,
      shownSheets: [],
      settledRollId: 0,
      rollId: 0,
      shownRolls: 0,
      staging: false,
      landing: null,
      beat: null,
      syncing: false,
      firstRollStuck: false,
      announcements: [],
      live: null,
    }),
}));

/* ------------------------------------------------------------------ */
/* Sélecteurs                                                          */
/* ------------------------------------------------------------------ */

/** Le joueur local, tel que la table le décrit. */
export function selectMe(state: { room: RoomView | null; playerId: string | null }) {
  if (state.room === null || state.playerId === null) return undefined;
  const id = state.playerId;
  return state.room.players.find((player) => player.id === id);
}

export function playerAtSeat(room: RoomView | null, seat: number) {
  return room?.players.find((candidate) => candidate.seat === seat);
}

export function nameAtSeat(room: RoomView | null, seat: number): string {
  return playerAtSeat(room, seat)?.name ?? `Siège ${String(seat + 1)}`;
}

/**
 * Échéance d'un siège, dans l'horloge du serveur.
 *
 * Le contrat annonce « l'échéance de chaque siège », mais `rooms.ts` remplit
 * `deadlines` avec `room.players.map(...)`, c'est-à-dire dans l'ordre du
 * *tableau* des joueurs. Ce tableau n'est pas trié par siège : `reseat()`
 * renumérote les sièges sans réordonner le tableau, si bien qu'un départ au
 * salon suffit à faire diverger les deux ordres.
 *
 * On lit donc comme le serveur écrit, en repassant par `players`. Tout le
 * client passe par cette fonction : le jour où le serveur indexera par siège,
 * il n'y aura qu'une ligne à corriger. Voir la note de rendu.
 */
export function deadlineForSeat(room: RoomView | null, seat: number): number | null {
  if (room === null) return null;
  const index = room.players.findIndex((player) => player.seat === seat);
  if (index < 0) return null;
  return room.deadlines[index] ?? null;
}

/** La grille affichable d'un siège : celle de l'écran, pas celle du serveur. */
export function shownSheetOf(shownSheets: readonly Sheet[], seat: number): Sheet {
  return shownSheets[seat] ?? {};
}

/* ------------------------------------------------------------------ */
/* La marche vers les 63                                               */
/* ------------------------------------------------------------------ */

export interface UpperPace {
  /** Somme des cases hautes déjà remplies (R54). */
  total: number;
  /**
   * Avance ou retard sur le rythme, en points.
   *
   * Somme des `(points − 3 × face)` sur les cases hautes remplies. R56 dit que
   * 63 correspond à trois dés de chaque face : trois quatre valent 12, et 12
   * est exactement la part des quatre dans les 63. Un joueur qui inscrit 16 aux
   * quatre est donc à `+4`, un joueur qui en inscrit 8 à `−4`.
   *
   * C'est la règle la plus mal comprise du Yams. Afficher « 41 / 63 » n'apprend
   * rien : le joueur ne sait pas s'il est en avance. Afficher l'écart au rythme
   * le lui dit d'un coup d'œil, et ce n'est pas un conseil — c'est une
   * soustraction que n'importe qui poserait sur le coin de sa feuille.
   */
  pace: number;
  /** Nombre de cases hautes remplies. */
  filled: number;
  /** Nombre de cases hautes encore vides. */
  remaining: number;
  /** Le seuil, pour ne pas le recopier partout. */
  threshold: number;
}

export function upperPace(sheet: Sheet): UpperPace {
  let total = 0;
  let pace = 0;
  let filled = 0;
  for (const slot of UPPER_SLOTS) {
    const value = sheet[slot];
    if (value === undefined) continue;
    total += value;
    pace += value - 3 * FACE_OF[slot];
    filled += 1;
  }
  return {
    total,
    pace,
    filled,
    remaining: UPPER_SLOTS.length - filled,
    threshold: UPPER_BONUS_THRESHOLD,
  };
}

/** L'écart au rythme, en français. Un fait, jamais une recommandation. */
export function formatPace(pace: UpperPace): string {
  if (pace.filled === 0) return 'rien d’inscrit en haut';
  if (pace.pace > 0) return `+${String(pace.pace)} d’avance`;
  if (pace.pace === 0) return 'pile au rythme';
  return `${String(pace.pace)}, le bonus s’éloigne`;
}

/* ------------------------------------------------------------------ */
/* Le tour d'office                                                    */
/* ------------------------------------------------------------------ */

/**
 * La case que le tour joué d'office remplirait, si la minuterie expirait.
 *
 * Ce n'est pas un conseil et ce n'est pas le coup du robot : c'est
 * `bestSlotFor`, la fonction que le **moteur** appliquera lui-même à
 * l'expiration (R151), et dont le résultat est déterministe et public. La
 * cacher jusqu'à l'expiration serait déloyal — le joueur découvrirait une case
 * remplie sans comprendre laquelle ni pourquoi.
 *
 * On ne l'affiche que sous trois secondes (`URGENT_MS`). Avant cela, la
 * montrer reviendrait à désigner un coup pendant toute la durée du tour, ce
 * que cet écran s'interdit.
 *
 * Rend `null` quand la question n'a pas de réponse : pas de main sur la table,
 * grille pleine, ou partie finie.
 */
export function forcedSlotFor(game: GameView | null): Slot | null {
  if (game === null || game.over || game.dice.length === 0) return null;
  const player = game.players[game.current];
  if (player === undefined) return null;
  try {
    return bestSlotFor(player.sheet, game.dice, game.options, game.rolls);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Traduction des évènements                                           */
/* ------------------------------------------------------------------ */

function pointsPhrase(points: number, slot: Slot): string {
  const label = SLOT_COPY[slot].label.toLowerCase();
  if (points === 0) return `barre ${label}`;
  return `inscrit ${String(points)} en ${label}`;
}

/**
 * Traduit un évènement en annonce, ou `null` s'il n'en mérite aucune.
 *
 * Deux publics, une seule table : ce qui est `visible` prend une bannière à
 * l'écran, ce qui ne l'est pas passe quand même par la région vocale. Un
 * lancer de dés n'a pas besoin de bannière — les dés sont là — mais un lecteur
 * d'écran doit entendre les cinq valeurs, sans quoi la partie est injouable.
 */
function describe(event: GameEvent, room: RoomView | null, game: GameView | null, local: boolean): Announcement {
  // Autour d'un seul téléphone, personne n'est « vous » : chacun porte son nom.
  const mine = (seat: number): boolean => !local && game !== null && game.seat === seat;
  const who = (seat: number): string => (mine(seat) ? 'Vous' : nameAtSeat(room, seat));

  switch (event.type) {
    case 'turn-started':
      return {
        id: nextId(),
        text: mine(event.seat) ? 'À vous de jouer' : `${nameAtSeat(room, event.seat)} joue`,
        detail: `Tour ${String(event.turn)}${game === null ? '' : ` sur ${String(game.turns)}`}`,
        seat: event.seat,
        tone: 'neutral',
        visible: false,
      };

    case 'dice-rolled':
      return {
        id: nextId(),
        text: `${who(event.seat)} : ${event.dice.join(', ')}`,
        detail: `lancer ${String(event.rollIndex)}`,
        seat: event.seat,
        tone: 'neutral',
        visible: false,
      };

    case 'slot-scored':
      return {
        id: nextId(),
        text: `${who(event.seat)} ${pointsPhrase(event.points, event.slot)}`,
        detail: null,
        seat: event.seat,
        tone: event.points === 0 ? 'bad' : 'neutral',
        visible: false,
      };

    // Les 63 franchis : la seule chose du Yams qu'on ne voit pas venir quand on
    // ne connaît pas la règle. Elle a droit à sa bannière.
    case 'bonus-earned':
      return {
        id: nextId(),
        text: `${who(event.seat)} décroche le bonus supérieur`,
        detail: `+${String(event.points)} points`,
        seat: event.seat,
        tone: 'good',
        visible: true,
      };

    case 'yams-bonus':
      return {
        id: nextId(),
        text: `${who(event.seat)} : Yams supplémentaire !`,
        detail: `+${String(event.points)} points`,
        seat: event.seat,
        tone: 'good',
        visible: true,
      };

    // R153 : le tour a été joué, pas sauté. Le dire évite de croire qu'une case
    // a disparu toute seule.
    case 'turn-passed':
      return {
        id: nextId(),
        text: `${who(event.seat)} n’a pas joué à temps`,
        detail: 'le tour a été joué d’office',
        seat: event.seat,
        tone: 'bad',
        visible: true,
      };

    case 'game-over': {
      const names = event.winners.map((seat) => nameAtSeat(room, seat));
      const shared = event.winners.length > 1;
      return {
        id: nextId(),
        text: shared ? `Victoire partagée : ${enumerate(names)}` : `${names[0] ?? '—'} l’emporte`,
        detail: event.totals.join(' · '),
        seat: shared ? null : (event.winners[0] ?? null),
        tone: 'good',
        visible: true,
      };
    }
  }
}
