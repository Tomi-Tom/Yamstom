import { describe, expect, it, vi } from 'vitest';

/*
  Un test de son ne peut affirmer qu'une chose honnêtement : que le son a été
  *demandé*. Ce que ça donne à entendre se règle à l'oreille, pas dans un
  `expect` — et le socle de rendu de la collection monte une doublure
  d'`AudioContext` qui compte les nœuds au lieu de sonner.

  Deux garanties sont donc vérifiées ici, et ce sont les deux seules que le
  code promet :

  1. le repli silencieux — avant le premier geste du joueur il n'y a aucun
     contexte, et les six bruitages doivent être muets *sans* jeter, car ils
     sont appelés depuis des effets de rendu qu'une exception ferait tomber ;
  2. la demande réelle — dès que le contexte est ouvert, les bruitages qui
     tiennent à des oscillateurs branchent bien leur chaîne sur le bus.

  La doublure ne sait pas fabriquer de tampon (`createBuffer` lui manque) :
  c'est le cas exact du repli de `bruitBlanc`, et le troisième test s'en sert
  pour vérifier que le souffle se tait plutôt que de jeter.
*/

/** Le compteur de la doublure, posée sur le global par le socle commun. */
function noeudsCrees(): number {
  return (AudioContext as unknown as { noeudsCrees: number }).noeudsCrees;
}

/**
 * Un atelier neuf à chaque test.
 *
 * `@tombp/arcade` tient **un seul** contexte par onglet, dans une variable de
 * module : sans remise à zéro, le contexte ouvert par le deuxième test rendrait
 * le premier faux selon l'ordre d'exécution.
 */
async function atelierNeuf() {
  vi.resetModules();
  const arcade = await import('@tombp/arcade');
  const bruitages = await import('./bruitages.js');
  return { ...bruitages, deverrouiller: arcade.deverrouiller };
}

describe('bruitages', () => {
  it('ne jette ni ne sonne tant que personne n’a touché l’écran', async () => {
    const { secouerGobelet, poserDe, mettreEnReserve, ecrire, rayer, sonnerFin } =
      await atelierNeuf();

    for (const jouer of [secouerGobelet, poserDe, mettreEnReserve, ecrire, rayer, sonnerFin]) {
      expect(() => {
        jouer();
      }).not.toThrow();
    }
    expect(noeudsCrees()).toBe(0);
  });

  it('demande un son dès que le contexte est ouvert', async () => {
    const { deverrouiller, secouerGobelet, poserDe, mettreEnReserve, sonnerFin } =
      await atelierNeuf();
    deverrouiller();

    for (const jouer of [secouerGobelet, poserDe, mettreEnReserve, sonnerFin]) {
      const avant = noeudsCrees();
      jouer();
      expect(noeudsCrees()).toBeGreaterThan(avant);
    }
  });

  it('se tait plutôt que de jeter quand le contexte ne sait pas fabriquer de tampon', async () => {
    const { deverrouiller, ecrire, rayer } = await atelierNeuf();
    deverrouiller();
    const avant = noeudsCrees();

    expect(() => {
      ecrire();
      rayer();
    }).not.toThrow();
    expect(noeudsCrees()).toBe(avant);
  });
});
