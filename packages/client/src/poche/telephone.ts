/** Le téléphone : quand on y est, et ce qu'il sait faire (vibrer, rester allumé, revenir en arrière). */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Un doigt, et un petit écran, debout ou couché. Tablettes et PC gardent leur écran. */
export const REQUETE_POCHE =
  '(pointer: coarse) and (max-width: 760px), (pointer: coarse) and (max-height: 500px)';

const media = (): MediaQueryList | null =>
  typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(REQUETE_POCHE);

function abonner(prevenir: () => void): () => void {
  const m = media();
  m?.addEventListener?.('change', prevenir);
  return () => m?.removeEventListener?.('change', prevenir);
}

export function usePoche(): boolean {
  return useSyncExternalStore(abonner, () => media()?.matches === true, () => false);
}

/** iOS l'ignore : jamais seul porteur d'une information. */
export function vibrer(motif: number | number[]): void {
  try {
    // Avant le premier toucher, le navigateur refuse et le dit dans sa console.
    if (navigator.userActivation?.hasBeenActive === false) return;
    navigator.vibrate?.(motif);
  } catch {
    // Refusé par le navigateur : le son et le mouvement suffisent.
  }
}

/** L'écran ne s'éteint pas pendant la partie. Un refus se tait. */
export function useEcranAllume(actif: boolean): void {
  useEffect(() => {
    if (!actif || !('wakeLock' in navigator)) return;
    let verrou: WakeLockSentinel | null = null;
    let fini = false;
    const demander = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((v) => {
          if (fini) void v.release().catch(() => undefined);
          else verrou = v;
        })
        .catch(() => undefined);
    };
    demander();
    document.addEventListener('visibilitychange', demander);
    return () => {
      fini = true;
      document.removeEventListener('visibilitychange', demander);
      void verrou?.release().catch(() => undefined);
    };
  }, [actif]);
}

export interface Tiroir<T extends string> {
  ouvert: T | null;
  ouvrir: (nom: T) => void;
  /** Ferme ; `suite` part une fois l'historique revenu à sa place. */
  fermer: (suite?: () => void) => void;
}

/**
 * Une feuille à la fois, que le bouton « retour » du téléphone referme : elle
 * pose une entrée d'historique, et toute fermeture passe par elle.
 */
export function useTiroir<T extends string>(): Tiroir<T> {
  const [ouvert, setOuvert] = useState<T | null>(null);
  const suite = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (ouvert === null) return;
    const surRetour = () => {
      setOuvert(null);
      suite.current?.();
      suite.current = null;
    };
    window.addEventListener('popstate', surRetour);
    return () => window.removeEventListener('popstate', surRetour);
  }, [ouvert]);

  const ouvrir = useCallback((nom: T) => {
    window.history.pushState({ feuille: nom }, '');
    setOuvert(nom);
  }, []);
  const fermer = useCallback((ensuite?: () => void) => {
    suite.current = ensuite ?? null;
    window.history.back();
  }, []);
  return { ouvert, ouvrir, fermer };
}
