/**
 * File d'affichage : elle étale dans le temps ce que le serveur envoie d'un bloc.
 *
 * Le serveur est autoritaire et va plus vite que l'œil. Un seul `sync` peut
 * contenir l'inscription d'une case, le bonus de Yams qu'elle déclenche, le
 * franchissement des 63, la fin de la partie et le classement : appliqué tel
 * quel, tout serait déjà fini avant d'avoir commencé. On découpe donc chaque
 * charge utile en *battements*, joués l'un après l'autre, chacun tenu le temps
 * qu'on le lise.
 *
 * L'affichage a donc un léger retard sur la vérité. C'est exactement ce qu'on
 * veut : rien n'apparaît sans avoir été annoncé. Le dernier battement d'une
 * charge utile recale systématiquement l'affichage sur l'état du serveur —
 * c'est ce qui rend la file auto-réparatrice après une reconnexion ou un
 * évènement manqué.
 *
 * Le budget de temps est serré et assumé : à six joueurs une partie compte 78
 * tours, et chaque milliseconde inscrite ici est multipliée par autant. La file
 * ne rallonge donc que ce qui porte une information — un bonus, un Yams, une
 * fin de partie — et laisse filer tout le reste.
 */

import { DICE_COUNT, type GameEvent, type Slot, type SyncPayload } from '@yamstom/engine';

import { HOLD, TUMBLE_STAGGER_MS } from '../anim/tokens.js';

/**
 * Ce qui devient visible à ce battement.
 *
 * `null` partout signifie « ce battement ne change rien à la table, il occupe
 * seulement l'écran ». On révèle par *contenu* et non par compteur, parce
 * qu'une grille de Yams se lit case par case : dire « trois cases visibles » ne
 * désignerait aucune case en particulier.
 */
export interface Reveal {
  /** Dés désormais posés sur la table, ou `null` s'ils ne bougent pas. */
  dice: number[] | null;
  /** Masque de conservation du lancer qui vient d'avoir lieu. */
  kept: boolean[] | null;
  /** Siège dont les dés roulent : la scène prend sa couleur. */
  rolling: number | null;
  /** Case qui s'inscrit, avec ses points. C'est le seul moment où l'encre coule. */
  scored: { seat: number; slot: Slot; points: number } | null;
}

/** Battement qui ne touche pas à la table : il n'occupe que le temps. */
const NOTHING: Reveal = { dice: null, kept: null, rolling: null, scored: null };

/**
 * Une étape d'affichage.
 *
 * `event` est l'évènement mis en scène, ou `null` pour le battement de clôture
 * qui recale l'affichage sur l'état du serveur. `hold` dit combien de temps ce
 * battement reste avant le suivant.
 */
export interface Beat {
  event: GameEvent | null;
  reveal: Reveal;
  hold: number;
}

/** Arrondi commun : un battement dure au moins un souffle, jamais zéro. */
function scaled(ms: number, tempo: number): number {
  return Math.max(1, Math.round(ms * tempo));
}

/**
 * Découpe les évènements d'un `sync` en battements.
 *
 * Fonction pure : c'est elle qui porte tout le rythme du jeu, donc c'est elle
 * qu'on teste. `tempo` la comprime — on l'abaisse quand le système demande
 * moins de mouvement, sans jamais supprimer d'étape : l'ordre des évènements
 * est une information, pas un effet.
 */
export function expand(payload: SyncPayload, tempo = 1): Beat[] {
  const beats: Beat[] = [];

  for (const event of payload.events) {
    const hold = HOLD[event.type];
    switch (event.type) {
      case 'dice-rolled':
        // Les cinq dés partent décalés de quelques dizaines de millisecondes :
        // ils tombent en éventail, pas comme un bloc. On ne fait pas attendre
        // le joueur jusqu'à la pose du dernier — la valeur est déjà lisible
        // avant, et rendre la main plus tôt est ce qui tient le tour sous les
        // dix secondes.
        beats.push({
          event,
          reveal: {
            dice: [...event.dice],
            kept: [...event.kept],
            rolling: event.seat,
            scored: null,
          },
          hold: scaled(hold, tempo),
        });
        break;

      case 'slot-scored':
        // L'inscription : le seul battement qui écrit dans une grille. Les dés
        // restent posés jusqu'à la clôture, pour qu'on voie d'où vient le
        // chiffre.
        beats.push({
          event,
          reveal: {
            dice: null,
            kept: null,
            rolling: null,
            scored: { seat: event.seat, slot: event.slot, points: event.points },
          },
          hold: scaled(hold, tempo),
        });
        break;

      // Ceux-là ne changent rien à la table : ils portent une annonce, et c'est
      // tout leur rôle. `turn-started` est au plancher — le passage de main ne
      // se met pas en scène soixante-dix-huit fois par partie.
      case 'turn-started':
      case 'bonus-earned':
      case 'yams-bonus':
      case 'turn-passed':
      case 'game-over':
        beats.push({ event, reveal: NOTHING, hold: scaled(hold, tempo) });
        break;
    }
  }

  beats.push({ event: null, reveal: NOTHING, hold: 0 });
  return beats;
}

/**
 * Durée totale d'un jet à l'écran, décalage des cinq dés compris.
 *
 * Exposée pour que la scène de dés et la file parlent du même minutage : la
 * file rend la main au bout du culbutage d'un dé, la scène a besoin de savoir
 * quand le dernier se pose.
 */
export const THROW_MS = HOLD['dice-rolled'] + (DICE_COUNT - 1) * TUMBLE_STAGGER_MS;

/** Ce que la file pilote. Injecté pour rester testable hors de React. */
export interface SyncSink {
  /** Pose l'état serveur : table, partie, horloge. Appelé au début d'une charge utile. */
  applyState: (payload: SyncPayload) => void;
  /** Joue un battement : ce qui devient visible, mise en scène de l'évènement. */
  playBeat: (beat: Beat) => void;
  /** Vrai tant que l'affichage n'a pas rattrapé le serveur : on neutralise les actions. */
  setSyncing: (syncing: boolean) => void;
}

/**
 * Planificateur, sous forme de fonction qui rend son propre annulateur.
 *
 * Renvoyer l'annulateur plutôt qu'un identifiant évite d'avoir à nommer le type
 * de poignée de `setTimeout`, qui diffère entre le navigateur et Node.
 */
export type Scheduler = (run: () => void, ms: number) => () => void;

const defaultScheduler: Scheduler = (run, ms) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

export interface SyncQueueOptions {
  tempo?: number;
  scheduler?: Scheduler;
}

export interface SyncQueue {
  push: (payload: SyncPayload) => void;
  /** Vide la file sans jouer la suite : changement de table, déconnexion. */
  clear: () => void;
  /** Nombre de charges utiles encore en attente, hors celle en cours. */
  pending: () => number;
}

export function createSyncQueue(sink: SyncSink, options: SyncQueueOptions = {}): SyncQueue {
  const tempo = options.tempo ?? 1;
  const schedule = options.scheduler ?? defaultScheduler;

  const payloads: SyncPayload[] = [];
  let beats: Beat[] = [];
  let cancel: (() => void) | null = null;
  let running = false;

  const advance = (): void => {
    cancel = null;
    const beat = beats.shift();
    if (beat !== undefined) {
      sink.playBeat(beat);
      // Plus rien à jouer : on rend la main tout de suite, sans attendre la
      // pose du dernier battement, qui ne masque plus rien. C'est ce qui évite
      // de facturer au joueur actif le temps de lecture de sa propre action.
      if (beats.length === 0 && payloads.length === 0) {
        running = false;
        sink.setSyncing(false);
        return;
      }
      cancel = schedule(advance, beat.hold);
      return;
    }

    const payload = payloads.shift();
    if (payload === undefined) {
      running = false;
      sink.setSyncing(false);
      return;
    }
    sink.applyState(payload);
    beats = expand(payload, tempo);
    advance();
  };

  return {
    push(payload) {
      payloads.push(payload);
      if (running) {
        sink.setSyncing(true);
        return;
      }
      running = true;
      sink.setSyncing(true);
      advance();
    },
    clear() {
      payloads.length = 0;
      beats = [];
      if (cancel) cancel();
      cancel = null;
      running = false;
      sink.setSyncing(false);
    },
    pending() {
      return payloads.length;
    },
  };
}
