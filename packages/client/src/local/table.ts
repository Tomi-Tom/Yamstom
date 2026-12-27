/**
 * La table sur un seul téléphone : la même partie, sans serveur.
 *
 * Elle tient dans le navigateur le rôle du salon (`server/src/rooms.ts`) : elle
 * garde le `GameState`, fait jouer les robots, et émet les mêmes `SyncPayload`.
 * La file d'affichage, les sons et les écrans ne voient pas la différence.
 * Aucune règle ici : le moteur décide, comme en ligne.
 *
 * Pas de minuterie de tour : autour d'un téléphone, la table se surveille seule.
 */

import {
  applyAction,
  chooseAction,
  createGame,
  displayHold,
  sanitizeOptions,
  thinkingDelay,
  viewFor,
  type Action,
  type GameEvent,
  type GameState,
  type Rng,
  type RoomOptions,
  type SyncPayload,
} from '@yamstom/engine';

export const PLACES_MAX = 6;

export interface PlaceLocale {
  nom: string;
  robot: boolean;
}

/** Ce qui survit à un rechargement : rien que des données. */
export interface PartieLocale {
  places: PlaceLocale[];
  game: GameState;
}

/** Tirage uniforme sur le générateur du navigateur. */
export const hasardDuNavigateur: Rng = {
  nextInt: (max) => {
    const plafond = Math.floor(0x1_0000_0000 / max) * max;
    const tirage = new Uint32Array(1);
    do crypto.getRandomValues(tirage);
    while ((tirage[0] ?? 0) >= plafond);
    return (tirage[0] ?? 0) % max;
  },
};

const ROBOTS = ['Caramel', 'Réglisse', 'Pistache', 'Nougat', 'Praline', 'Cannelle'];

export function robotLibre(places: readonly PlaceLocale[]): string {
  return ROBOTS.find((nom) => !places.some((place) => place.nom === nom)) ?? 'Robot';
}

/** Chacun un nom, et jamais deux fois le même : c'est lui qui dit à qui c'est. */
export function nommer(places: readonly PlaceLocale[]): PlaceLocale[] {
  const pris = new Set<string>();
  return places.map((place, rang) => {
    const voulu = place.nom.trim() === '' ? `Joueur ${String(rang + 1)}` : place.nom.trim();
    let nom = voulu;
    for (let n = 2; pris.has(nom); n += 1) nom = `${voulu} ${String(n)}`;
    pris.add(nom);
    return { ...place, nom };
  });
}

export interface SortiesLocales {
  sync: (payload: SyncPayload) => void;
  /** Appelée à chaque changement ; `null` quand la partie est finie. */
  garder: (partie: PartieLocale | null) => void;
}

export class TableLocale {
  private partie: PartieLocale | null = null;
  private robot: ReturnType<typeof setTimeout> | null = null;
  /** Fin de l'affichage du dernier coup : les robots attendent qu'on l'ait vu. */
  private vuJusqua = 0;

  constructor(
    private readonly sorties: SortiesLocales,
    private readonly rng: Rng = hasardDuNavigateur,
  ) {}

  get enCours(): boolean {
    return this.partie !== null;
  }

  /** Le premier joueur est tiré au sort, comme en ligne. */
  commencer(places: readonly PlaceLocale[], options: RoomOptions, premier = this.rng.nextInt(places.length)): void {
    if (!places.some((place) => !place.robot)) throw new Error('Il faut au moins une personne à la table');
    const { state } = createGame({
      playerCount: places.length,
      options: { ...options, tempsParTour: 0 },
      firstSeat: premier,
    });
    this.poser({ places: places.map((place) => ({ ...place })), game: state });
  }

  reprendre(partie: PartieLocale): void {
    this.poser(partie);
  }

  /** Les mêmes joueurs, une grille neuve, et c'est au suivant d'ouvrir. */
  rejouer(): void {
    if (this.partie === null) return;
    const { places, game } = this.partie;
    this.commencer(places, game.options, ((game.first ?? 0) + 1) % places.length);
  }

  jouer(action: Action): void {
    const partie = this.partie;
    if (partie === null) throw new Error('Aucune partie en cours');
    const pas = applyAction(partie.game, action, this.rng, partie.game.current);
    this.partie = { ...partie, game: pas.state };
    this.vuJusqua = Math.max(Date.now(), this.vuJusqua) + displayHold(pas.events);
    this.diffuser(pas.events);
    this.reveillerRobot();
  }

  /** On quitte l'écran : plus rien ne joue, la partie reste gardée. */
  fermer(): void {
    if (this.robot !== null) clearTimeout(this.robot);
    this.robot = null;
    this.partie = null;
  }

  private poser(partie: PartieLocale): void {
    this.fermer();
    this.partie = partie;
    this.vuJusqua = Date.now();
    this.diffuser([]);
    this.reveillerRobot();
  }

  private reveillerRobot(): void {
    if (this.robot !== null) clearTimeout(this.robot);
    this.robot = null;
    const partie = this.partie;
    if (partie === null || partie.game.over) return;
    const siege = partie.game.current;
    if (partie.places[siege]?.robot !== true) return;
    const action = chooseAction(viewFor(partie.game, siege));
    const nature = partie.game.rolls === 0 ? 'firstRoll' : action.type === 'roll' ? 'reroll' : 'score';
    this.robot = setTimeout(
      () => this.jouer(action),
      Math.max(0, this.vuJusqua - Date.now()) + thinkingDelay(nature, Math.random),
    );
  }

  private diffuser(events: GameEvent[]): void {
    const partie = this.partie;
    if (partie === null) return;
    this.sorties.garder(partie.game.over ? null : partie);
    this.sorties.sync({ ...vueLocale(partie), events, serverNow: Date.now() });
  }
}

/**
 * Ce que l'écran voit : la partie depuis la place de celui qui a la main.
 * Pendant le tour d'un robot, la vue est celle de la première personne assise :
 * elle ne donne aucun coup à jouer.
 */
export function vueLocale({ places, game }: PartieLocale): Pick<SyncPayload, 'room' | 'game'> {
  const premier = premierePersonne(places);
  const siege = !game.over && places[game.current]?.robot === false ? game.current : premier;
  return {
    room: {
      code: 'ICI',
      status: game.over ? 'finished' : 'playing',
      options: game.options,
      hostId: idLocal(premier),
      minPlayers: 2,
      maxPlayers: PLACES_MAX,
      players: places.map((place, seat) => ({
        id: idLocal(seat),
        name: place.nom,
        seat,
        connected: true,
        isHost: seat === premier,
        isBot: place.robot,
        standIn: false,
        disconnectedUntil: null,
      })),
      reconnectGraceMs: 0,
      deadlines: places.map(() => null),
      deadlineDurationMs: null,
    },
    game: viewFor(game, siege),
  };
}

export const idLocal = (seat: number): string => `ici-${String(seat)}`;

export const premierePersonne = (places: readonly PlaceLocale[]): number =>
  Math.max(0, places.findIndex((place) => !place.robot));

/** Une partie relue de l'appareil, ou `null` si elle ne tient pas debout. */
export function relire(brut: unknown): PartieLocale | null {
  try {
    const { places, game } = brut as PartieLocale;
    if (!Array.isArray(places) || places.length < 2 || places.length !== game.players.length || game.over) return null;
    if (!places.every((place) => typeof place.nom === 'string' && typeof place.robot === 'boolean')) return null;
    if (!places.some((place) => !place.robot) || places[game.current] === undefined) return null;
    if (game.dice.length !== 0 && game.dice.length !== 5) return null;
    const propre = { places, game: { ...game, options: sanitizeOptions(game.options) } };
    viewFor(propre.game, game.current);
    return propre;
  } catch {
    return null;
  }
}
