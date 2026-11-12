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

import {
  eventHold,
  rollReveal,
  type Combo,
  type GameEvent,
  type Slot,
  type SyncPayload,
  THROW_MS,
} from '@yamstom/engine';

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
  /**
   * Le battement de garde d'un adversaire : ses dés gardés se rangent, les
   * autres montent vers le gobelet, rien n'est encore tiré. Il porte
   * l'évènement du jet à venir, mais ne l'annonce pas.
   */
  stage?: 'garde';
  /**
   * Pour un jet : quand le dernier dé se pose (depuis le début du battement), et
   * la belle main à fêter ensuite. C'est `rollReveal` du moteur, la même
   * horloge que celle qui fait attendre les robots.
   */
  landing?: { landsAtMs: number; combo: Combo | null; celebrateMs: number };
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
  // Le siège qui regarde : son propre jet n'a pas de battement de garde.
  const watcher = payload.game?.seat;

  for (const event of payload.events) {
    const hold = eventHold(event, watcher);
    switch (event.type) {
      case 'dice-rolled': {
        // La garde d'un adversaire se montre seule, avant le jet (moteur :
        // `rollReveal`, qui la compte dans `landsAtMs`). Le reste du temps est
        // celui des dés : le dernier se pose, puis la belle main se fête.
        const reveal = rollReveal(event, watcher);
        const keep = reveal.landsAtMs - THROW_MS;
        if (keep > 0) {
          beats.push({
            event,
            stage: 'garde',
            reveal: { dice: null, kept: [...event.kept], rolling: event.seat, scored: null },
            hold: scaled(keep, tempo),
          });
        }
        beats.push({
          event,
          reveal: {
            dice: [...event.dice],
            kept: [...event.kept],
            rolling: event.seat,
            scored: null,
          },
          hold: scaled(hold - keep, tempo),
          landing: {
            landsAtMs: scaled(reveal.landsAtMs - keep, tempo),
            combo: reveal.combo,
            celebrateMs: scaled(reveal.celebrateMs, tempo),
          },
        });
        break;
      }

      case 'slot-scored':
        // L'inscription : le seul battement qui écrit dans une grille. Les dés
        // restent posés jusqu'à la clôture, pour qu'on voie d'où vient le
        // chiffre. Un Yams inscrit tient sa fête jusqu'au bout (moteur).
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

      // Le passage de main vide le tapis : les dés du tour fini en sortent, la
      // couleur du suivant s'installe. La scène ne dit plus « Ginette » au-dessus
      // des dés de Tom (audit de la table, § 1.7).
      case 'turn-started':
        beats.push({
          event,
          reveal: { dice: [], kept: [false, false, false, false, false], rolling: event.seat, scored: null },
          hold: scaled(hold, tempo),
        });
        break;

      // Ceux-là ne changent rien à la table : ils portent une annonce.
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
