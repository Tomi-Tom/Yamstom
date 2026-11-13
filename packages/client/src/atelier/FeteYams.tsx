/**
 * Le Yams : la scène plein écran.
 *
 * Quand les cinq dés tombent identiques, chez tous les joueurs : la lampe
 * flashe, les dés sautent et s'alignent sur la fonte (`DesAtelier`), la presse
 * d'atelier descend et frappe « YAMS ! », la table tremble, des copeaux et des
 * étincelles giclent de l'impact, le nom de celui qui l'a fait s'écrit dessous
 * et le « +50 » (« +100 » pour un Yams supplémentaire) rebondit.
 *
 * Elle dure `COMBO_MS.yams` (2,2 s), le temps que le moteur fait attendre le
 * serveur : personne ne joue pendant la fête. Elle ne capte aucun clic et n'a
 * pas de bouton « Passer ».
 *
 * Seuls `transform` et `opacity` sont animés, en CSS : le compositeur fait
 * tout. En mouvement réduit, l'état final s'affiche directement, sans secousse
 * ni copeaux ; au palier Économie, pas de copeaux non plus.
 *
 * **Point d'accroche du son** : au début de la scène, la page émet
 * `yamstom:yams` sur `window` (`detail` : `{ seat, points, mine }`), et la
 * racine porte `data-fete="yams"` tant qu'elle dure. Le son du Yams s'y branche
 * en couches, sans que ce fichier connaisse `audio/`.
 */

import { useEffect, useMemo, useState, type CSSProperties, type JSX } from 'react';

import { COMBO_MS, type GameView, type RoomView, type Sheet } from '@yamstom/engine';

import { prefersReducedMotion } from '../anim/tokens.js';
import { useQualite } from '../lib/qualite/index.js';
import { nameAtSeat, shownSheetOf, useStore } from '../lib/store.js';
import { alea } from './des3d/mouvements.js';

/** L'instant où la presse touche : la secousse, les copeaux et l'encre partent de là. */
export const IMPACT_MS = 340;

export interface YamsEnCours {
  rollId: number;
  seat: number;
  points: number | null;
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
  const [fete, setFete] = useState<YamsEnCours | null>(null);

  const pose = settledRollId >= rollId && landing !== null && landing.rollId === rollId && landing.combo === 'yams';
  useEffect(() => {
    if (!pose || game === null) return;
    const seat = rollingSeat ?? game.current;
    setFete({ rollId, seat, points: pointsDuYams(game, shownSheetOf(shownSheets, seat)) });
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
  /** L'élément qui tremble : la table entière. */
  secousse?: () => HTMLElement | null;
  /** Le centre de l'impact, en pixels de fenêtre ; le milieu de l'écran sinon. */
  centre?: { x: number; y: number };
  /** Facteur de taille (l'échelle de la scène). */
  taille?: number;
}

const COPEAUX = 26;
const ETINCELLES = 18;

export function FeteYams({ fete, game, room, secousse, centre, taille = 1 }: FeteYamsProps): JSX.Element {
  const { palier } = useQualite();
  const reduit = prefersReducedMotion();
  const mine = fete.seat === game.seat;
  const nom = mine ? 'Vous' : nameAtSeat(room, fete.seat);

  useEffect(() => {
    const racine = document.documentElement;
    racine.dataset.fete = 'yams';
    window.dispatchEvent(new CustomEvent('yamstom:yams', { detail: { seat: fete.seat, points: fete.points, mine } }));
    let anim: Animation | undefined;
    const cible = secousse?.() ?? null;
    if (!reduit && cible !== null && typeof cible.animate === 'function') {
      const k = Math.max(0.6, taille);
      anim = cible.animate(
        [
          { transform: 'translate(0, 0)' },
          { transform: `translate(${-9 * k}px, ${7 * k}px) rotate(-0.25deg)`, offset: 0.12 },
          { transform: `translate(${8 * k}px, ${-5 * k}px) rotate(0.2deg)`, offset: 0.3 },
          { transform: `translate(${-5 * k}px, ${3 * k}px)`, offset: 0.5 },
          { transform: `translate(${3 * k}px, ${-2 * k}px)`, offset: 0.7 },
          { transform: 'translate(0, 0)' },
        ],
        { duration: 420, delay: IMPACT_MS, easing: 'linear' },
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
      const a = (i / COPEAUX) * Math.PI * 2 + (r() - 0.5) * 0.4;
      const d = 220 + r() * 260;
      return {
        style: {
          '--dx': `${(Math.cos(a) * d).toFixed(0)}px`,
          '--dy': `${(Math.sin(a) * d * 0.7 + 120).toFixed(0)}px`,
          '--r': `${((r() - 0.5) * 900).toFixed(0)}deg`,
          '--s': (0.6 + r() * 0.8).toFixed(2),
          animationDelay: `${IMPACT_MS + Math.round(r() * 40)}ms`,
        } as CSSProperties,
      };
    });
    const etincelles = Array.from({ length: ETINCELLES }, (_, i) => {
      const a = (i / ETINCELLES) * Math.PI * 2 + r() * 0.3;
      const d = 160 + r() * 200;
      return {
        style: {
          '--dx': `${(Math.cos(a) * d).toFixed(0)}px`,
          '--dy': `${(Math.sin(a) * d).toFixed(0)}px`,
          '--a': `${((a * 180) / Math.PI).toFixed(0)}deg`,
          animationDelay: `${IMPACT_MS + Math.round(r() * 30)}ms`,
        } as CSSProperties,
      };
    });
    return { copeaux, etincelles };
  }, [fete.rollId]);

  const sansParticules = reduit || palier === 'bas';
  const style = {
    '--cx': centre ? `${centre.x}px` : '50vw',
    '--cy': centre ? `${centre.y}px` : '46vh',
    '--k': String(Math.max(0.35, taille)),
  } as CSSProperties;

  return (
    <div className={`fete-yams${reduit ? ' fete-yams--reduit' : ''}`} style={style} aria-hidden="true" data-testid="fete-yams">
      <div className="fy-voile" />
      <div className="fy-eclat" />
      <div className="fy-centre">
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
        <div className="fy-presse">
          <span className="fy-presse__tige" />
          <span className="fy-presse__tete" />
        </div>
        <div className="fy-tampon">
          <span>YAMS&nbsp;!</span>
        </div>
        <p className="fy-nom">{mine ? 'Vous faites un Yams' : `${nom} fait un Yams`}</p>
        {fete.points !== null && <p className="fy-points">+{fete.points}</p>}
      </div>
    </div>
  );
}
