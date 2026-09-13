/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { seatOf } from '../anim/tokens.js';
import { ScoreCell, type ScoreCellProps } from './ScoreCell.js';

/** Une case montée seule dans un tableau : c'est un `<td>`, il lui faut sa ligne. */
function renderCell(props: Partial<ScoreCellProps> = {}) {
  return render(
    <table>
      <tbody>
        <tr>
          <ScoreCell
            slot="chance"
            value={undefined}
            preview={24}
            mine
            writable
            armed={false}
            frozen={false}
            pinned={false}
            strong={false}
            inkKey={null}
            identity={seatOf(0)}
            onActivate={() => undefined}
            {...props}
          />
        </tr>
      </tbody>
    </table>,
  );
}

describe('<ScoreCell /> — aperçu', () => {
  it('porte une classe distincte de l’écriture, au-delà de la couleur', () => {
    renderCell();

    // En niveaux de gris, un aperçu pâle et un chiffre inscrit se ressemblaient
    // trait pour trait : la couleur seule ne distingue pas ce qui est écrit de
    // ce qui pourrait l'être (capture 24 de l'audit).
    const cellule = screen.getByLabelText(/inscrire 24/i);
    expect(cellule.querySelector('.preview-ink')).toBeInTheDocument();
  });

  it('trame le fond de la case en aperçu, jamais celui d’une case écrite', () => {
    // La trame se pose sur l'enveloppe intérieure, pas sur le `<td>` : celui-ci
    // porte son papier en style en ligne, qui écraserait l'image de fond.
    const { container, unmount } = renderCell();
    expect(screen.getByLabelText(/inscrire 24/i).className).toMatch(/cell-hatched/);
    unmount();
    container.remove();

    renderCell({ value: 24, preview: undefined, writable: false });
    expect(document.querySelector('.cell-hatched')).toBeNull();
  });
});
