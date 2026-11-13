/**
 * Ce qui fait du bruit, et quand.
 *
 * Les sons suivent **l'image**, pas le réseau : ils écoutent le magasin, que la
 * file d'affichage fait avancer au rythme de la table (`lib/queue.ts`), et
 * jamais le socket, qui a souvent plusieurs secondes d'avance sur l'écran.
 *
 * Ils ne lisent aucun élément du DOM des dés : seulement les évènements
 * (`rollId`, `settledRollId`, `beat`) et l'horloge de la chorégraphie
 * (`anim/throw.ts` : `landingRank`, `FIRST_CONTACT` ; les durées du moteur via
 * `anim/tokens.ts`). Des dés dessinés autrement — en WebGL par exemple — qui
 * gardent la même chorégraphie gardent donc les mêmes sons, au même instant.
 *
 * Tout le monde sonne, pas seulement soi : on entend la table, chacun depuis
 * sa place.
 */

import { DICE_COUNT, type GameView } from '@yamstom/engine';

import { FIRST_CONTACT, landingRank } from '../anim/throw.js';
import { prefersReducedMotion, SCOOP_MS, TUMBLE_MS, TUMBLE_STAGGER_MS } from '../anim/tokens.js';
import type { useStore } from '../lib/store.js';
import * as sons from './bruitages.js';

type Etat = ReturnType<typeof useStore.getState>;

/** Ce qu'il faut du magasin : s'y abonner. */
export interface SourceEtat {
  subscribe: (ecouteur: (etat: Etat, avant: Etat) => void) => () => void;
}

/* ------------------------------------------------------------------ */
/* D'où vient le son                                                   */
/* ------------------------------------------------------------------ */

/**
 * Le panoramique d'un siège, vu de ma place.
 *
 * Moi au centre ; les autres, dans l'ordre du jeu, de gauche à droite et à
 * peine écartés (±0,4) : on situe, on ne joue pas au ping-pong. À deux, l'autre
 * est en face : au centre aussi.
 */
export function panDuSiege(seat: number, game: Pick<GameView, 'seat' | 'players'> | null): number {
  if (game === null || seat === game.seat) return 0;
  const n = game.players.length;
  if (n <= 2 || game.seat < 0 || game.seat >= n) return 0;
  const rang = (((seat - game.seat) % n) + n) % n;
  return -0.4 + (0.8 * (rang - 1)) / (n - 2);
}

/** Les cinq dés s'étalent un peu dans l'espace, autour de la place du lanceur. */
const PAN_PAR_DE = 0.075;

const borne = (pan: number): number => Math.max(-1, Math.min(1, pan));

/* ------------------------------------------------------------------ */
/* L'horloge d'un jet                                                  */
/* ------------------------------------------------------------------ */

export interface PoseDuDe {
  index: number;
  /** Le dé touche le tapis (ms depuis l'arrivée du jet à l'écran). */
  contactMs: number;
  /** Le dé s'arrête dans sa case. */
  arretMs: number;
}

/**
 * Quand chaque dé relancé touche le tapis et s'arrête — la même arithmétique
 * que `Die.tsx` : un vol de `TUMBLE_MS + rang × TUMBLE_STAGGER_MS`, dont un
 * éventuel reste de ramassage (`departMs`) est pris sur le vol et non ajouté ;
 * le premier contact à `FIRST_CONTACT` du vol.
 */
export function planDuJet(
  rollId: number,
  relances: readonly boolean[],
  departMs = 0,
  rythme: { tumble: number; stagger: number } = { tumble: TUMBLE_MS, stagger: TUMBLE_STAGGER_MS },
): PoseDuDe[] {
  const poses: PoseDuDe[] = [];
  for (let index = 0; index < DICE_COUNT; index += 1) {
    if (relances[index] !== true) continue;
    const duree = rythme.tumble + landingRank(rollId, index, DICE_COUNT) * rythme.stagger;
    const vol = Math.max(Math.round(rythme.tumble * 0.6), duree - departMs);
    poses.push({ index, contactMs: departMs + FIRST_CONTACT * vol, arretMs: departMs + vol });
  }
  return poses;
}

/**
 * Le reste de ramassage avant le jet.
 *
 * Un dé déjà sur le tapis monte d'abord vers le gobelet (`SCOOP_MS`) avant
 * d'être lancé ; s'il était parti plus tôt — au clic, ou pendant la garde d'un
 * adversaire — ce temps est déjà écoulé. Un premier lancer sort du gobelet :
 * aucun ramassage.
 */
export function resteDeRamassage(premierLancer: boolean, envolDepuisMs: number | null): number {
  if (premierLancer) return 0;
  return Math.max(0, SCOOP_MS - (envolDepuisMs ?? 0));
}

/* ------------------------------------------------------------------ */
/* Le clic                                                             */
/* ------------------------------------------------------------------ */

/** L'heure où mes dés sont partis en l'air (clic) ou ceux d'un adversaire (garde). */
let envolA: number | null = null;

/** Le joueur lance : on secoue le gobelet, et les dés partent déjà (`Die.tsx`). */
export function auLancer(maintenant = performance.now()): void {
  envolA = maintenant;
  sons.secouerGobelet(0);
}

/* ------------------------------------------------------------------ */
/* L'abonnement                                                        */
/* ------------------------------------------------------------------ */

function surJet(etat: Etat, avant: Etat, maintenant: number): void {
  const seat = etat.rollingSeat ?? etat.game?.current ?? 0;
  const pan = panDuSiege(seat, etat.game);
  if (prefersReducedMotion()) {
    // Les dés se posent sans voler : un seul jet, pas de roulis à caler.
    envolA = null;
    sons.jeterDes(0, [], pan);
    return;
  }
  const premier = avant.shownDice.length !== DICE_COUNT;
  const depart = resteDeRamassage(premier, envolA === null ? null : maintenant - envolA);
  envolA = null;
  const relances = etat.shownKept.length === DICE_COUNT
    ? etat.shownKept.map((garde) => !garde)
    : new Array<boolean>(DICE_COUNT).fill(true);
  const poses = planDuJet(etat.rollId, relances, depart);
  // L'horloge du son part de l'image où les dés partent : la scène les lance
  // dans son effet de mise en page, et leur animation démarre à l'image
  // suivante. Programmé ici, à la réception, le son avait 40 ms d'avance.
  prochaineImage(() => sons.jeterDes(
    depart / 1000,
    poses.map(({ index, contactMs, arretMs }) => ({
      index,
      contactS: contactMs / 1000,
      arretS: arretMs / 1000,
      pan: borne(pan + (index - 2) * PAN_PAR_DE),
    })),
    pan,
  ));
}

function surGarde(etat: Etat, avant: Etat, maintenant: number): void {
  envolA = maintenant;
  const pan = panDuSiege(etat.rollingSeat ?? etat.game?.current ?? 0, etat.game);
  sons.secouerGobelet(pan);
  const gardes = etat.shownKept.filter((g, i) => g && avant.shownKept[i] !== true).length;
  const relaches = etat.shownKept.filter((g, i) => !g && avant.shownKept[i] === true).length;
  if (gardes > 0) sons.garderDe(true, pan);
  else if (relaches > 0) sons.garderDe(false, pan);
}

function surBattement(etat: Etat): void {
  const event = etat.beat?.event;
  if (event === undefined) return;
  switch (event.type) {
    case 'slot-scored':
      sons.inscrire(event.points, panDuSiege(event.seat, etat.game));
      break;
    case 'bonus-earned':
    case 'yams-bonus':
      sons.prime(panDuSiege(event.seat, etat.game));
      break;
    default:
      break;
  }
}

function surPose(etat: Etat): void {
  const landing = etat.landing;
  if (landing === null || landing.rollId !== etat.rollId || landing.celebrateMs <= 0) return;
  // La belle main se fête quand le dernier dé s'arrête — l'instant où le tampon
  // « Yams ! » ou « Grande suite » se pose sur le tapis (`DiceScene`).
  if (landing.combo === 'yams') sons.yams();
  else if (landing.combo === 'grandeSuite') sons.grandeSuite();
}

const imageSuivante = (travail: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => travail());
  else travail();
};

/** Où caler le jet : à l'image suivante en jeu, tout de suite en test. */
let prochaineImage: (travail: () => void) => void = imageSuivante;

/** Écoute le magasin et fait sonner la table. Rend de quoi se débrancher. */
export function brancherSons(
  source: SourceEtat,
  horloge: () => number = () => performance.now(),
  image: (travail: () => void) => void = imageSuivante,
): () => void {
  prochaineImage = image;
  return source.subscribe((etat, avant) => {
    const maintenant = horloge();
    if (etat.rollId > avant.rollId && etat.shownDice.length === DICE_COUNT) surJet(etat, avant, maintenant);
    if (etat.staging && !avant.staging) surGarde(etat, avant, maintenant);
    if (etat.beat !== avant.beat && etat.beat !== null) surBattement(etat);
    if (
      etat.rollId > 0 &&
      etat.settledRollId >= etat.rollId &&
      avant.settledRollId < etat.rollId &&
      etat.shownDice.length === DICE_COUNT
    ) {
      surPose(etat);
    }
    if (avant.game !== null && !avant.game.over && etat.game?.over === true) sons.finDePartie();
  });
}

/** Pour les tests : oublie le dernier envol. */
export function oublierEnvol(): void {
  envolA = null;
}
