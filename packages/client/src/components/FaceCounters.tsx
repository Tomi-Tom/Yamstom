/**
 * Les six compteurs de face.
 *
 * Autour d'une vraie table, la garde ne s'énonce jamais dé par dé : on dit « je
 * garde mes quatre ». Ces six boutons écrivent cette phrase telle quelle — un
 * geste au lieu de trois, et la même chose au clavier avec les touches 1 à 6.
 *
 * Ce ne sont pas des raccourcis d'expert cachés derrière une aide : ils sont
 * visibles, ils affichent ce que le tapis montre (« ×3 » sous les quatre), et
 * ils disent donc aussi quelque chose que les dés éparpillés disent mal — le
 * compte des faces. C'est un fait, pas un conseil : rien ici ne suggère quelle
 * face garder.
 */

import type { JSX } from 'react';

import { faceTallies } from '../lib/table.js';
import '../dice/dice.css';

const CELLS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const MINI_PIPS: Record<number, readonly number[]> = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

function MiniFace({ face }: { face: number }): JSX.Element {
  const lit = MINI_PIPS[face] ?? [];
  return (
    <span className="face-mini" aria-hidden="true">
      {CELLS.map((cell) => (
        <span key={cell} className={lit.includes(cell) ? '' : 'is-empty'} />
      ))}
    </span>
  );
}

export interface FaceCountersProps {
  dice: readonly number[];
  keep: readonly boolean[];
  interactive: boolean;
  onToggleFace: (face: number) => void;
}

export function FaceCounters({
  dice,
  keep,
  interactive,
  onToggleFace,
}: FaceCountersProps): JSX.Element {
  const tallies = faceTallies(dice, keep);

  return (
    <div
      role="group"
      aria-label="Garder ou relâcher tous les dés d’une face"
      /*
        Six colonnes, jamais cinq et une.

        En rangée souple, la sixième face passait à la ligne sous 380 px : elle
        se retrouvait seule, décalée, et le rang des six faces — la seule chose
        qui rende cette rangée lisible d'un coup d'œil — changeait d'un écran à
        l'autre. La grille tient les six positions quoi qu'il arrive ; c'est la
        largeur de chaque bouton qui s'ajuste, et elle reste au-dessus du
        plancher du pouce dès 360 px.
      */
      className="grid grid-cols-6 items-center gap-1"
    >
      {tallies.map((tally) => {
        const absent = tally.count === 0;
        const enabled = interactive && !absent;
        const action = tally.all ? 'Relâcher' : 'Garder';

        return (
          <button
            key={tally.face}
            type="button"
            aria-pressed={tally.all}
            disabled={!enabled}
            onClick={() => onToggleFace(tally.face)}
            /*
              Onze unités de haut et de large, soit 44 px : ces boutons sont le
              geste le plus fréquent du tour — « je garde mes quatre » — et ils
              faisaient 40 × 36. Sous le pouce, on relâchait la face d'à côté.
            */
            className="flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg px-1 py-1.5 transition"
            style={{
              background: tally.all ? 'var(--bille)' : 'color-mix(in srgb, var(--paper-mine) 72%, transparent)',
              color: tally.all ? 'var(--paper-other)' : absent ? 'var(--color-ink-300)' : 'var(--ink-hi)',
              boxShadow: tally.all
                ? 'inset 0 1px 3px rgb(0 0 0 / 0.32)'
                : 'inset 0 0 0 1px var(--rule-firm)',
              opacity: absent ? 0.45 : 1,
              cursor: enabled ? 'pointer' : 'default',
            }}
          >
            <MiniFace face={tally.face} />
            <span className="tnum text-xs font-bold">
              {absent ? '—' : `×${String(tally.count)}`}
            </span>
            <span className="sr-only">
              {absent
                ? `Aucun ${String(tally.face)} sur le tapis`
                : tally.count === 1
                  ? `${action} le dé montrant ${String(tally.face)} — touche ${String(tally.face)}`
                  : `${action} les ${String(tally.count)} dés montrant ${String(tally.face)} — touche ${String(tally.face)}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
