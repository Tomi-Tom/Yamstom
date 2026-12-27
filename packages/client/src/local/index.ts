/**
 * La table locale de l'application : une seule, branchée sur la même file
 * d'affichage que le salon en ligne (`App.tsx` l'y raccorde).
 */

import type { RoomOptions, SyncPayload } from '@yamstom/engine';

import { useStore } from '../lib/store.js';
import { garderPartie } from './memoire.js';
import { idLocal, premierePersonne, TableLocale, type PartieLocale, type PlaceLocale } from './table.js';

let pousser: (payload: SyncPayload) => void = () => undefined;
let vider: () => void = () => undefined;

export const tableLocale = new TableLocale({ sync: (payload) => pousser(payload), garder: garderPartie });

export function brancherTableLocale(file: { push: (payload: SyncPayload) => void; clear: () => void }): void {
  pousser = file.push;
  vider = file.clear;
}

function preparer(places: readonly PlaceLocale[]): void {
  vider();
  const store = useStore.getState();
  store.reset();
  useStore.setState({ local: true });
  store.setPlayerId(idLocal(premierePersonne(places)));
}

export function commencerIci(places: readonly PlaceLocale[], options: RoomOptions): void {
  preparer(places);
  tableLocale.commencer(places, options);
}

export function reprendreIci(partie: PartieLocale): void {
  preparer(partie.places);
  tableLocale.reprendre(partie);
}

/** On sort de l'écran ; la partie en cours reste gardée sur l'appareil. */
export function fermerIci(): void {
  tableLocale.fermer();
  vider();
  useStore.getState().reset();
}
