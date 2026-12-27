/** Ce que l'appareil retient du jeu sur un seul téléphone : les prénoms, la règle, la partie en cours. */

import { DEFAULT_OPTIONS, sanitizeOptions, type RoomOptions } from '@yamstom/engine';

import { loadName } from '../lib/identity.js';
import { PLACES_MAX, relire, type PartieLocale, type PlaceLocale } from './table.js';

const CLE_PARTIE = 'yamstom.local.partie';
const CLE_TABLEE = 'yamstom.local.tablee';

export interface Tablee {
  places: PlaceLocale[];
  options: RoomOptions;
}

function lire(cle: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? 'null') as unknown;
  } catch {
    return null;
  }
}

function ecrire(cle: string, valeur: unknown): void {
  try {
    if (valeur === null) localStorage.removeItem(cle);
    else localStorage.setItem(cle, JSON.stringify(valeur));
  } catch {
    // Stockage refusé : on joue quand même, on ne reprendra pas après un rechargement.
  }
}

export const garderPartie = (partie: PartieLocale | null): void => ecrire(CLE_PARTIE, partie);
export const partieGardee = (): PartieLocale | null => relire(lire(CLE_PARTIE));

export const garderTablee = (tablee: Tablee): void => ecrire(CLE_TABLEE, tablee);

export function tableeGardee(): Tablee {
  const defaut: Tablee = {
    places: [
      { nom: loadName(), robot: false },
      { nom: '', robot: false },
    ],
    options: { ...DEFAULT_OPTIONS },
  };
  try {
    const { places, options } = lire(CLE_TABLEE) as Tablee;
    const propres = places
      .filter((place) => typeof place.nom === 'string' && typeof place.robot === 'boolean')
      .slice(0, PLACES_MAX);
    return propres.length < 2 ? defaut : { places: propres, options: sanitizeOptions(options) };
  } catch {
    return defaut;
  }
}
