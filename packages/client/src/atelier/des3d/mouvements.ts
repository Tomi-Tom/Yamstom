/**
 * Les dés en buis : poses et mouvements, sans moteur physique.
 *
 * Même principe que `anim/throw.ts` pour le cube CSS : un mouvement est une
 * fonction pure du temps qui rend une **pose** (position, hauteur, rotation,
 * opacité). On sait donc toujours où se trouve un dé, et un mouvement peut en
 * relayer un autre **depuis la pose courante** : jamais de téléportation,
 * même quand le serveur répond tard.
 *
 * Repère : celui de la scène 1920 × 1080 vue de dessus — `x` vers la droite,
 * `y` vers le bas, `z` la hauteur au-dessus de la fonte, vers l'œil. Les
 * rotations sont des matrices 3 × 3 rangées par lignes, qui envoient le repère
 * du dé dans celui de la scène. Durées en millisecondes.
 *
 * La face finale vient du serveur. Elle est choisie **avant** le jet parmi les
 * 24 rotations du cube, pour que la face tirée finisse en haut ; le dé finit
 * toujours sur un roulis d'au moins un quart de tour, si bien qu'elle ne se
 * montre qu'à l'arrêt.
 */

import { FIRST_CONTACT } from '../../anim/throw.js';
import { SCOOP_MS } from '../../anim/tokens.js';
import { DE, DEMI, MAIN, MARBRE } from '../geometrie.js';

/* ------------------------------------------------------------------ */
/* Petite algèbre                                                      */
/* ------------------------------------------------------------------ */

export type M3 = readonly number[];

export function mul(a: M3, b: M3): number[] {
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!;
  return r;
}
export function transposee(m: M3): number[] {
  return [m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!];
}
export function rotX(t: number): number[] {
  const c = Math.cos(t), s = Math.sin(t);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}
export function rotY(t: number): number[] {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}
export function rotZ(t: number): number[] {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}
export function rotAxe(a: readonly number[], t: number): number[] {
  const [x = 0, y = 0, z = 0] = a;
  const c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [
    c + x * x * C, x * y * C - z * s, x * z * C + y * s,
    y * x * C + z * s, c + y * y * C, y * z * C - x * s,
    z * x * C - y * s, z * y * C + x * s, c + z * z * C,
  ];
}
export function appliquer(m: M3, v: readonly number[]): [number, number, number] {
  return [
    m[0]! * v[0]! + m[1]! * v[1]! + m[2]! * v[2]!,
    m[3]! * v[0]! + m[4]! * v[1]! + m[5]! * v[2]!,
    m[6]! * v[0]! + m[7]! * v[1]! + m[8]! * v[2]!,
  ];
}

/** L'axe et l'angle d'une rotation : de quoi la parcourir en douceur. */
export function axeAngle(m: M3): { axe: [number, number, number]; angle: number } {
  const trace = m[0]! + m[4]! + m[8]!;
  const angle = Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2)));
  if (angle < 1e-6) return { axe: [0, 0, 1], angle: 0 };
  const s = Math.sin(angle);
  if (s > 1e-3) {
    const axe: [number, number, number] = [(m[7]! - m[5]!) / (2 * s), (m[2]! - m[6]!) / (2 * s), (m[3]! - m[1]!) / (2 * s)];
    return { axe, angle };
  }
  // Demi-tour : l'axe se lit sur la diagonale.
  const x = Math.sqrt(Math.max(0, (m[0]! + 1) / 2));
  let y = Math.sqrt(Math.max(0, (m[4]! + 1) / 2));
  let z = Math.sqrt(Math.max(0, (m[8]! + 1) / 2));
  if (x > 1e-3) {
    y = Math.sign(m[1]! + m[3]!) * y || y;
    z = Math.sign(m[2]! + m[6]!) * z || z;
  } else if (y > 1e-3) {
    z = Math.sign(m[5]! + m[7]!) * z || z;
  }
  const l = Math.hypot(x, y, z) || 1;
  return { axe: [x / l, y / l, z / l], angle };
}

/** Normale de chaque face dans le repère du dé (celle que lit le shader). */
export const NORMALES: Record<number, readonly [number, number, number]> = {
  1: [0, 0, 1],
  6: [0, 0, -1],
  2: [1, 0, 0],
  5: [-1, 0, 0],
  3: [0, 1, 0],
  4: [0, -1, 0],
};

/** Les 24 rotations du cube. */
export const ROT24: readonly number[][] = (() => {
  const out: number[][] = [];
  const vus = new Set<string>();
  const q = [0, 1, 2, 3].map((k) => (k * Math.PI) / 2);
  for (const a of q)
    for (const b of q)
      for (const c of q)
        for (const m of [mul(rotX(a), mul(rotY(b), rotZ(c))), mul(rotY(a), mul(rotX(b), rotZ(c)))]) {
          const r = m.map((v) => Math.round(v) + 0);
          const k = r.join();
          if (!vus.has(k)) {
            vus.add(k);
            out.push(r);
          }
        }
  return out;
})();

/** Une rotation « à plat » qui envoie la face `v` sur la direction `w` (variante `k`). */
export function rotationVers(v: number, w: readonly number[], k: number): number[] {
  const n = NORMALES[v] ?? NORMALES[1]!;
  const candidats = ROT24.filter((m) => {
    const r = appliquer(m, n);
    return Math.abs(r[0] - w[0]!) + Math.abs(r[1] - w[1]!) + Math.abs(r[2] - w[2]!) < 1e-6;
  });
  return candidats[((k % candidats.length) + candidats.length) % candidats.length]!;
}

export function orientation(v: number, k: number): number[] {
  return rotationVers(v, [0, 0, 1], k);
}

/** La face tournée vers le haut. */
export function faceDessus(R: M3): number {
  let best = -Infinity;
  let face = 1;
  for (const [v, n] of Object.entries(NORMALES)) {
    const z = appliquer(R, n)[2];
    if (z > best) {
      best = z;
      face = Number(v);
    }
  }
  return face;
}

/** Rayon des arêtes, en demi-côté : le même que le shader. */
export const ARRONDI = 0.2;

/** Hauteur du centre d'un dé posé dans cette orientation, en demi-côtés : il ne traverse jamais la fonte. */
export function support(R: M3): number {
  return (1 - ARRONDI) * (Math.abs(R[6]!) + Math.abs(R[7]!) + Math.abs(R[8]!)) + ARRONDI;
}

/** Le lacet d'un dé posé à plat : l'axe local qui reste horizontal. */
export function lacet(R: M3): number {
  for (const c of [0, 1, 2]) {
    const v = [R[c]!, R[3 + c]!, R[6 + c]!];
    if (Math.abs(v[2]!) < 0.3) return Math.atan2(v[1]!, v[0]!);
  }
  return 0;
}

/** Redresse le lacet au quart de tour le plus proche : un dé rangé est droit dans son compartiment. */
export function redresse(R: M3): number[] {
  const q = Math.PI / 2;
  const y = lacet(R);
  let d = -(((y % q) + q) % q);
  if (d < -q / 2) d += q;
  return mul(rotZ(d), R);
}

/**
 * La rotation « à plat » la plus proche : un dé tenu en l'air qu'on repose
 * sans le lancer doit finir sur une face, jamais en équilibre sur une arête.
 */
export function aplatir(R: M3): number[] {
  let best = ROT24[0]!;
  let score = -Infinity;
  for (const M of ROT24) {
    let tr = 0;
    for (let k = 0; k < 9; k++) tr += M[k]! * R[k]!;
    if (tr > score) {
      score = tr;
      best = M;
    }
  }
  return [...best];
}

/* ------------------------------------------------------------------ */
/* Aléa reproductible                                                  */
/* ------------------------------------------------------------------ */

export function alea(graine: number): () => number {
  let s = (Math.imul(graine | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Poses et mouvements                                                 */
/* ------------------------------------------------------------------ */

export interface Pose3 {
  x: number;
  y: number;
  /** Hauteur du centre. Posé à plat : `DEMI`. */
  z: number;
  R: number[];
  /** Opacité : 0 hors de la table (dans la main), 1 sinon. */
  a: number;
}

export interface Mouvement3 {
  duree: number;
  at: (t: number) => Pose3;
}

const borne = (u: number): number => Math.min(1, Math.max(0, u));
const lisse = (u: number): number => {
  const v = borne(u);
  return v * v * (3 - 2 * v);
};
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;

/** Un dé posé à plat à cet endroit. */
export function posee(x: number, y: number, R: number[]): Pose3 {
  return { x, y, z: support(R) * DEMI, R, a: 1 };
}

/** Le temps du ramassage : le dé quitte la fonte et monte. */
export const RAMASSAGE_MS = SCOOP_MS;

/** L'axe et la vitesse du dé tenu en l'air, tirés de sa graine. */
function tournoi(graine: number): { axe: number[]; w: number } {
  const r = alea(graine * 7 + 3);
  const a = [r() - 0.5, r() - 0.5, r() - 0.5];
  const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
  return { axe: a.map((v) => v / l), w: (0.011 + 0.006 * r()) * (r() < 0.5 ? -1 : 1) };
}

/**
 * Le dé à relancer quitte la fonte et tourne en l'air, à partir d'où il est.
 *
 * Il dure aussi longtemps qu'on veut : passé le ramassage, il flotte et tourne
 * jusqu'à ce que le serveur réponde. Il glisse un peu vers la main.
 */
export function ramasser(de: Pose3, graine: number, duree: number): Mouvement3 {
  const { axe, w } = tournoi(graine);
  const r = alea(graine * 13 + 5);
  const cible = {
    x: de.x + (MAIN.x - de.x) * (0.18 + 0.08 * r()),
    y: de.y + (MAIN.y - de.y) * (0.18 + 0.08 * r()) - 20,
    z: DEMI + 96 + 24 * r(),
  };
  const tourne = (t: number): number => {
    const rampe = 120;
    return w * (t < rampe ? (t * t) / (2 * rampe) : t - rampe / 2);
  };
  return {
    duree,
    at(t) {
      const tt = Math.min(Math.max(0, t), duree);
      const e = 1 - (1 - borne(tt / RAMASSAGE_MS)) ** 3;
      const flotte = tt > RAMASSAGE_MS ? 4 * Math.sin((tt - RAMASSAGE_MS) / 95) : 0;
      return {
        x: lerp(de.x, cible.x, e),
        y: lerp(de.y, cible.y, e),
        z: lerp(de.z, cible.z, e) + flotte,
        R: mul(rotAxe(axe, tourne(tt)), de.R),
        a: de.a + (1 - de.a) * e,
      };
    },
  };
}

/** La vitesse de rotation d'un dé en l'air, pour qu'un jet la prolonge sans à-coup. */
export function sensDuTournoi(graine: number): number {
  return Math.sign(tournoi(graine).w);
}

/** Les phases du jet (vol, rebond, petit rebond, roulis, arrêt), en part de sa durée. */
/**
 * Le premier contact tombe à `FIRST_CONTACT` du vol, comme pour le cube CSS :
 * c'est l'heure à laquelle les sons font toucher chaque dé
 * (`audio/declencheurs.ts`). Le reste garde les proportions de la maquette.
 */
const PHASES = [FIRST_CONTACT, ...[0.16, 0.08, 0.27, 0.12].map((p) => (p / 0.63) * (1 - FIRST_CONTACT))];

export interface Jet {
  de: Pose3;
  vers: { x: number; y: number };
  valeur: number;
  graine: number;
  duree: number;
  /** Le dé sort de la main : il apparaît dans les premières images. */
  fondu?: boolean;
}

/**
 * Le jet : vol, deux rebonds amortis, roulis d'un ou deux quarts de tour, arrêt.
 *
 * Il part exactement de la pose donnée — position **et** orientation : l'écart
 * d'orientation entre le dé tenu et le chemin du jet se résorbe pendant la
 * première moitié du vol. La hauteur du centre suit toujours le coin le plus
 * bas : le dé ne traverse jamais la fonte et se soulève quand il bascule sur
 * une arête.
 */
export function lancer({ de, vers, valeur, graine, duree, fondu = false }: Jet): Mouvement3 {
  const r = alea(graine);
  const [T1, T2, T3, T4] = PHASES.map((p) => p * duree) as [number, number, number, number, number];
  const Ts = T1 + T2 + T3;
  const z0 = Math.max(0, de.z - support(de.R) * DEMI);
  const dx = vers.x - de.x;
  const dy = vers.y - de.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  // Toujours au moins un quart de tour de roulis : la face tirée n'arrive qu'à l'arrêt.
  const quarts = r() < 0.6 ? 1 : 2;
  const roule = Math.min(quarts * DE * 0.98, dist * 0.55);
  const L3 = { x: vers.x - ux * roule, y: vers.y - uy * roule };
  const cote = (r() - 0.5) * 26;
  const P1 = { x: lerp(de.x, L3.x, 0.58) - uy * cote, y: lerp(de.y, L3.y, 0.58) + ux * cote };
  const P2 = { x: lerp(de.x, L3.x, 0.86) - uy * cote * 0.4, y: lerp(de.y, L3.y, 0.86) + ux * cote * 0.4 };
  const psi0 = Math.atan2(-ux, uy);
  const thFin = (-quarts * Math.PI) / 2;
  const w = appliquer(rotX(-thFin), [0, 0, 1]).map(Math.round);
  const M = rotationVers(valeur, w, Math.floor(r() * 4));
  const axe = (() => {
    const a = [r() - 0.5, r() - 0.5, r() - 0.5];
    const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
    return a.map((v) => v / l);
  })();
  // Un tour à un tour et demi en l'air : au départ, moins de trente degrés
  // par image ; au-delà de quarante-cinq, un cube devient un stroboscope.
  const Phi = (1.0 + r() * 0.5) * Math.PI * 2;
  const derive = (r() - 0.5) * 1.1;
  const A1 = 90 + r() * 40;
  const chemin = (t: number): { R: number[]; x: number; y: number; hb: number } => {
    let x: number, y: number, hb = 0, th = 0;
    if (t < T1) {
      const u = t / T1;
      x = lerp(de.x, P1.x, u);
      y = lerp(de.y, P1.y, u);
      hb = z0 * (1 - u) + 4 * A1 * u * (1 - u);
    } else if (t < T1 + T2) {
      const u = (t - T1) / T2;
      x = lerp(P1.x, P2.x, u);
      y = lerp(P1.y, P2.y, u);
      hb = 4 * 30 * u * (1 - u);
    } else if (t < Ts) {
      const u = (t - T1 - T2) / T3;
      x = lerp(P2.x, L3.x, u);
      y = lerp(P2.y, L3.y, u);
      hb = 4 * 8 * u * (1 - u);
    } else if (t < Ts + T4) {
      const u = (t - Ts) / T4;
      const e = 1 - (1 - u) ** 2.2;
      x = lerp(L3.x, vers.x, e);
      y = lerp(L3.y, vers.y, e);
      th = thFin * e;
    } else {
      x = vers.x;
      y = vers.y;
      th = thFin;
    }
    const phi = t < Ts ? Phi * (1 - t / Ts) ** 1.5 : 0;
    const psi = psi0 + derive * lisse((t - T1) / (duree - T1));
    return { R: mul(rotZ(psi), mul(rotX(th), mul(rotAxe(axe, phi), M))), x, y, hb };
  };
  // L'écart d'orientation au départ, résorbé pendant la première moitié du vol.
  const ecart = axeAngle(mul(de.R, transposee(chemin(0).R)));
  return {
    duree,
    at(t) {
      const tt = Math.min(Math.max(0, t), duree);
      const c = chemin(tt);
      const s = lisse(tt / (duree * 0.5));
      const R = ecart.angle > 1e-6 ? mul(rotAxe(ecart.axe, ecart.angle * (1 - s)), c.R) : c.R;
      const a = fondu ? Math.min(1, de.a + tt / (duree * 0.08)) : 1;
      return { x: c.x, y: c.y, z: support(R) * DEMI + c.hb, R, a };
    },
  };
}

/**
 * Un glissement en arc d'une pose à l'autre, orientation comprise : ranger un
 * dé dans le casier, le rendre à la fonte, aligner les cinq dés d'un Yams.
 */
export function glisser(de: Pose3, vers: { x: number; y: number; R: number[]; z?: number }, duree: number, arc = 52): Mouvement3 {
  const ecart = axeAngle(mul(vers.R, transposee(de.R)));
  const zFin = vers.z ?? support(vers.R) * DEMI;
  return {
    duree,
    at(t) {
      const u = borne(t / duree);
      const e = 1 - (1 - u) ** 3;
      const R = mul(rotAxe(ecart.axe, ecart.angle * e), de.R);
      const base = lerp(de.z, zFin, e);
      return {
        x: lerp(de.x, vers.x, e),
        y: lerp(de.y, vers.y, e),
        z: Math.max(support(R) * DEMI, base + arc * Math.sin(Math.PI * Math.min(1, u * 1.05))),
        R,
        a: de.a + (1 - de.a) * e,
      };
    },
  };
}

/** Fin du tour : la main ramasse, le dé monte et s'efface sur place. */
export function partir(de: Pose3, duree: number): Mouvement3 {
  return {
    duree,
    at(t) {
      const u = borne(t / duree);
      const e = 1 - (1 - u) ** 3;
      return {
        x: lerp(de.x, MAIN.x, e * 0.25),
        y: lerp(de.y, MAIN.y, e * 0.25),
        z: de.z + 90 * e,
        R: de.R,
        a: de.a * (1 - lisse((u - 0.1) / 0.6)),
      };
    },
  };
}

/** Un petit saut sur place : la fête d'une belle main. */
export function sauter(de: Pose3, duree: number, hauteur: number, graine: number): Mouvement3 {
  const tour = (alea(graine)() - 0.5) * 0.6;
  return {
    duree,
    at(t) {
      const u = borne(t / duree);
      const R = mul(rotZ(tour * Math.sin(Math.PI * u)), de.R);
      return { x: de.x, y: de.y, z: de.z + 4 * hauteur * u * (1 - u), R, a: de.a };
    },
  };
}

/** Un dé immobile, le temps qu'on veut. */
export function rester(de: Pose3, duree: number): Mouvement3 {
  return { duree, at: () => de };
}

/* ------------------------------------------------------------------ */
/* Où les dés s'arrêtent                                               */
/* ------------------------------------------------------------------ */

/**
 * Les points d'arrivée d'un jet sur la fonte, tirés de sa graine.
 *
 * Écartés d'un dé et demi au moins, et rendus **de gauche à droite** : le dé
 * d'indice le plus petit se pose le plus à gauche, la main se lit toujours
 * dans l'ordre (R23).
 */
export function arrivees(graine: number, combien: number): { x: number; y: number }[] {
  const r = alea(graine * 31 + 17);
  const out: { x: number; y: number }[] = [];
  const marge = 92;
  for (let k = 0; k < combien; k++) {
    let best = { x: MARBRE.x + MARBRE.w / 2, y: MARBRE.y + MARBRE.h / 2 };
    let bestD = -1;
    for (let essai = 0; essai < 60; essai++) {
      const p = {
        x: MARBRE.x + marge + r() * (MARBRE.w - 2 * marge),
        y: MARBRE.y + marge + r() * (MARBRE.h - marge - 78),
      };
      const d = Math.min(1e9, ...out.map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
      if (d > DE * 1.55) {
        best = p;
        break;
      }
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    out.push(best);
  }
  return out.sort((a, b) => a.x - b.x);
}

/** La sortie de la main, pour le dé de rang `k` sur `n` : en éventail, sur deux rangs. */
export function sortieDeMain(k: number, n: number, graine: number): Pose3 {
  const r = alea(graine * 5 + 11);
  const perp = { x: -MAIN.dy, y: MAIN.dx };
  const pas = DE * 1.12;
  const o = (k - (n - 1) / 2) * pas * 0.88;
  const recul = (k % 2) * pas * 0.8;
  const R = mul(rotAxe([r() - 0.5, r() - 0.5, r() - 0.5].map((v, _, a) => v / (Math.hypot(...a) || 1)), r() * 6.28), ROT24[Math.floor(r() * 24)]!);
  const x = MAIN.x + perp.x * o - MAIN.dx * recul + (r() - 0.5) * 8;
  const y = MAIN.y + perp.y * o - MAIN.dy * recul + (r() - 0.5) * 8;
  return { x, y, z: support(R) * DEMI + 70 + (k % 2) * 70, R, a: 0 };
}

/** La rangée d'un Yams : les cinq dés alignés au milieu de la fonte, droits, face en haut. */
export function rangeeYams(index: number, valeur: number): { x: number; y: number; z: number; R: number[] } {
  const R = orientation(valeur, 0);
  return {
    x: MARBRE.x + MARBRE.w / 2 + (index - 2) * DE * 1.32,
    y: MARBRE.y + MARBRE.h * 0.6,
    z: DEMI + 46,
    R: redresse(R),
  };
}
