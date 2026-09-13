/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Die } from './Die.js';

describe('<Die /> — mis en réserve', () => {
  it('porte la classe de réserve quand il est gardé', () => {
    render(
      <Die
        index={0}
        value={4}
        kept
        interactive
        spinning={false}
        rollId={1}
        rolled
        numerals={false}
        keepInk="#24406f"
        onToggle={() => undefined}
      />,
    );

    // Le dé gardé se soulève **sur place** : il ne change ni d'index ni de rang
    // dans le document. R23 promet que les positions ne bougent jamais.
    expect(screen.getByRole('switch')).toHaveClass('is-reserved');
  });

  it('ne la porte pas quand il reste à relancer', () => {
    render(
      <Die
        index={0}
        value={4}
        kept={false}
        interactive
        spinning={false}
        rollId={1}
        rolled
        numerals={false}
        keepInk="#24406f"
        onToggle={() => undefined}
      />,
    );

    expect(screen.getByRole('switch')).not.toHaveClass('is-reserved');
  });
});
