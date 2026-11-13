/**
 * L'interrupteur de l'ambiance de taverne, à côté du thème.
 *
 * Même bouton que la bascule clair / sombre (`theme-toggle`) : un symbole, et
 * un mot qui disparaît sur les écrans étroits. Coupée par défaut ; le choix se
 * mémorise (`audio/ambiance.ts`).
 */

import type { JSX } from 'react';

import { useReglageAmbiance } from '../audio/ambiance.js';

export function AmbianceToggle({ className = '' }: { className?: string }): JSX.Element {
  const [active, changer] = useReglageAmbiance();
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      onClick={() => changer(!active)}
      aria-pressed={active}
      title={active ? 'Couper l’ambiance de la salle' : 'Mettre l’ambiance de la salle'}
    >
      <span aria-hidden="true" className="text-base leading-none sm:text-[0.68rem]">
        {active ? '♫' : '♪'}
      </span>
      <span className="max-sm:sr-only">{active ? 'Ambiance' : 'Sans ambiance'}</span>
    </button>
  );
}
