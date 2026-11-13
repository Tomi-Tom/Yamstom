/**
 * Les cinq dés en buis sur la fonte, en WebGL.
 *
 * Ce composant ne décide rien : il reçoit ce que `DiceScene` donnait aux cubes
 * CSS (valeurs montrées, garde, jet en cours, envol optimiste) et le met en
 * scène dans l'Atelier. Le moteur reste seul juge de la face ; la chorégraphie
 * reste celle du cube — départ au clic, jet relayé depuis la pose courante,
 * pose à l'heure que donne `pacing.ts` — avec de vrais volumes et de vraies
 * ombres.
 *
 * Chaque dé porte un bouton invisible posé sur lui, avec la même sémantique que
 * le cube : un interrupteur « dé 4, position 2, gardé ». Le clic, le clavier et
 * le lecteur d'écran passent par lui ; le dessin, lui, ne capte rien.
 *
 * On ne redessine que si un dé bouge ou si le survol change : au repos, la
 * carte graphique ne fait rien.
 */

import { memo, useEffect, useLayoutEffect, useRef, type JSX } from 'react';

import { landingRank } from '../anim/throw.js';
import { prefersReducedMotion, SWEEP_MS, TUMBLE_MS, TUMBLE_STAGGER_MS } from '../anim/tokens.js';
import { DEMI, MARBRE, placeCasier, projeter } from './geometrie.js';
import {
  alea,
  aplatir,
  arrivees,
  faceDessus,
  glisser,
  lancer,
  mul,
  orientation,
  partir,
  posee,
  ramasser,
  RAMASSAGE_MS,
  rangeeYams,
  redresse,
  rester,
  rotZ,
  sauter,
  sortieDeMain,
  type Mouvement3,
  type Pose3,
} from './des3d/mouvements.js';
import { creerRenduDes, REGLAGES, type RenduDes } from './des3d/rendu.js';

/** Combien de temps un dé peut tourner en l'air en attendant le serveur. */
const TENU_MS = 3200;

export interface DesAtelierProps {
  valeurs: readonly (number | null)[];
  gardes: readonly boolean[];
  /** Le dé a roulé au dernier jet (il n'était pas gardé). */
  rejoues: readonly boolean[];
  rollId: number;
  /** Le joueur vient de relancer : le dé part au clic, avant la réponse. */
  envol: readonly boolean[];
  interactif: boolean;
  lueurs: readonly boolean[];
  /** Le jet dont on fête le Yams : les dés sautent et s'alignent. `null` sinon. */
  yams: number | null;
  palier: 'moyen' | 'haut';
  echelle: number;
  /** Simple décor (le salon) : pas de boutons, rien à toucher. */
  decor?: boolean;
  onToggle: (index: number) => void;
  onSettled: (index: number, rollId: number) => void;
  /** Pas de WebGL : la table reprend le cube CSS. */
  onEchec: () => void;
}

interface Anim {
  m: Mouvement3;
  /** Pour les scripts de mesure : quel geste. */
  nom?: string;
  /** `NaN` : part à la prochaine image, `retard` ms plus tard (l'horloge des sons). */
  t0: number;
  retard?: number;
  /** Construit le mouvement à l'image où il part, depuis la pose de cet instant. */
  fabrique?: (t0: number) => Mouvement3;
  fin?: () => void;
}

interface Etat {
  pose: Pose3;
  anim: Anim | null;
  /** Tenu en l'air pendant l'attente du serveur. */
  tenu: (Anim & { graine: number; pris: boolean }) | null;
  /** Là où il repose sur la fonte, hors casier. */
  maison: { x: number; y: number };
  graine: number;
  leve: number;
  leveCible: number;
  lueur: number;
}

const NOMS = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six'];

function enchainer(premier: Mouvement3, suite: (fin: Pose3) => Mouvement3[]): Mouvement3 {
  const fin = premier.at(premier.duree);
  const autres = suite(fin);
  const tous = [premier];
  let p = fin;
  for (const f of autres) {
    tous.push(f);
    p = f.at(f.duree);
  }
  void p;
  const duree = tous.reduce((s, m) => s + m.duree, 0);
  return {
    duree,
    at(t) {
      let reste = Math.min(Math.max(0, t), duree);
      for (const m of tous) {
        if (reste <= m.duree) return m.at(reste);
        reste -= m.duree;
      }
      const der = tous[tous.length - 1]!;
      return der.at(der.duree);
    },
  };
}

function DesAtelierBase(props: DesAtelierProps): JSX.Element {
  const { valeurs, gardes, interactif, rollId, onToggle } = props;
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const boutons = useRef<(HTMLButtonElement | null)[]>([]);
  const rendu = useRef<RenduDes | null>(null);
  const sale = useRef(true);
  const p = useRef(props);
  p.current = props;

  const etats = useRef<Etat[] | null>(null);
  if (etats.current === null) {
    const places = arrivees(rollId, 5);
    etats.current = Array.from({ length: 5 }, (_, i) => {
      const v = valeurs[i] ?? null;
      const R = mul(rotZ((alea(rollId * 7 + i)() - 0.5) * 0.8), orientation(v ?? 1, i));
      const maison = places[i]!;
      const ici = gardes[i] === true ? placeCasier(i) : maison;
      const pose = posee(ici.x, ici.y, gardes[i] === true ? redresse(R) : R);
      if (v === null) pose.a = 0;
      return { pose, anim: null, tenu: null, maison, graine: 1 + i * 1.7, leve: 0, leveCible: 0, lueur: 0 };
    });
  }

  const precedent = useRef({
    rollId,
    valeurs: [...valeurs],
    gardes: [...gardes],
    envol: [...props.envol],
    yams: props.yams,
    lueurs: [...props.lueurs],
  });

  /* --- Le rendu WebGL ---------------------------------------------------- */
  useLayoutEffect(() => {
    const c = canvas.current;
    if (c === null) return;
    const r = creerRenduDes(c);
    if (r === null) {
      p.current.onEchec();
      return;
    }
    rendu.current = r;
    sale.current = true;
    return () => {
      r.liberer();
      rendu.current = null;
    };
  }, []);

  useEffect(() => {
    rendu.current?.dimensionner(props.echelle, REGLAGES[props.palier]);
    sale.current = true;
  }, [props.echelle, props.palier]);

  /* --- La boucle ----------------------------------------------------------- */
  useEffect(() => {
    // Pour les scripts de mesure : les poses visibles, image par image.
    (globalThis as { __posesDes?: () => readonly Pose3[] }).__posesDes = () =>
      etats.current?.map((e) => ({ ...e.pose, quoi: e.anim?.nom ?? (e.tenu ? 'tenu' : '') })) ?? [];
    let id = 0;
    const pas = (now: number) => {
      id = requestAnimationFrame(pas);
      const liste = etats.current;
      if (liste === null) return;
      let bouge = false;
      for (let i = 0; i < liste.length; i++) {
        const e = liste[i]!;
        const a = e.anim;
        if (a !== null && Number.isNaN(a.t0)) {
          a.t0 = now + (a.retard ?? 0);
          if (a.fabrique) a.m = a.fabrique(a.t0);
        }
        if (a !== null && now >= a.t0) {
          const t = now - a.t0;
          e.pose = a.m.at(Math.min(t, a.m.duree));
          if (t >= a.m.duree) {
            e.anim = null;
            a.fin?.();
          }
          bouge = true;
        } else if (e.tenu !== null) {
          e.pose = e.tenu.m.at(Math.min(now - e.tenu.t0, e.tenu.m.duree));
          bouge = true;
        }
        if (Math.abs(e.leve - e.leveCible) > 0.05) {
          e.leve += (e.leveCible - e.leve) * (prefersReducedMotion() ? 1 : 0.3);
          bouge = true;
        }
        const b = boutons.current[i];
        if (b && bouge) {
          const s = projeter(e.pose.x, e.pose.y, e.pose.z);
          b.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
        }
      }
      if ((bouge || sale.current) && rendu.current) {
        rendu.current.dessiner(
          liste.map((e) => ({ pose: e.pose, graine: e.graine, leve: e.leve, lueur: e.lueur })),
          REGLAGES[p.current.palier],
        );
        sale.current = false;
      }
    };
    id = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(id);
  }, []);

  /* --- Les changements de la scène ---------------------------------------- */
  useLayoutEffect(() => {
    const liste = etats.current!;
    const avant = precedent.current;
    const now = performance.now();
    const reduit = prefersReducedMotion();
    const ou = (i: number): { x: number; y: number } => (gardes[i] === true ? placeCasier(i) : liste[i]!.maison);
    const courante = (e: Etat): Pose3 => {
      if (e.anim !== null && now >= e.anim.t0) return e.anim.m.at(Math.min(now - e.anim.t0, e.anim.m.duree));
      if (e.tenu !== null) return e.tenu.m.at(Math.min(now - e.tenu.t0, e.tenu.m.duree));
      return e.pose;
    };
    const signaler = (i: number, id: number) => p.current.onSettled(i, id);

    /* 1. Un nouveau jet. */
    if (rollId !== avant.rollId) {
      const lances = [0, 1, 2, 3, 4].filter((i) => valeurs[i] != null && props.rejoues[i] === true);
      const places = arrivees(rollId, lances.length);
      lances.forEach((i, k) => {
        liste[i]!.maison = places[k]!;
      });
      for (let i = 0; i < 5; i++) {
        const e = liste[i]!;
        const v = valeurs[i] ?? null;
        if (v === null) {
          e.tenu = null;
          e.anim = e.pose.a > 0 ? { nom: 'partir', m: partir(courante(e), SWEEP_MS), t0: now } : null;
          signaler(i, rollId);
          continue;
        }
        if (props.rejoues[i] !== true) {
          signaler(i, rollId);
          continue;
        }
        const k = lances.indexOf(i);
        const vers = liste[i]!.maison;
        const duree = TUMBLE_MS + landingRank(rollId, i) * TUMBLE_STAGGER_MS;
        const graine = rollId * 31 + i;
        const id = rollId;
        const fin = () => {
          e.tenu = null;
          if (faceDessus(e.pose.R) !== v) console.warn('Dé', i + 1, ': face montrée', faceDessus(e.pose.R), '≠ tirage', v);
          signaler(i, id);
        };
        if (reduit) {
          // Mouvement réduit : le dé s'efface et réapparaît posé.
          const depart = courante(e);
          const arrivee = posee(vers.x, vers.y, mul(rotZ((alea(graine)() - 0.5) * 0.8), orientation(v, graine)));
          e.tenu = null;
          e.anim = {
            nom: 'reduit',
            m: enchainer({ duree: 100, at: (t) => ({ ...depart, a: depart.a * (1 - t / 100) }) }, () => [
              { duree: 160, at: (t) => ({ ...arrivee, a: t / 160 }) },
            ]),
            t0: now,
            fin,
          };
          continue;
        }
        // De la main seulement si le dé n'est plus visible : un dé du tour
        // précédent qui finit de partir (latence, envois groupés) est repris
        // là où il est, jamais escamoté vers la main.
        const depuisLaMain = (avant.valeurs[i] ?? null) === null && courante(e).a < 0.05;
        if (depuisLaMain && e.tenu === null) {
          e.anim = { nom: 'main', m: lancer({ de: sortieDeMain(k, lances.length, graine), vers, valeur: v, graine, duree, fondu: true }), t0: NaN, fin };
          continue;
        }
        if (e.tenu === null) e.tenu = { m: ramasser(courante(e), graine + 7, TENU_MS), t0: now, graine: graine + 7, pris: false };
        const tenu = e.tenu;
        const ecoule = now - tenu.t0;
        // Un dé à peine ramassé finit de monter, mais il se pose à l'heure du moteur.
        const lacher = Math.max(ecoule, RAMASSAGE_MS);
        const retard = lacher - ecoule;
        const vol = Math.max(Math.round(TUMBLE_MS * 0.6), duree - retard);
        tenu.pris = true;
        // Le jet part à la prochaine image, comme le cube CSS et comme les sons
        // qui le suivent (`audio/declencheurs.ts`).
        const jet = (t0: number) =>
          lancer({ de: tenu.m.at(Math.max(lacher, t0 - tenu.t0)), vers, valeur: v, graine, duree: vol });
        e.anim = { nom: 'jet', m: jet(now + retard), t0: NaN, retard, fabrique: jet, fin };
      }
    } else {
      /* 2. L'envol optimiste, et son retour si le serveur ne répond pas. */
      for (let i = 0; i < 5; i++) {
        const e = liste[i]!;
        const veut = props.envol[i] === true;
        if (veut && !avant.envol[i] && valeurs[i] != null && e.tenu === null && !reduit) {
          e.anim = null;
          e.tenu = { m: ramasser(courante(e), rollId * 31 + i + 1009, TENU_MS), t0: now, graine: rollId * 31 + i + 1009, pris: false };
        } else if (!veut && avant.envol[i] && e.tenu !== null && !e.tenu.pris) {
          const depart = courante(e);
          e.tenu = null;
          const cible = ou(i);
          e.anim = { nom: 'retour', m: glisser(depart, { x: cible.x, y: cible.y, R: aplatir(depart.R) }, TUMBLE_MS * 0.6), t0: now };
        }
      }
    }

    /* 3. La garde : le dé gagne son compartiment, ou revient sur la fonte. */
    for (let i = 0; i < 5; i++) {
      const e = liste[i]!;
      if (valeurs[i] == null || gardes[i] === avant.gardes[i] || e.tenu !== null) continue;
      if (e.anim !== null && rollId !== avant.rollId) continue;
      const depart = courante(e);
      if (gardes[i] === true) {
        const c = placeCasier(i);
        e.anim = { nom: 'casier', m: glisser(depart, { x: c.x, y: c.y, R: aplatir(depart.R) }, reduit ? 120 : 340), t0: now };
      } else {
        let cible = e.maison;
        const pris = liste.some((o, j) => j !== i && gardes[j] !== true && Math.hypot(o.maison.x - cible.x, o.maison.y - cible.y) < 110);
        if (pris) {
          cible = { x: MARBRE.x + 120 + ((i * 167) % (MARBRE.w - 240)), y: MARBRE.y + MARBRE.h - 140 };
          e.maison = cible;
        }
        e.anim = { nom: 'fonte', m: glisser(depart, { x: cible.x, y: cible.y, R: mul(rotZ((alea(i + rollId)() - 0.5) * 0.5), depart.R) }, reduit ? 120 : 320), t0: now };
      }
    }

    /* 4. Le Yams : les cinq dés sautent et s'alignent, puis regagnent leur place. */
    if (props.yams !== null && props.yams !== avant.yams && !reduit) {
      for (let i = 0; i < 5; i++) {
        const e = liste[i]!;
        const v = valeurs[i];
        if (v == null) continue;
        const rang = rangeeYams(i, v);
        const depart = courante(e);
        const retour = ou(i);
        e.anim = {
          nom: 'yams',
          m: enchainer(glisser(depart, rang, 380, 150), (fin) => [
            rester(fin, 1500),
            glisser(fin, { x: retour.x, y: retour.y, R: fin.R }, 320, 60),
          ]),
          t0: now + i * 40,
        };
      }
    }

    /* 5. Une belle main plus modeste : les dés qui la font sautent. */
    for (let i = 0; i < 5; i++) {
      const e = liste[i]!;
      const allume = props.lueurs[i] === true;
      e.lueur = allume ? 1 : 0;
      if (allume && !avant.lueurs[i] && props.yams === null && !reduit && e.anim === null) {
        e.anim = { nom: 'saut', m: sauter(courante(e), 420, 26, rollId + i), t0: now + i * 45 };
      }
    }

    precedent.current = {
      rollId,
      valeurs: [...valeurs],
      gardes: [...gardes],
      envol: [...props.envol],
      yams: props.yams,
      lueurs: [...props.lueurs],
    };
    sale.current = true;
  });

  return (
    <div className="des-atelier">
      <canvas ref={canvas} className="des-atelier__gl" aria-hidden="true" />
      <div className="des-atelier__boutons" hidden={props.decor === true}>
        {[0, 1, 2, 3, 4].map((i) => {
          const v = valeurs[i] ?? null;
          const e = etats.current![i]!;
          const s = projeter(e.pose.x, e.pose.y, e.pose.z || DEMI);
          if (v === null) return <span key={i} className="de-bouton de-bouton--vide" aria-hidden="true" />;
          const garde = gardes[i] === true;
          return (
            <button
              key={i}
              ref={(el) => {
                boutons.current[i] = el;
              }}
              type="button"
              role="switch"
              aria-checked={garde}
              aria-label={`dé ${String(v)}, position ${String(i + 1)}, ${garde ? 'gardé' : 'à relancer'}`}
              title={`${NOMS[v] ?? ''}${garde ? ', dans le casier' : ''}`}
              data-roll={rollId}
              disabled={!interactif}
              className={`de-bouton${garde ? ' is-reserved' : ''}`}
              style={{ transform: `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)` }}
              onClick={() => onToggle(i)}
              onPointerEnter={() => {
                e.leveCible = garde ? 5 : 7;
              }}
              onPointerLeave={() => {
                e.leveCible = 0;
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export const DesAtelier = memo(DesAtelierBase);
