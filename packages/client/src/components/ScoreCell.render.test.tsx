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

describe('<ScoreCell /> — l’encre', () => {
  it('l’écriture porte une classe d’encre qui coule, avec une clé fraîche', () => {
    renderCell({ value: 24, preview: undefined, writable: false, inkKey: 7 });

    // La classe est sur l'enveloppe : le tracé de rature, quand il y en a un,
    // doit se découvrir avec le chiffre et non après lui.
    expect(screen.getByText('24').closest('.ink-write')).not.toBeNull();
  });

  it('ne rejoue rien pour une case déjà remplie au chargement', () => {
    renderCell({ value: 24, preview: undefined, writable: false, inkKey: null });

    expect(screen.getByText('24').closest('.ink-write')).toBeNull();
  });
});

describe('<ScoreCell /> — la rature', () => {
  it('une case barrée porte un tracé de rature, pas un text-decoration', () => {
    renderCell({ slot: 'yams', value: 0, preview: undefined, writable: false, inkKey: 9 });

    expect(document.querySelector('.rature-svg')).toBeInTheDocument();
    expect(screen.getByText('0')).not.toHaveStyle({ textDecoration: 'line-through' });
  });
});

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

describe('<ScoreCell /> — l’aperçu nul', () => {
  it('écrit un zéro sans barre, dans une police où il ne se lit pas « θ »', () => {
    renderCell({ preview: 0 });

    const zero = screen.getByText('0', { exact: false });
    expect(zero).toHaveClass('preview-zero');
    expect(zero.style.textDecoration).toBe('');
  });
});
