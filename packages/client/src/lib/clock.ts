/**
 * L'horloge du serveur, vue depuis le navigateur.
 *
 * Les échéances de `RoomView.deadlines` sont exprimées **dans l'horloge du
 * serveur** ; celle de la machine du joueur n'a aucune raison d'être la même.
 * On mesure donc un décalage une fois, à partir de `serverNow`, et on lui
 * compare une heure locale corrigée — jamais `Date.now()` brut. Sans cela, une
 * machine réglée dix minutes en avance afficherait un tour déjà perdu, et une
 * machine en retard un tour éternel.
 *
 * Ce module ne connaît ni le magasin ni le réseau : quatre fonctions pures et
 * un abonnement, ce qui le rend testable sans navigateur.
 */

import { useEffect, useState } from 'react';

/**
 * Écart au-delà duquel on réancre l'horloge, en millisecondes.
 *
 * On ne recalcule pas le décalage à chaque `sync` : la latence varie, et un
 * décompte qui sautille d'une demi-seconde en arrière est pire qu'un décompte
 * un peu faux. On ne bouge que si l'écart devient visible — après une veille de
 * la machine, ou un changement d'heure système.
 */
export const CLOCK_RESYNC_MS = 2_000;

/**
 * Sous ce seuil, la minuterie devient une information de jeu.
 *
 * C'est le moment où l'on annonce la case que le tour d'office remplirait
 * (R151). Le moteur est déterministe et public sur ce point : le cacher serait
 * déloyal, et laisser croire qu'un tour perdu se solde par une case barrée au
 * hasard l'est encore plus.
 */
export const URGENT_MS = 3_000;

/**
 * Décalage à retenir, en millisecondes : `serverNow - clientNow`.
 *
 * Le premier `sync` pose la référence ; les suivants ne la déplacent que si
 * elle a franchement dérivé.
 */
export function nextClockOffset(
  current: number | null,
  serverNow: number,
  clientNow: number,
): number {
  const observed = serverNow - clientNow;
  if (current === null) return observed;
  return Math.abs(observed - current) > CLOCK_RESYNC_MS ? observed : current;
}

/**
 * Temps restant avant une échéance, en millisecondes, jamais négatif.
 *
 * `deadline` est dans l'horloge du serveur ; on lui compare `clientNow`
 * *corrigé* du décalage. Tant qu'aucun `sync` n'est arrivé, le décalage vaut
 * `null` et l'on suppose zéro : c'est la meilleure hypothèse disponible, et
 * elle se corrige au premier message.
 */
export function remainingMs(
  deadline: number | null,
  offset: number | null,
  clientNow: number,
): number {
  if (deadline === null) return 0;
  return Math.max(0, deadline - (clientNow + (offset ?? 0)));
}

/**
 * Part écoulée d'une échéance, entre `0` et `1`.
 *
 * Sert à dessiner une barre qui se vide. Sans durée pleine connue, on rend `0` :
 * une barre absente vaut mieux qu'une barre qui ment.
 */
export function elapsedRatio(
  deadline: number | null,
  durationMs: number | null,
  offset: number | null,
  clientNow: number,
): number {
  if (deadline === null || durationMs === null || durationMs <= 0) return 0;
  const left = remainingMs(deadline, offset, clientNow);
  return Math.min(1, Math.max(0, 1 - left / durationMs));
}

/** Décompte lisible : `1:05`, `0:09`. Arrondi au plafond, pour ne pas afficher `0:00` trop tôt. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes)}:${seconds < 10 ? '0' : ''}${String(seconds)}`;
}

/** Cadence du décompte affiché : quatre rafraîchissements par seconde suffisent. */
const TICK_MS = 250;

/**
 * Temps restant avant `deadline`, rafraîchi tant qu'il en reste.
 *
 * La minuterie s'arrête d'elle-même dès qu'il n'y a plus d'échéance : un
 * intervalle qui tourne dans le vide sur une table au repos réveille l'onglet
 * pour rien, soixante fois par partie.
 */
export function useRemaining(deadline: number | null, offset: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [deadline]);

  return remainingMs(deadline, offset, now);
}
