/* @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Home } from './Home.js';

describe('<Home />', () => {
  it('porte le bouton de son commun, en haut à droite', () => {
    render(<Home initialCode="" />);

    // Le bouton du paquet s'appelle « Couper le son » quand le son est actif,
    // « Réactiver le son » quand il est coupé : les deux disent « son ». C'est
    // le même bouton, la même clé `tombp.volume`, dans les onze jeux.
    expect(screen.getByRole('button', { name: /son/i })).toBeInTheDocument();
  });

  it('montre le tapis, pas une fiche isolée', () => {
    render(<Home initialCode="" />);

    // L'accueil est une feuille posée sur une table éclairée, pas une fiche A4
    // qui flotte dans un aplat beige (capture 01 de l'audit).
    expect(screen.getByTestId('tapis-accueil')).toBeInTheDocument();
  });
});
