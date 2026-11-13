/**
 * L'établi : la scène 16:9 où se jouent le salon, la partie et sa fin.
 *
 * Trois couches, de l'établi vers l'œil (rapport « HUD et 3D », B.1) :
 *
 * 1. le décor, peint une fois (`peinture.ts`) avec la lumière de la lampe
 *    cuite dedans, et repeint seulement quand la fenêtre ou le palier change ;
 * 2. les dés en WebGL et la lampe articulée, au-dessus ;
 * 3. les objets du HUD, en DOM : fiche de marque, boîtier, plaque.
 *
 * La scène est composée en 1920 × 1080 puis mise à l'échelle de la fenêtre ;
 * hors 16:9, l'établi continue au-delà de la scène. La peinture est gardée
 * d'un écran à l'autre : du salon à la partie, c'est la même table, au même
 * endroit, sans rien repeindre.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react';

import { useQualite, type Palier } from '../lib/qualite/index.js';
import { atelierPossible, echelle as echelleDe, SCENE } from './geometrie.js';
import { peindreEtabli } from './peinture.js';

export interface Cadre {
  echelle: number;
  ox: number;
  oy: number;
  largeur: number;
  hauteur: number;
}

function mesurer(): Cadre {
  const largeur = typeof window === 'undefined' ? 1920 : window.innerWidth;
  const hauteur = typeof window === 'undefined' ? 1080 : window.innerHeight;
  const e = echelleDe(largeur, hauteur);
  return { echelle: e, ox: (largeur - SCENE.w * e) / 2, oy: (hauteur - SCENE.h * e) / 2, largeur, hauteur };
}

/** La taille de la fenêtre et la mise à l'échelle de la scène. */
export function useCadre(): Cadre {
  const [cadre, setCadre] = useState(mesurer);
  useEffect(() => {
    const surTaille = () => setCadre(mesurer());
    window.addEventListener('resize', surTaille);
    return () => window.removeEventListener('resize', surTaille);
  }, []);
  return cadre;
}

/** Vrai si la fenêtre porte l'Atelier en 16:9 ; sinon, la disposition souple. */
export function useAtelier(): boolean {
  const { largeur, hauteur } = useCadre();
  return atelierPossible(largeur, hauteur);
}

/* Une seule peinture pour la page : le salon et la table la partagent. */
let cuisson: { cle: string; toile: HTMLCanvasElement } | null = null;

async function peindre(cadre: Cadre, palier: Palier): Promise<HTMLCanvasElement | null> {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const resolution = palier === 'bas' ? 0.5 : dpr;
  const cle = [cadre.largeur, cadre.hauteur, resolution].join(':');
  if (cuisson?.cle === cle) return cuisson.toile;
  const toile = document.createElement('canvas');
  toile.width = Math.round(cadre.largeur * resolution);
  toile.height = Math.round(cadre.hauteur * resolution);
  const x = toile.getContext('2d');
  if (!x) return null;
  const k = cadre.echelle * resolution;
  x.setTransform(k, 0, 0, k, cadre.ox * resolution, cadre.oy * resolution);
  const bornes = {
    x0: -cadre.ox / cadre.echelle,
    y0: -cadre.oy / cadre.echelle,
    x1: (cadre.largeur - cadre.ox) / cadre.echelle,
    y1: (cadre.hauteur - cadre.oy) / cadre.echelle,
  };
  await document.fonts?.load('26px "Caveat Brush"').catch(() => undefined);
  await peindreEtabli(x, bornes);
  cuisson = { cle, toile };
  return toile;
}

export interface EtabliProps {
  children: ReactNode;
  /** Classe de l'écran : `etabli--salon`, `etabli--table`. */
  className?: string;
  cadre: Cadre;
}

export function Etabli({ children, className = '', cadre }: EtabliProps): JSX.Element {
  const { palier, mouvement } = useQualite();
  const tex = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    let annule = false;
    const minuterie = setTimeout(() => {
      void peindre(cadre, palier)
        .then((toile) => {
          const c = tex.current;
          if (annule || toile === null || c === null) return;
          c.width = toile.width;
          c.height = toile.height;
          c.getContext('2d')?.drawImage(toile, 0, 0);
          document.documentElement.dataset.etabli = 'cuit';
        })
        .catch(() => undefined);
    }, cuisson === null ? 0 : 60);
    return () => {
      annule = true;
      clearTimeout(minuterie);
    };
  }, [cadre.largeur, cadre.hauteur, palier]);

  const scene = {
    transform: `translate(${cadre.ox.toFixed(2)}px, ${cadre.oy.toFixed(2)}px) scale(${cadre.echelle.toFixed(5)})`,
    '--e': cadre.echelle.toFixed(4),
  } as CSSProperties;

  return (
    <div className={`etabli ${className}`} data-palier-etabli={palier}>
      <div className="etabli-secousse">
        <canvas ref={tex} className="etabli-tex" aria-hidden="true" />
        <div className="etabli-scene" style={scene}>
          {children}
          <Lampe poussiere={palier === 'haut' && mouvement === 'plein'} />
        </div>
      </div>
    </div>
  );
}

/** La lampe d'atelier articulée, son faisceau, et la sciure qui y flotte (Splendide). */
function Lampe({ poussiere }: { poussiere: boolean }): JSX.Element {
  return (
    <div className="etabli-lampe" aria-hidden="true">
      <div className="etabli-faisceau" />
      {poussiere && <div className="etabli-sciure" />}
      <svg className="etabli-lampe__svg" viewBox="0 0 520 420" width="520" height="420">
        <defs>
          <radialGradient id="abat-jour" cx=".7" cy=".35" r=".8">
            <stop offset="0" stopColor="#4a6fae" />
            <stop offset=".7" stopColor="#25467e" />
            <stop offset="1" stopColor="#162c52" />
          </radialGradient>
        </defs>
        <g opacity=".35" transform="translate(-30 40)">
          <path d="M-20 60 L120 140 L250 120" stroke="#1a0f08" strokeWidth="16" fill="none" strokeLinecap="round" />
        </g>
        <path d="M-20 40 L130 110 L250 92" stroke="#9aa1a8" strokeWidth="12" fill="none" strokeLinecap="round" />
        <path d="M-20 40 L130 110 L250 92" stroke="#d7dbdf" strokeWidth="3" fill="none" strokeLinecap="round" transform="translate(-2 -3)" />
        <circle cx="130" cy="110" r="13" fill="#2a2a2e" stroke="#9aa1a8" strokeWidth="3" />
        <path d="M60 64 q8 -10 16 0 t16 0 t16 0 t16 0" stroke="#c8ccd0" strokeWidth="2.5" fill="none" />
        <g transform="translate(262 112) rotate(28)">
          <ellipse cx="34" cy="10" rx="80" ry="58" fill="#ffe9b8" opacity=".35" />
          <ellipse cx="0" cy="0" rx="74" ry="62" fill="url(#abat-jour)" />
          <path d="M40 -46 A74 62 0 0 1 40 46" stroke="#fff3cf" strokeWidth="5" fill="none" opacity=".9" />
          <ellipse cx="-14" cy="-14" rx="30" ry="22" fill="#fff" opacity=".18" />
          <circle cx="-30" cy="0" r="18" fill="none" stroke="#163056" strokeWidth="3" />
          <circle cx="-52" cy="0" r="14" fill="#25467e" stroke="#9aa1a8" strokeWidth="3" />
        </g>
      </svg>
    </div>
  );
}
