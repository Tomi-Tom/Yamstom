/**
 * La vue d'un siège.
 *
 * Contrairement aux autres jeux de la collection, il n'y a rien à cacher ici
 * (R5) : tout le monde voit toutes les grilles. La vue existe pour le confort
 * du client, à qui elle épargne de rejouer les règles — en particulier le
 * `preview`, qui dit ce que rapporterait chaque case libre.
 */

import { emptySlots, previewFor, slotsFor, totalsOf, upperTotal, winnersOf, writableSlots } from './rules.js';
import { comboInfo, type ComboInfo } from './pacing.js';
import { MAX_ROLLS, type GameState, type RoomOptions, type Sheet, type Slot } from './types.js';

export interface PlayerView {
  seat: number;
  sheet: Sheet;
  /** Somme de la partie haute, pour afficher la marche vers le bonus. */
  upper: number;
  upperBonus: boolean;
  extraYams: number;
  total: number;
  complete: boolean;
  /**
   * Quatrièmes lancers restants (R182).
   *
   * Le client l'inférait des évènements qu'il avait vus passer, ce qui tenait
   * tant qu'il ne rechargeait pas la page : après un rechargement, il n'avait
   * rien vu et reproposait un jeton déjà dépensé. Rien n'est caché dans ce jeu
   * (R5), la vue peut donc simplement le dire.
   */
  mulligans: number;
}

export interface GameView {
  /** Le siège à qui cette vue est destinée. */
  seat: number;
  options: RoomOptions;
  slots: readonly Slot[];
  players: PlayerView[];
  current: number;
  /** Le siège qui a ouvert la partie, et ouvre chaque tour. */
  first: number;
  turn: number;
  turns: number;
  dice: number[];
  rolls: number;
  rollsLeft: number;
  over: boolean;
  winners: number[];
  /** Vrai si c'est à ce siège de jouer. */
  myTurn: boolean;
  /** Cases où ce siège a le droit d'inscrire maintenant. */
  writable: Slot[];
  /**
   * Ce que la main courante rapporterait dans la grille du joueur qui joue.
   *
   * Calculé sur **sa** feuille et destiné à **sa** colonne, pas à la mienne.
   * L'aperçu servait d'abord à occuper celui qui attend en lui montrant ce que
   * la main de l'autre donnerait chez lui — mais c'est une question qu'on ne se
   * pose pas à une vraie table. Ce qu'on regarde quand quelqu'un vient de
   * lancer, c'est ce que *lui* peut en faire : ses cases encore libres, et
   * combien chacune lui rapporterait. Le siège concerné est `previewSeat`.
   */
  preview: Partial<Record<Slot, number>>;
  /** Le siège auquel `preview` s'applique : celui qui a la main. */
  previewSeat: number;
  /**
   * La belle main sur la table (Yams, grande suite, carré, full, petite suite,
   * brelan), et si sa case est encore libre chez celui qui a la main.
   *
   * Comme `preview`, elle arrive en même temps que le jet : le client ne doit
   * la montrer qu'une fois les dés posés (`rollReveal` dans pacing.ts), sans
   * quoi elle dévoile le résultat pendant le roulis.
   */
  combo: ComboInfo | null;
}

export function viewFor(state: GameState, seat: number): GameView {
  const { options } = state;
  const totals = totalsOf(state.players, options);
  const me = state.players[seat];
  const active = state.players[state.current];
  const slots = slotsFor(options);

  // Tout est copié : la vue part sur le réseau et peut être manipulée par le
  // client. Rendre une référence de l'état laisserait une mutation innocente
  // corrompre la partie de tout le monde.
  return {
    seat,
    options: { ...options },
    slots: [...slots],
    players: state.players.map((player, index) => ({
      seat: index,
      sheet: { ...player.sheet },
      upper: upperTotal(player.sheet),
      upperBonus: player.upperBonus,
      extraYams: player.extraYams,
      mulligans: player.mulligans,
      total: totals[index] ?? 0,
      complete: emptySlots(player.sheet, options).length === 0,
    })),
    current: state.current,
    first: state.first ?? 0,
    turn: state.turn,
    turns: slots.length,
    dice: [...state.dice],
    rolls: state.rolls,
    rollsLeft: Math.max(0, MAX_ROLLS - state.rolls),
    over: state.over,
    winners: state.over ? winnersOf(state.players, options) : [],
    myTurn: !state.over && state.current === seat,
    // Le droit d'inscrire n'a de sens que pour le siège dont c'est le tour.
    writable: me !== undefined && state.current === seat && state.rolls > 0
      ? writableSlots(me.sheet, options)
      : [],
    // L'aperçu appartient à celui qui a la main, et se lit dans sa colonne.
    // Le calculer sur la feuille du destinataire donnait des chiffres qui ne
    // correspondaient à aucun coup jouable : les dés étaient à l'autre bout de
    // la table, et les cases affichées étaient les miennes.
    preview:
      active !== undefined ? previewFor(active.sheet, state.dice, options, state.rolls) : {},
    previewSeat: state.current,
    combo: active !== undefined && state.dice.length > 0
      ? comboInfo(state.dice, active.sheet, options)
      : null,
  };
}
