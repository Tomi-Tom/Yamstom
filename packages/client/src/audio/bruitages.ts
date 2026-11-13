/**
 * Les bruits de la table — de vrais sons, enregistrés.
 *
 * Kenney (Casino Audio, Impact Sounds, Music Jingles, RPG Audio) et Freesound,
 * tout en CC0 (voir `public/sounds/LICENCES.md`). Ce module ne dit que *quoi*
 * jouer ; la banque (`banque.ts`) dit *comment*, et les déclencheurs
 * (`declencheurs.ts`) disent *quand*.
 *
 * Chaque geste porte le siège de celui qui le fait : le son vient de sa place
 * (panoramique léger), comme autour d'une vraie table.
 */

import { bus, contexte, deverrouiller } from '@tombp/arcade';

import { creerBanque, type Banque, type EntreeJournal } from './banque.js';
import { COUCHES_YAMS, RELACHE_CENTS } from './catalogue.js';

declare global {
  interface Window {
    /** Journal des sons joués, rempli seulement s'il existe (vérification Playwright). */
    __yamstomSons?: (EntreeJournal & { horodatage: number })[];
  }
}

function baseDesSons(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}sounds/`;
}

let banque: Banque | null = null;

function laBanque(): Banque {
  banque ??= creerBanque({
    contexte,
    sortie: bus,
    charger: async (url) => {
      const reponse = await fetch(url);
      if (!reponse.ok) throw new Error(`${url} : ${String(reponse.status)}`);
      return reponse.arrayBuffer();
    },
    base: baseDesSons(),
    maintenant: () => performance.now(),
    aleatoire: Math.random,
    differer: (travail) => {
      const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: object) => void })
        .requestIdleCallback;
      if (ric) ric(travail, { timeout: 1500 });
      else setTimeout(travail, 200);
    },
    journal: (entree) => {
      if (typeof window !== 'undefined' && window.__yamstomSons) {
        window.__yamstomSons.push({ ...entree, horodatage: performance.now() });
      }
    },
  });
  return banque;
}

/** Pour les tests : repart d'une banque neuve. */
export function oublierBanque(): void {
  banque = null;
}

/**
 * Au premier geste : ouvre le contexte (dans le gestionnaire même, sans rien
 * d'asynchrone avant — iOS l'exige) et lance le chargement.
 */
export function eveillerSons(): void {
  if (!deverrouiller()) return;
  void laBanque().precharger();
}

/**
 * Écoute le premier geste de la page. L'accueil ne charge rien : c'est
 * l'appui, n'importe lequel, qui ouvre la salle.
 */
export function armerPremierGeste(cible: Window = window): void {
  const TYPES = ['pointerdown', 'keydown', 'touchend'] as const;
  const surGeste = (): void => {
    eveillerSons();
    // Le contexte peut avoir été refusé (geste non reconnu) : on réessaiera.
    if (contexte() === null) return;
    for (const type of TYPES) cible.removeEventListener(type, surGeste, true);
  };
  for (const type of TYPES) cible.addEventListener(type, surGeste, true);
}

/* ------------------------------------------------------------------ */
/* Les dés                                                             */
/* ------------------------------------------------------------------ */

/** On secoue le gobelet : au clic, avant que le serveur ait répondu. */
export function secouerGobelet(pan = 0): void {
  laBanque().jouer('gobelet', { pan });
}

/** Un dé qui se pose : quand il touche le tapis, et quand il s'arrête (secondes, depuis maintenant). */
export interface DeQuiRoule {
  /** La place du dé (0 à 4), pour le journal. */
  index: number;
  contactS: number;
  arretS: number;
  pan: number;
}

/**
 * Le jet : les dés quittent le gobelet à `departS`, puis chacun roule et
 * s'arrête à son heure.
 *
 * Le « roule » d'un dé est calé par sa **fin** : l'arrêt enregistré dans la
 * prise tombe sur l'arrêt du dé à l'image. Si la prise est plus longue que le
 * temps passé au sol, on en saute le début — le son ne commence jamais avant
 * que le dé touche le tapis.
 */
export function jeterDes(departS: number, des: readonly DeQuiRoule[], pan = 0): void {
  const b = laBanque();
  // Le gobelet se tait quand les dés en sortent.
  if (departS <= 0.005) b.couper('gobelet');
  else setTimeout(() => b.couper('gobelet'), departS * 1000);
  b.jouer('jet', { pan, retard: departS });
  for (const de of des) {
    b.jouer('roule', {
      pan: de.pan,
      // Cinq prises qui se superposent : chacune un peu plus bas qu'un son seul.
      gainDb: -1.5,
      marque: `de${String(de.index)}`,
      caler: ({ arretS, duree }) => {
        const finDansLeFichier = arretS ?? duree * 0.7;
        const debut = de.arretS - finDansLeFichier;
        if (debut >= de.contactS) return { retard: debut, depuis: 0, repere: de.arretS };
        return { retard: de.contactS, depuis: de.contactS - debut, repere: de.arretS };
      },
    });
  }
}

/** Un dé mis de côté, ou remis en jeu (la même prise, plus grave). */
export function garderDe(garde: boolean, pan = 0): void {
  laBanque().jouer('garde', garde ? { pan } : { pan, cents: RELACHE_CENTS });
}

/* ------------------------------------------------------------------ */
/* La feuille                                                          */
/* ------------------------------------------------------------------ */

/** Le crayon inscrit un chiffre ; à zéro, il raye la case. */
export function inscrire(points: number, pan = 0): void {
  laBanque().jouer(points === 0 ? 'rayer' : 'crayon', { pan });
}

/** La prime de 35 tombe (et le bonus d'un Yams supplémentaire). */
export function prime(pan = 0): void {
  laBanque().jouer('prime', { pan });
}

/* ------------------------------------------------------------------ */
/* Les belles mains et la fin                                          */
/* ------------------------------------------------------------------ */

/** Le Yams : coup de bois, jingle, la salle applaudit ; l'ambiance se tait un instant. */
export function yams(): void {
  const b = laBanque();
  for (const [moment, decalage] of COUCHES_YAMS) b.jouer(moment, { retard: decalage });
  b.assourdirAmbiance(-6, 2);
}

export function grandeSuite(): void {
  laBanque().jouer('grande-suite');
}

export function finDePartie(): void {
  laBanque().jouer('fin');
}

/** Allume ou éteint l'ambiance de taverne (elle attend son fichier s'il le faut). */
export function ambiance(active: boolean): void {
  laBanque().ambiance(active);
}
