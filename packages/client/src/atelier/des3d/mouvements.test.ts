import { describe, expect, it } from 'vitest';

import { DE, DEMI, MARBRE } from '../geometrie.js';
import {
  aplatir,
  arrivees,
  axeAngle,
  faceDessus,
  glisser,
  lancer,
  mul,
  orientation,
  posee,
  ramasser,
  rotAxe,
  ROT24,
  sortieDeMain,
  support,
  type Mouvement3,
  type Pose3,
} from './mouvements.js';

const proche = (a: Pose3, b: Pose3, eps = 1e-6): boolean =>
  Math.abs(a.x - b.x) < eps &&
  Math.abs(a.y - b.y) < eps &&
  Math.abs(a.z - b.z) < eps &&
  a.R.every((v, i) => Math.abs(v - b.R[i]!) < eps);

function jamaisSousLaFonte(m: Mouvement3): boolean {
  for (let t = 0; t <= m.duree; t += 5) {
    const p = m.at(t);
    if (p.z < support(p.R) * DEMI - 1e-6) return false;
  }
  return true;
}

describe('l’algèbre du cube', () => {
  it('connaît ses 24 rotations', () => {
    expect(ROT24).toHaveLength(24);
  });

  it('retrouve l’axe et l’angle d’une rotation, demi-tour compris', () => {
    for (const angle of [0.3, 1.2, 2.9, Math.PI]) {
      const axe = [0.48, -0.6, 0.64];
      const l = Math.hypot(...axe);
      const m = rotAxe(axe.map((v) => v / l), angle);
      const { axe: a, angle: b } = axeAngle(m);
      const m2 = rotAxe(a, b);
      m.forEach((v, i) => expect(m2[i]).toBeCloseTo(v, 4));
    }
  });

  it('pose chaque face en haut', () => {
    for (let v = 1; v <= 6; v++) for (let k = 0; k < 4; k++) expect(faceDessus(orientation(v, k))).toBe(v);
  });
});

describe('le jet', () => {
  it('finit sur la face tirée par le serveur, à l’endroit prévu', () => {
    for (let graine = 1; graine < 200; graine++) {
      const valeur = 1 + (graine % 6);
      const de = sortieDeMain(graine % 5, 5, graine);
      const m = lancer({ de, vers: { x: 700, y: 400 }, valeur, graine, duree: 740 + (graine % 5) * 65, fondu: true });
      const fin = m.at(m.duree);
      expect(faceDessus(fin.R)).toBe(valeur);
      expect(fin.x).toBeCloseTo(700, 6);
      expect(fin.y).toBeCloseTo(400, 6);
      expect(fin.z).toBeCloseTo(DEMI, 4);
    }
  });

  it('part exactement de la pose du dé tenu en l’air : aucune téléportation', () => {
    for (let graine = 1; graine < 60; graine++) {
      const repos = posee(600 + graine, 300, orientation(1 + (graine % 6), graine));
      const enLair = ramasser(repos, graine, 3200);
      expect(proche(enLair.at(0), repos)).toBe(true);
      // Le serveur répond tard : le dé est repris où il est, quand il est.
      const tenu = enLair.at(170 + graine * 23);
      const m = lancer({ de: tenu, vers: { x: 900, y: 500 }, valeur: 4, graine, duree: 800 });
      expect(proche(m.at(0), tenu, 1e-6)).toBe(true);
    }
  });

  it('ne passe jamais sous la fonte', () => {
    for (let graine = 1; graine < 80; graine++) {
      const de = sortieDeMain(graine % 5, 5, graine);
      expect(jamaisSousLaFonte(lancer({ de, vers: { x: 800, y: 300 }, valeur: 6, graine, duree: 900 }))).toBe(true);
    }
  });

  it('ne montre pas la face tirée avant le roulis final', () => {
    for (let graine = 1; graine < 120; graine++) {
      const valeur = 1 + (graine % 6);
      const duree = 1000;
      const m = lancer({ de: sortieDeMain(2, 5, graine), vers: { x: 700, y: 400 }, valeur, graine, duree });
      // Début du roulis (après vol et rebonds) : la face tirée est encore de côté.
      expect(faceDessus(m.at(duree * 0.6).R)).not.toBe(valeur);
    }
  });

  it('tourne de moins de quarante-cinq degrés d’une image à l’autre', () => {
    let pire = 0;
    for (let graine = 1; graine < 60; graine++) {
      const depart = graine % 2 ? sortieDeMain(graine % 5, 5, graine) : ramasser(posee(600, 300, orientation(2, graine)), graine, 3200).at(400);
      const m = lancer({ de: depart, vers: { x: 700 + graine, y: 400 }, valeur: 1 + (graine % 6), graine, duree: 740 });
      for (let t = 0; t + 16.7 <= m.duree; t += 16.7) {
        const a = m.at(t).R;
        const b = m.at(t + 16.7).R;
        pire = Math.max(pire, axeAngle(mul(b, [a[0]!, a[3]!, a[6]!, a[1]!, a[4]!, a[7]!, a[2]!, a[5]!, a[8]!])).angle);
      }
    }
    expect(pire).toBeLessThan(Math.PI / 4);
  });
});

describe('les arrivées', () => {
  it('restent sur la fonte, écartées, de gauche à droite', () => {
    for (let graine = 1; graine < 100; graine++) {
      const pts = arrivees(graine, 5);
      expect(pts).toHaveLength(5);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        expect(p.x).toBeGreaterThan(MARBRE.x + DEMI);
        expect(p.x).toBeLessThan(MARBRE.x + MARBRE.w - DEMI);
        expect(p.y).toBeGreaterThan(MARBRE.y + DEMI);
        expect(p.y).toBeLessThan(MARBRE.y + MARBRE.h - DEMI);
        if (i > 0) expect(p.x).toBeGreaterThanOrEqual(pts[i - 1]!.x);
        for (let j = 0; j < i; j++) expect(Math.hypot(p.x - pts[j]!.x, p.y - pts[j]!.y)).toBeGreaterThan(DE);
      }
    }
  });
});

describe('le dé reposé sans être lancé', () => {
  it('retombe à plat, sur une face', () => {
    for (let graine = 1; graine < 40; graine++) {
      const tenu = ramasser(posee(600, 300, orientation(3, graine)), graine, 3200).at(300 + graine * 37);
      const R = aplatir(tenu.R);
      expect(support(R)).toBeCloseTo(1, 6);
    }
  });
});

describe('le glissement', () => {
  it('part de la pose courante et arrive droit dans le casier', () => {
    const de = posee(700, 400, mul(rotAxe([0, 0, 1], 0.4), orientation(5, 1)));
    const vers = { x: 539, y: 930, R: orientation(5, 2) };
    const m = glisser(de, vers, 240);
    expect(proche(m.at(0), de)).toBe(true);
    const fin = m.at(240);
    expect(fin.x).toBeCloseTo(539, 6);
    fin.R.forEach((v, i) => expect(v).toBeCloseTo(vers.R[i]!, 6));
    expect(jamaisSousLaFonte(m)).toBe(true);
  });
});
