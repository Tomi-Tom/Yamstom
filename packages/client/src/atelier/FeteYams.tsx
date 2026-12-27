/**
 * Le Yams : la scène plein écran.
 *
 * Quand les cinq dés tombent identiques, chez tous les joueurs, l'écran entier
 * devient la scène :
 *
 * 1. la salle s'assombrit, les rayons de la lampe d'atelier tournent, et
 *    l'établi recule d'un pas (0 → 300 ms) ;
 * 2. les cinq dés en buis sautent au centre de l'écran, en grand, l'un après
 *    l'autre, sur la face du Yams (0 → 560 ms) ;
 * 3. la presse d'atelier descend et frappe un « YAMS ! » géant
 *    (`IMPACT_MS`) : éclat de lumière, copeaux et étincelles sur tout
 *    l'écran, vraie secousse de la table, les dés rebondissent sous le choc ;
 * 4. le nom de celui qui l'a fait s'écrit, puis le « +50 » (ou « +100 ») rebondit ;
 * 5. tout se retire, l'établi revient (1 850 → 2 200 ms).
 *
 * Elle dure `COMBO_MS.yams` (2,2 s), le temps que le moteur fait attendre le
 * serveur : personne ne joue pendant la fête. Elle ne capte aucun clic et n'a
 * pas de bouton « Passer ». Seuls `transform` et `opacity` sont animés. En
 * mouvement réduit, l'état final s'affiche directement, sans secousse ; au
 * palier Économie, pas de copeaux ni d'étincelles.
 *
 * **Point d'accroche du son** : au début de la scène, la page émet
 * `yamstom:yams` sur `window` (`detail` : `{ seat, points, mine }`), et la
 * racine porte `data-fete="yams"` tant qu'elle dure.
 */

import { useEffect, useMemo, useState, type CSSProperties, type JSX } from 'react';

import { COMBO_MS, type GameView, type RoomView, type Sheet } from '@yamstom/engine';

import { prefersReducedMotion } from '../anim/tokens.js';
import { useQualite } from '../lib/qualite/index.js';
import { nameAtSeat, shownSheetOf, useStore } from '../lib/store.js';
import { alea } from './des3d/mouvements.js';

/** L'instant où la presse touche : la secousse, les copeaux et l'encre partent de là. */
export const IMPACT_MS = 620;

export interface YamsEnCours {
  rollId: number;
  seat: number;
  points: number | null;
  /** La face des cinq dés. */
  valeur: number;
}

/** Ce que vaut le Yams tombé, pour qui l'a fait. */
export function pointsDuYams(game: GameView, sheet: Sheet): number | null {
  if (!game.slots.includes('yams')) return null;
  if (sheet.yams === undefined) return 50;
  if (sheet.yams > 0 && game.options.yamsJoker) return 100;
  return null;
}

/**
 * Le Yams à fêter, s'il y en a un : il commence quand le dernier dé se pose et
 * dure ce que le moteur lui donne.
 */
export function useYamsEnCours(game: GameView | null): YamsEnCours | null {
  const rollId = useStore((s) => s.rollId);
  const settledRollId = useStore((s) => s.settledRollId);
  const landing = useStore((s) => s.landing);
  const rollingSeat = useStore((s) => s.rollingSeat);
  const shownSheets = useStore((s) => s.shownSheets);
  const shownDice = useStore((s) => s.shownDice);
  const [fete, setFete] = useState<YamsEnCours | null>(null);

  const pose = settledRollId >= rollId && landing !== null && landing.rollId === rollId && landing.combo === 'yams';
  useEffect(() => {
    if (!pose || game === null) return;
    const seat = rollingSeat ?? game.current;
    setFete({
      rollId,
      seat,
      points: pointsDuYams(game, shownSheetOf(shownSheets, seat)),
      valeur: shownDice[0] ?? 6,
    });
    const timer = setTimeout(() => setFete(null), COMBO_MS.yams);
    return () => clearTimeout(timer);
    // Une fête par jet : seul le jet posé la déclenche.
  }, [pose, rollId]);

  return fete;
}

export interface FeteYamsProps {
  fete: YamsEnCours;
  game: GameView;
  room: RoomView;
  /** L'élément qui recule et tremble : la table entière. */
  secousse?: () => HTMLElement | null;
}

const COPEAUX = 36;
const ETINCELLES = 24;

/** Position des points d'une face, en cases d'une grille 3×3. */
const POINTS: Record<number, readonly number[]> = {
  1: [5],
  2: [3, 7],
  3: [3, 5, 7],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

/** La taille de la scène : celle de la fenêtre, rapportée au 1920 × 1080. */
function tailleFenetre(): number {
  if (typeof window === 'undefined') return 1;
  return Math.max(0.3, Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
}

export function FeteYams({ fete, game, room, secousse }: FeteYamsProps): JSX.Element {
  const { palier } = useQualite();
  const reduit = prefersReducedMotion();
  const mine = fete.seat === game.seat;
  // Autour d'un seul téléphone, « Vous » ne désigne personne.
  const local = useStore((s) => s.local);
  const nom = mine && !local ? 'Vous' : nameAtSeat(room, fete.seat);
  const [k] = useState(tailleFenetre);

  useEffect(() => {
    const racine = document.documentElement;
    racine.dataset.fete = 'yams';
    window.dispatchEvent(new CustomEvent('yamstom:yams', { detail: { seat: fete.seat, points: fete.points, mine } }));
    let anim: Animation | undefined;
    const cible = secousse?.() ?? null;
    if (!reduit && cible !== null && typeof cible.animate === 'function') {
      // L'établi recule d'un pas, encaisse le coup de presse, puis revient.
      const i = IMPACT_MS / COMBO_MS.yams;
      const s = 0.93;
      const a = 14 * k;
      anim = cible.animate(
        [
          { transform: 'scale(1)', offset: 0 },
          { transform: `scale(${s})`, offset: 0.14, easing: 'cubic-bezier(.2,.8,.3,1)' },
          { transform: `scale(${s})`, offset: i },
          { transform: `translate(${-a}px, ${a * 0.8}px) rotate(-0.5deg) scale(${s - 0.012})`, offset: i + 0.025 },
          { transform: `translate(${a * 0.85}px, ${-a * 0.6}px) rotate(0.4deg) scale(${s})`, offset: i + 0.06 },
          { transform: `translate(${-a * 0.5}px, ${a * 0.35}px) rotate(-0.2deg) scale(${s})`, offset: i + 0.1 },
          { transform: `translate(${a * 0.25}px, ${-a * 0.15}px) scale(${s})`, offset: i + 0.15 },
          { transform: `scale(${s})`, offset: i + 0.2 },
          { transform: `scale(${s})`, offset: 0.86, easing: 'cubic-bezier(.4,0,.2,1)' },
          { transform: 'scale(1)', offset: 1 },
        ],
        { duration: COMBO_MS.yams, easing: 'linear' },
      );
    }
    return () => {
      anim?.cancel();
      if (racine.dataset.fete === 'yams') delete racine.dataset.fete;
    };
  }, [fete.rollId]);

  const particules = useMemo(() => {
    const r = alea(fete.rollId * 977 + 3);
    const copeaux = Array.from({ length: COPEAUX }, (_, i) => {
      const a = (i / COPEAUX) * Math.PI * 2 + (r() - 0.5) * 0.35;
      const d = 380 + r() * 720;
      return {
        style: {
          '--dx': `${(Math.cos(a) * d * 1.25).toFixed(0)}px`,
          '--dy': `${(Math.sin(a) * d * 0.8 + 160).toFixed(0)}px`,
          '--r': `${((r() - 0.5) * 1100).toFixed(0)}deg`,
          '--s': (0.8 + r() * 1.2).toFixed(2),
          animationDelay: `${IMPACT_MS + Math.round(r() * 50)}ms`,
        } as CSSProperties,
      };
    });
    const etincelles = Array.from({ length: ETINCELLES }, (_, i) => {
      const a = (i / ETINCELLES) * Math.PI * 2 + r() * 0.2;
      return {
        style: {
          '--a': `${((a * 180) / Math.PI).toFixed(0)}deg`,
          '--l': `${(420 + r() * 520).toFixed(0)}px`,
          animationDelay: `${IMPACT_MS + Math.round(r() * 40)}ms`,
        } as CSSProperties,
      };
    });
    return { copeaux, etincelles };
  }, [fete.rollId]);

  const sansParticules = reduit || palier === 'bas';
  const faces = POINTS[fete.valeur] ?? POINTS[6]!;

  return (
    <div
      className={`fete-yams${reduit ? ' fete-yams--reduit' : ''}`}
      style={{ '--k': String(k) } as CSSProperties}
      aria-hidden="true"
      data-testid="fete-yams"
    >
      <div className="fy-voile" />
      <div className="fy-rayons" />
      <div className="fy-eclat" />
      <div className="fy-centre">
        <div className="fy-gerbe">
        <div className="fy-onde" />
        {!sansParticules && (
          <>
            {particules.copeaux.map((p, i) => (
              <span key={`c${i}`} className={`fy-copeau${i % 3 === 0 ? ' fy-copeau--fonce' : ''}`} style={p.style} />
            ))}
            {particules.etincelles.map((p, i) => (
              <span key={`e${i}`} className="fy-etincelle" style={p.style} />
            ))}
          </>
        )}
        </div>

        {/* Les cinq dés en buis, au centre, en grand. */}
        <div className="fy-des">
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className="fy-de"
              style={{ '--i': String(i), '--tour': `${(i % 2 ? 1 : -1) * (180 + i * 40)}deg` } as CSSProperties}
            >
              <span className="fy-de__corps">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (
                  <i key={c} className={faces.includes(c) ? 'fy-point' : 'fy-point fy-point--vide'} />
                ))}
              </span>
            </span>
          ))}
        </div>

        <div className="fy-presse">
          <span className="fy-presse__tige" />
          <span className="fy-presse__tete" />
        </div>
        <div className="fy-tampon">
          <span>YAMS&nbsp;!</span>
        </div>
        <p className="fy-nom">{nom === 'Vous' ? 'Vous faites un Yams' : `${nom} fait un Yams`}</p>
        {fete.points !== null && (
          <p className="fy-points">
            <b>+{fete.points}</b> points
          </p>
        )}
      </div>
    </div>
  );
}
