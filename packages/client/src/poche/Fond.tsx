/** L'établi sous l'écran : la même peinture que la grande table, cadrée pour un téléphone. */

import { useEffect, useRef, type JSX } from 'react';

import { peindreEtabli } from '../atelier/peinture.js';

const ECHELLE = 0.5;

export function Fond(): JSX.Element {
  const toile = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let fini = false;
    const peindre = async () => {
      const c = toile.current;
      const { innerWidth: w, innerHeight: h } = window;
      const brouillon = document.createElement('canvas');
      brouillon.width = w;
      brouillon.height = h;
      const x = brouillon.getContext('2d');
      if (c === null || x === null) return;
      x.setTransform(ECHELLE, 0, 0, ECHELLE, 0, 0);
      await peindreEtabli(x, { x0: 0, y0: 0, x1: w / ECHELLE, y1: h / ECHELLE }, false);
      if (fini) return;
      c.width = w;
      c.height = h;
      c.getContext('2d')?.drawImage(brouillon, 0, 0);
    };
    // Après la première image ; sans canvas 2D (jsdom), le bois uni suffit.
    const demarrer = () => void peindre().catch(() => undefined);
    const id = setTimeout(demarrer, 40);
    const tourner = () => demarrer();
    window.addEventListener('orientationchange', tourner);
    return () => {
      fini = true;
      clearTimeout(id);
      window.removeEventListener('orientationchange', tourner);
    };
  }, []);
  return <canvas ref={toile} className="yp-fond" aria-hidden="true" />;
}
