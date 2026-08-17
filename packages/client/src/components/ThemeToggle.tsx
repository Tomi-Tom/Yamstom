/**
 * La bascule clair / sombre.
 *
 * Le carnet de Yamstom est clair par nature, et c'est ce qui le distingue des
 * cinq autres jeux du rack — à côté de quatre écrans noirs, une feuille de
 * papier. Le thème sombre ne renie pas ça : c'est le même carnet, le soir, sous
 * une lampe. Papier bruni, encre devenue craie, feutres éclaircis.
 *
 * Tant que personne n'a cliqué, on suit le réglage du système et on le suit
 * **en continu** : quelqu'un dont le téléphone bascule en sombre à la tombée du
 * jour voit Yamstom basculer avec lui. Au premier clic, le choix explicite
 * gagne et l'écoute s'arrête — c'est la seule façon de ne trahir ni celui qui a
 * réglé son système, ni celui qui a réglé ce jeu-là.
 */

import { useEffect, type JSX } from 'react';

import { applyTheme, themeIsAutomatic } from '../lib/identity.js';
import { useStore } from '../lib/store.js';

export function ThemeToggle({ className = '' }: { className?: string }): JSX.Element {
  const theme = useStore((state) => state.theme);
  const setTheme = useStore((state) => state.setTheme);

  // Le thème est posé sur le document au montage, pas seulement au clic :
  // sans cela, un rechargement en sombre repartirait en clair.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!themeIsAutomatic()) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent): void => {
      // On applique sans mémoriser : le réglage reste automatique tant que le
      // joueur n'a rien décidé lui-même.
      const next = event.matches ? 'dark' : 'light';
      applyTheme(next);
      useStore.setState({ theme: next });
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const dark = theme === 'dark';

  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      aria-pressed={dark}
      title={dark ? 'Passer en clair' : 'Passer en sombre'}
    >
      {/* Seul à l'écran, le symbole doit se voir : à la taille du libellé
          disparu, il ne restait qu'un point sur un bouton rond. */}
      <span aria-hidden="true" className="text-base leading-none sm:text-[0.68rem]">
        {dark ? '☾' : '☀'}
      </span>
      {/* Le mot disparaît sur les écrans étroits : le soleil et la lune se
          lisent seuls, et c'est la barre du haut entière qui passait à trois
          lignes pour deux syllabes. Le libellé reste pour les lecteurs
          d'écran, où il n'a jamais coûté un pixel. */}
      <span className="max-sm:sr-only">{dark ? 'Sombre' : 'Clair'}</span>
    </button>
  );
}
