/**
 * Un feuillet tiré du bas de l'établi : ce qui se consulte, à portée de pouce.
 * Il se ferme par son bouton, le voile, un glissé vers le bas sur son bord, ou
 * le bouton « retour » du téléphone.
 */

import { useEffect, useRef, type JSX, type PointerEvent, type ReactNode } from 'react';

export function Volet({ titre, onFermer, children }: { titre: string; onFermer: () => void; children: ReactNode }): JSX.Element {
  const volet = useRef<HTMLDivElement>(null);
  const depart = useRef<number | null>(null);

  useEffect(() => {
    volet.current?.focus({ preventScroll: true });
    const surTouche = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onFermer();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [onFermer]);

  const bouger = (event: PointerEvent) => {
    if (depart.current === null || volet.current === null) return;
    volet.current.style.translate = `0 ${String(Math.max(0, event.clientY - depart.current))}px`;
  };
  const lacher = (event: PointerEvent) => {
    if (depart.current === null || volet.current === null) return;
    const course = event.clientY - depart.current;
    depart.current = null;
    if (course > 70 && event.type === 'pointerup') onFermer();
    else volet.current.style.translate = '';
  };

  return (
    <div className="yp-voile" onClick={(event) => event.target === event.currentTarget && onFermer()}>
      <div className="yp-volet" role="dialog" aria-modal="true" aria-label={titre} ref={volet} tabIndex={-1}>
        <span className="yp-volet-spirale" aria-hidden="true" />
        <header
          className="yp-volet-tete"
          onPointerDown={(event) => {
            if ((event.target as Element).closest('button') !== null) return;
            depart.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={bouger}
          onPointerUp={lacher}
          onPointerCancel={lacher}
        >
          <h2>{titre}</h2>
          <button type="button" className="yp-bouton" onClick={onFermer}>
            Fermer
          </button>
        </header>
        <div className="yp-volet-corps">{children}</div>
      </div>
    </div>
  );
}
