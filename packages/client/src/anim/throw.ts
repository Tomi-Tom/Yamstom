/**
 * Le jet d'un dé, précalculé : une trajectoire courte, sans moteur physique.
 *
 * Le dé était posé dans sa case puis tourné sur place : il **montrait sa face
 * finale dès la première image**, restait gelé pendant son décalage, et faisait
 * deux à trois tours en cent millisecondes — un stroboscope, pas un dé qui
 * roule (audit de la table, § 1.2). Il n'avait par ailleurs aucun trajet : il
 * tombait de vingt-cinq pixels dans sa propre case.
 *
 * Ici, un jet est une fonction du temps qui rend une **pose** : où est le dé sur
 * le tapis, à quelle hauteur, et comment il est tourné. Elle est pure — la
 * même graine donne le même jet chez tous les joueurs — et c'est elle qu'on
 * échantillonne pour fabriquer les images-clés WAAPI (`Die.tsx`). Comme elle
 * est connue, on sait toujours où se trouve un dé en plein vol : un jet peut en
 * relayer un autre **depuis la pose courante**, sans téléportation. C'est ce
 * qui permet au dé de partir au clic, avant la réponse du serveur, puis de
 * converger vers la face tirée quand elle arrive (R132 : aucune valeur n'est
 * tirée côté client).
 *
 * Les distances sont en **côtés de dé** (la taille change d'un écran à l'autre,
 * le geste non), les angles en degrés, les durées en millisecondes. Le repère
 * est celui de la feuille vue de dessus : `x` vers la droite, `y` vers le bas,
 * `h` la hauteur au-dessus du tapis, vers l'œil.
 */

import { SCOOP_MS } from './tokens.js';
import { faceSpin, seeded } from '../lib/table.js';

export interface Pose {
  /** Décalage horizontal par rapport à la case, en côtés de dé. */
  x: number;
  /** Décalage vertical (vers le bas de l'écran), en côtés de dé. */
  y: number;
  /** Hauteur au-dessus du tapis, en côtés de dé. 0 = posé. */
  h: number;
  /** Rotations du cube, appliquées dans l'ordre Z, X, Y (celui de `dice.css`). */
  rz: number;
  rx: number;
  ry: number;
}

export interface Motion {
  /** Durée du mouvement, en millisecondes. */
  duration: number;
  /** La pose au temps `t` (bornée à [0, duration]). */
  at: (t: number) => Pose;
}

/** Les angles de repos d'une face : ceux que pose `dice.css` hors animation. */
export function restPose(value: number, jitter: number): Pose {
  const spin = faceSpin(value);
  return { x: 0, y: 0, h: 0, rz: jitter, rx: spin.x, ry: spin.y };
}

/* ------------------------------------------------------------------ */
/* Quelle face regarde l'œil                                           */
/* ------------------------------------------------------------------ */

type Vec = readonly [number, number, number];

/** Normale de chaque face, telle que `dice.css` la colle sur le cube. */
const NORMALS: Record<number, Vec> = {
  1: [0, 0, 1],
  6: [0, 0, -1],
  3: [1, 0, 0],
  4: [-1, 0, 0],
  5: [0, -1, 0],
  2: [0, 1, 0],
};

const RAD = Math.PI / 180;

/** Une image à 60 i/s. */
const FRAME_MS = 1000 / 60;

/** Applique `rotateZ(rz) rotateX(rx) rotateY(ry)` (convention CSS) à un vecteur. */
function rotate(pose: Pick<Pose, 'rx' | 'ry' | 'rz'>, [x0, y0, z0]: Vec): Vec {
  // rotateY d'abord (le plus à droite de la liste s'applique en premier).
  const cy = Math.cos(pose.ry * RAD);
  const sy = Math.sin(pose.ry * RAD);
  const x1 = x0 * cy + z0 * sy;
  const y1 = y0;
  const z1 = -x0 * sy + z0 * cy;
  const cx = Math.cos(pose.rx * RAD);
  const sx = Math.sin(pose.rx * RAD);
  const x2 = x1;
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;
  const cz = Math.cos(pose.rz * RAD);
  const sz = Math.sin(pose.rz * RAD);
  return [x2 * cz - y2 * sz, x2 * sz + y2 * cz, z2];
}

/** La face tournée vers le spectateur dans cette orientation. */
export function frontFace(pose: Pick<Pose, 'rx' | 'ry' | 'rz'>): number {
  let best = 1;
  let bestZ = -Infinity;
  for (const [face, normal] of Object.entries(NORMALS)) {
    const z = rotate(pose, normal)[2];
    if (z > bestZ) {
      bestZ = z;
      best = Number(face);
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Courbes                                                             */
/* ------------------------------------------------------------------ */

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));

/** Freinage : vitesse initiale `power`, nulle à l'arrivée. */
const easeOut = (u: number, power: number): number => 1 - (1 - clamp01(u)) ** power;

/** Un tirage centré dans [-1, 1), propre à un dé et à un usage. */
const signed = (seed: number, salt: number): number => seeded(seed * 97 + salt) * 2 - 1;

/**
 * Ramène `to` à l'équivalent (à un tour près) qui fait tourner de `from` dans le
 * sens `direction`, d'au moins `min` degrés et de moins de `min + 360`.
 *
 * Le cube finit donc exactement sur la face voulue — des tours entiers ne
 * changent rien à l'orientation — en tournant autant qu'on le décide.
 */
export function windTo(from: number, to: number, direction: 1 | -1 | 0, min: number): number {
  if (direction === 0) {
    // Sens libre : le plus court des deux qui tourne d'au moins `min`.
    const up = windTo(from, to, 1, min);
    const down = windTo(from, to, -1, min);
    return up - from <= from - down ? up : down;
  }
  let delta = to - from;
  if (direction > 0) {
    while (delta < min) delta += 360;
    while (delta >= min + 360) delta -= 360;
  } else {
    while (delta > -min) delta -= 360;
    while (delta <= -(min + 360)) delta += 360;
  }
  return from + delta;
}

/* ------------------------------------------------------------------ */
/* Le ramassage : le dé quitte sa case et tourne en l'air              */
/* ------------------------------------------------------------------ */

/** Vitesses de rotation du ramassage, en degrés par milliseconde. */
export interface Spin {
  wx: number;
  wy: number;
  wz: number;
}

/**
 * La rotation de chaque dé est tirée de sa graine : ni la même vitesse, ni le
 * même axe, ni le même sens. Le culbutage optimiste faisait tourner tous les
 * dés en parfaite synchronie, « comme un carrousel » (audit, § 1.3).
 *
 * Moins de 0,9 °/ms, soit moins de quinze degrés par image : on voit passer
 * les faces, on ne lit pas un stroboscope.
 */
export function spinOf(seed: number): Spin {
  const sx = signed(seed, 11) >= 0 ? 1 : -1;
  const sy = signed(seed, 12) >= 0 ? 1 : -1;
  return {
    wx: sx * (0.55 + 0.3 * seeded(seed * 97 + 13)),
    wy: sy * (0.35 + 0.3 * seeded(seed * 97 + 14)),
    wz: 0.12 * signed(seed, 15),
  };
}

/** Le temps de montée en rotation : le dé ne part pas d'un coup sec. */
const SPIN_RAMP_MS = 120;

/** Angle parcouru après `t` ms à la vitesse `w`, rampe de départ comprise. */
function spun(w: number, t: number): number {
  const ramp = t < SPIN_RAMP_MS ? (t * t) / (2 * SPIN_RAMP_MS) : t - SPIN_RAMP_MS / 2;
  return w * ramp;
}

/**
 * Le dé à relancer quitte sa case, monte vers le gobelet et tourne en l'air.
 *
 * Le mouvement dure aussi longtemps qu'on veut (`duration`) : passé le
 * ramassage, le dé flotte à hauteur constante, en tournant, jusqu'à ce que le
 * serveur réponde. Il ne revient jamais à une orientation de départ fixe — il
 * part de celle qu'il avait (`from`).
 */
export function scoopMotion(from: Pose, seed: number, duration: number, index = 2): Motion {
  const spin = spinOf(seed);
  const target = {
    // Tous les dés glissent du même pas vers le gobelet, un peu plus écartés
    // en montant : ils ne se rattrapent pas l'un l'autre.
    x: 0.5 + 0.12 * (index - 2) + 0.05 * seeded(seed * 97 + 21),
    y: -0.18 + 0.2 * signed(seed, 22),
    h: 0.5 + 0.12 * seeded(seed * 97 + 23),
  };
  return {
    duration,
    at(t) {
      const time = Math.min(Math.max(0, t), duration);
      const e = easeOut(time / SCOOP_MS, 3);
      // Passé le ramassage, un léger flottement : un dé tenu en l'air n'est pas
      // vissé au plafond.
      const bob = time > SCOOP_MS ? 0.03 * Math.sin((time - SCOOP_MS) / 95) : 0;
      return {
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        h: from.h + (target.h - from.h) * e + bob,
        rx: from.rx + spun(spin.wx, time),
        ry: from.ry + spun(spin.wy, time),
        rz: from.rz + spun(spin.wz, time),
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Le jet : du gobelet (ou de la main) jusqu'à la case                 */
/* ------------------------------------------------------------------ */

/**
 * Les deux contacts avec le tapis, en fraction du jet, puis le roulis.
 *
 * Le premier est exporté : c'est l'heure où le dé touche le tapis, celle à
 * partir de laquelle son roulis peut s'entendre (`audio/declencheurs.ts`).
 */
export const FIRST_CONTACT = 0.36;
const SECOND_CONTACT = 0.62;
const LAST_HOP = 0.76;

/**
 * La hauteur au fil du jet : une chute, deux rebonds amortis, puis le roulis.
 *
 * La chute part d'un sommet (vitesse verticale nulle) : c'est le cas du dé qui
 * sort du gobelet, et celui du dé tenu en l'air pendant l'attente du serveur.
 */
function heightAt(u: number, h0: number, bounce: number): number {
  if (u <= FIRST_CONTACT) {
    const s = u / FIRST_CONTACT;
    return h0 * (1 - s * s);
  }
  if (u <= SECOND_CONTACT) {
    const s = (u - FIRST_CONTACT) / (SECOND_CONTACT - FIRST_CONTACT);
    return bounce * 4 * s * (1 - s);
  }
  if (u <= LAST_HOP) {
    const s = (u - SECOND_CONTACT) / (LAST_HOP - SECOND_CONTACT);
    return bounce * 0.22 * 4 * s * (1 - s);
  }
  return 0;
}

export interface ThrowOptions {
  /** Pose de départ : la sortie du gobelet, ou la pose courante d'un dé en l'air. */
  from: Pose;
  /** Pose d'arrivée : la case, sur la face tirée. */
  to: Pose;
  seed: number;
  duration: number;
  /**
   * Sens de rotation à conserver, quand le dé tournait déjà.
   *
   * Un dé qui tournait vers la gauche ne repart pas vers la droite à la
   * réponse du serveur : c'est ce qui rend le raccord invisible.
   */
  spin?: Spin;
}

/**
 * Le jet proprement dit : trajet, rebonds, roulis, arrêt dans la case.
 *
 * Le dé avance de moins en moins vite (freinage du tapis), et sa rotation suit
 * le même freinage. Elle reste sous un tour et demi : à 500 ms, on doit pouvoir
 * suivre les faces qui passent. La face tirée n'est atteinte qu'à l'arrêt.
 */
export function throwMotion({ from, to, seed, duration, spin }: ThrowOptions): Motion {
  // Sans rotation en cours, le sens est libre : on prend le plus court, ce qui
  // borne le culbutage à un tour (X) et trois quarts de tour (Y). Avec une
  // rotation en cours, on la prolonge dans son sens.
  const sense = (w: number | undefined): 1 | -1 | 0 => (w === undefined ? 0 : w >= 0 ? 1 : -1);
  const rx = windTo(from.rx, to.rx, sense(spin?.wx), 180 + 60 * seeded(seed * 97 + 34));
  const ry = windTo(from.ry, to.ry, sense(spin?.wy), 90 + 60 * seeded(seed * 97 + 35));
  const rz = windTo(from.rz, to.rz, sense(spin?.wz), 10);
  // Le freinage de chaque axe est réglé pour que la première image ne tourne
  // pas de plus de 26° : au-delà de 45°, un cube devient un stroboscope.
  const power = (delta: number): number =>
    Math.min(2.3, Math.max(1.3, (26 * duration) / (FRAME_MS * Math.max(1, Math.abs(delta)))));
  const px = power(rx - from.rx);
  const py = power(ry - from.ry);
  const pz = power(rz - from.rz);
  const bounce = Math.min(0.24, 0.12 + 0.2 * from.h) * (0.85 + 0.3 * seeded(seed * 97 + 36));
  return {
    duration,
    at(t) {
      const u = clamp01(t / duration);
      const travel = easeOut(u, 2.1);
      return {
        x: from.x + (to.x - from.x) * travel,
        y: from.y + (to.y - from.y) * travel,
        h: to.h + heightAt(u, from.h - to.h, bounce),
        rx: from.rx + (rx - from.rx) * easeOut(u, px),
        ry: from.ry + (ry - from.ry) * easeOut(u, py),
        rz: from.rz + (rz - from.rz) * easeOut(u, pz),
      };
    },
  };
}

/**
 * La sortie du gobelet, pour le premier lancer du tour.
 *
 * Les cinq dés partent du bord droit de la scène, en grappe, **décalés d'un
 * même vecteur** : ils voyagent côte à côte et ne se croisent pas. Leur
 * orientation de départ est tirée de la graine, et n'est jamais la face finale.
 */
export function cupPose(seed: number, finalFace: number, index = 2): Pose {
  const pose: Pose = {
    // La grappe s'écarte un peu en sortant (0,2 côté de plus par rang) : en
    // l'air, les dés sont plus près de l'œil, donc plus gros, et se
    // toucheraient s'ils gardaient l'écart du tapis.
    x: 1.7 + 0.2 * (index - 2) + 0.12 * signed(seed, 41),
    y: -0.35 + 0.15 * signed(seed, 42),
    h: 0.95 + 0.15 * seeded(seed * 97 + 43),
    rx: Math.round(360 * seeded(seed * 97 + 44)),
    ry: Math.round(360 * seeded(seed * 97 + 45)),
    rz: Math.round(360 * seeded(seed * 97 + 46)),
  };
  // Une orientation au hasard tombe une fois sur six sur la bonne face : la
  // première image dirait alors la réponse. On la tourne d'un quart, sur un
  // axe puis sur l'autre si le premier quart n'a pas suffi.
  for (let tries = 0; frontFace(pose) === finalFace && tries < 4; tries += 1) {
    if (tries % 2 === 0) pose.rx += 90;
    else pose.ry += 90;
  }
  return pose;
}

/**
 * L'ordre dans lequel les dés se posent, tiré du jet.
 *
 * Toujours de gauche à droite, ce serait une vague mécanique. Le rang donne la
 * durée du vol : `TUMBLE_MS + rang × TUMBLE_STAGGER_MS`. Tous partent ensemble
 * — aucun n'attend, figé, son tour de partir.
 */
export function landingRank(rollId: number, index: number, count = 5): number {
  const order = Array.from({ length: count }, (_, at) => at).sort(
    (a, b) => seeded(rollId * 131 + a) - seeded(rollId * 131 + b),
  );
  return order.indexOf(index);
}

/** Échantillonne un mouvement : une pose toutes les `step` ms, bornes comprises. */
export function sample(motion: Motion, step: number): { t: number; pose: Pose }[] {
  const count = Math.max(2, Math.ceil(motion.duration / step) + 1);
  return Array.from({ length: count }, (_, at) => {
    const t = (motion.duration * at) / (count - 1);
    return { t, pose: motion.at(t) };
  });
}
