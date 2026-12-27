import { describe, expect, it } from 'vitest';

import { invitationLink, parseRoute, tableHash } from './router.js';

describe('routage par fragment', () => {
  it('reconnaît une table et normalise la casse', () => {
    expect(parseRoute('#/t/abcd')).toEqual({ name: 'table', code: 'ABCD' });
    expect(parseRoute('#/t/ABCD')).toEqual({ name: 'table', code: 'ABCD' });
  });

  it('reconnaît la table d’un seul téléphone, sans la prendre pour un code', () => {
    expect(parseRoute('#/ici')).toEqual({ name: 'ici' });
  });

  it('retombe sur l’accueil pour tout fragment non reconnu', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/t/ABC')).toEqual({ name: 'home' });
    expect(parseRoute('#/t/ABCDE')).toEqual({ name: 'home' });
    expect(parseRoute('#/t/AB-D')).toEqual({ name: 'home' });
    expect(parseRoute('#/table/ABCD')).toEqual({ name: 'home' });
  });

  // Le serveur n'émet que des lettres, mais un code recopié à la main peut
  // porter un chiffre : mieux vaut le laisser refuser par le serveur que faire
  // croire à un lien cassé.
  it('accepte les chiffres à la lecture', () => {
    expect(parseRoute('#/t/A1B2')).toEqual({ name: 'table', code: 'A1B2' });
  });

  it('construit un fragment et un lien partageables', () => {
    expect(tableHash('abcd')).toBe('#/t/ABCD');
    expect(invitationLink('abcd', 'https://yamstom.example')).toBe(
      'https://yamstom.example/#/t/ABCD',
    );
  });

  it('fait l’aller-retour : un lien construit se relit', () => {
    expect(parseRoute(tableHash('WXYZ'))).toEqual({ name: 'table', code: 'WXYZ' });
  });
});
