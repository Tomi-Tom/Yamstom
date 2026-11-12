import { describe, expect, it } from 'vitest';

import { SCOOP_MS, TUMBLE_MS, TUMBLE_STAGGER_MS } from './tokens.js';
import {
  cupPose,
  frontFace,
  landingRank,
  restPose,
  sample,
  scoopMotion,
  spinOf,
  throwMotion,
  windTo,
  type Pose,
} from './throw.js';

const FACES = [1, 2, 3, 4, 5, 6];
const FRAME = 1000 / 60;

/** Deux orientations égales à des tours entiers près. */
function sameAngles(a: Pose, b: Pose): boolean {
  const eq = (u: number, v: number) => Math.abs((((u - v) % 360) + 540) % 360 - 180) < 1e-6;
  return eq(a.rx, b.rx) && eq(a.ry, b.ry) && eq(a.rz, b.rz);
}

describe('frontFace', () => {
  it('reconnaît la face de repos de chaque valeur, travers compris', () => {
    for (const face of FACES) {
      for (const jitter of [-9, 0, 9]) expect(frontFace(restPose(face, jitter))).toBe(face);
    }
  });
});

describe('windTo', () => {
  it('tourne dans le sens demandé, d’au moins le minimum, et arrive sur le même angle', () => {
    for (const [from, to] of [
      [0, 90],
      [370, -90],
      [-45, 180],
    ] as const) {
      const up = windTo(from, to, 1, 200);
      expect(up - from).toBeGreaterThanOrEqual(200);
      expect(up - from).toBeLessThan(560);
      expect((((up - to) % 360) + 360) % 360).toBe(0);
      const down = windTo(from, to, -1, 200);
      expect(from - down).toBeGreaterThanOrEqual(200);
      expect((((down - to) % 360) + 360) % 360).toBe(0);
    }
  });
});

describe('le jet depuis le gobelet', () => {
  it('ne montre jamais la face finale à la première image', () => {
    for (let seed = 0; seed < 400; seed += 1) {
      for (const face of FACES) expect(frontFace(cupPose(seed, face))).not.toBe(face);
    }
  });

  it('part de la pose donnée et s’arrête exactement dans la case, sur la face tirée', () => {
    for (let seed = 0; seed < 60; seed += 1) {
      const face = FACES[seed % 6] ?? 1;
      const from = cupPose(seed, face);
      const to = restPose(face, (seed % 19) - 9);
      const motion = throwMotion({ from, to, seed, duration: TUMBLE_MS });
      expect(motion.at(0)).toEqual(from);
      const end = motion.at(TUMBLE_MS);
      expect(end.x).toBeCloseTo(0, 9);
      expect(end.y).toBeCloseTo(0, 9);
      expect(end.h).toBe(0);
      expect(sameAngles(end, to)).toBe(true);
      expect(frontFace(end)).toBe(face);
    }
  });

  it('tourne assez lentement pour qu’on suive les faces : moins de 32° par image', () => {
    for (let seed = 0; seed < 60; seed += 1) {
      const from = cupPose(seed, 6);
      const motion = throwMotion({ from, to: restPose(6, 0), seed, duration: TUMBLE_MS });
      const frames = sample(motion, FRAME);
      for (let at = 1; at < frames.length; at += 1) {
        const a = frames[at - 1]!.pose;
        const b = frames[at]!.pose;
        const step = Math.max(Math.abs(b.rx - a.rx), Math.abs(b.ry - a.ry), Math.abs(b.rz - a.rz));
        expect(step).toBeLessThan(32);
      }
    }
  });

  it('touche le tapis, rebondit, puis roule jusqu’à l’arrêt', () => {
    const motion = throwMotion({ from: cupPose(3, 2), to: restPose(2, 0), seed: 3, duration: 1000 });
    expect(motion.at(360).h).toBeCloseTo(0, 6);
    expect(motion.at(490).h).toBeGreaterThan(0.05);
    expect(motion.at(620).h).toBeCloseTo(0, 6);
    expect(motion.at(900).h).toBe(0);
    // Le roulis : posé, le dé glisse encore un peu vers sa case.
    expect(Math.abs(motion.at(900).x)).toBeGreaterThan(0);
  });
});

describe('le ramassage et la convergence', () => {
  it('part de la pose courante, sans saut', () => {
    const rest = restPose(4, 3);
    const scoop = scoopMotion(rest, 17, 2000);
    expect(scoop.at(0)).toEqual(rest);
    expect(scoop.at(SCOOP_MS).h).toBeGreaterThan(0.4);
  });

  it('ne fait pas tourner deux dés à la même vitesse', () => {
    const speeds = new Set([0, 1, 2, 3, 4].map((index) => spinOf(31 + index).wx.toFixed(3)));
    expect(speeds.size).toBe(5);
    for (let seed = 0; seed < 100; seed += 1) {
      const spin = spinOf(seed);
      expect(Math.max(Math.abs(spin.wx), Math.abs(spin.wy), Math.abs(spin.wz))).toBeLessThan(0.9);
    }
  });

  it('raccorde la réponse du serveur depuis la pose en l’air, dans le même sens de rotation', () => {
    const rest = restPose(1, 0);
    const scoop = scoopMotion(rest, 5, 2000);
    const spin = spinOf(5);
    for (const t of [10, 120, SCOOP_MS, 640]) {
      const here = scoop.at(t);
      const motion = throwMotion({ from: here, to: restPose(5, 2), seed: 5, duration: TUMBLE_MS, spin });
      expect(motion.at(0)).toEqual(here);
      const next = motion.at(FRAME);
      expect(Math.sign(next.rx - here.rx)).toBe(Math.sign(spin.wx));
      expect(frontFace(motion.at(TUMBLE_MS))).toBe(5);
    }
  });
});

describe('landingRank', () => {
  it('donne à chaque dé un rang distinct, reproductible, et pas toujours de gauche à droite', () => {
    let ordered = 0;
    for (let rollId = 1; rollId < 40; rollId += 1) {
      const ranks = [0, 1, 2, 3, 4].map((index) => landingRank(rollId, index));
      expect(new Set(ranks).size).toBe(5);
      if (ranks.join() === '0,1,2,3,4') ordered += 1;
      expect(landingRank(rollId, 2)).toBe(ranks[2]);
    }
    expect(ordered).toBeLessThan(5);
    // Le dernier dé se pose à 760 ms : la fourchette donnée par l'audit des règles.
    expect(TUMBLE_MS + 4 * TUMBLE_STAGGER_MS).toBe(760);
  });
});
