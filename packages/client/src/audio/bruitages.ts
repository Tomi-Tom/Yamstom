/**
 * Les six bruits de la table.
 *
 * Chacun est décrit par ce qu'il imite et non par ses réglages — « le gobelet
 * qu'on secoue », « le dé qui touche le feutre » — parce que c'est ainsi qu'on
 * les règle à l'oreille sans relire le fichier. Aucun ne dépasse six dixièmes
 * de seconde, sauf la cloche : un bruitage long dans un jeu où cinq dés tombent
 * d'un coup devient une bouillie au troisième lancer.
 *
 * Tous suivent le volume partagé de la collection : ils sont branchés sur le
 * bus du cadre commun, et zéro veut dire coupé — le gain du bus s'en charge,
 * aucun test de volume n'est refait ici.
 */

import { bruitBlanc, bus, reveiller } from './moteur.js';

interface Note {
  /** Hauteur en hertz. */
  hz: number;
  /** Retard avant l'attaque, en secondes. */
  quand: number;
  duree: number;
  volume: number;
  forme?: OscillatorType;
}

function jouerNotes(notes: readonly Note[]): void {
  const ctx = reveiller();
  const sortie = bus();
  if (ctx === null || sortie === null) return;
  const t0 = ctx.currentTime;

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.forme ?? 'triangle';
    osc.frequency.setValueAtTime(note.hz, t0 + note.quand);
    gain.gain.setValueAtTime(0, t0 + note.quand);
    gain.gain.linearRampToValueAtTime(note.volume, t0 + note.quand + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.quand + note.duree);
    osc.connect(gain);
    gain.connect(sortie);
    osc.start(t0 + note.quand);
    osc.stop(t0 + note.quand + note.duree + 0.02);
  }
}

interface Souffle {
  quand: number;
  duree: number;
  volume: number;
  /** Fréquence de coupure au départ et à l'arrivée. */
  de: number;
  vers: number;
  q?: number;
}

function jouerSouffle(s: Souffle): void {
  const ctx = reveiller();
  const sortie = bus();
  if (ctx === null || sortie === null) return;
  const tampon = bruitBlanc(ctx);
  if (tampon === null) return;
  const t0 = ctx.currentTime + s.quand;

  const source = ctx.createBufferSource();
  source.buffer = tampon;
  source.loop = true;

  const filtre = ctx.createBiquadFilter();
  filtre.type = 'bandpass';
  filtre.frequency.setValueAtTime(s.de, t0);
  filtre.frequency.exponentialRampToValueAtTime(Math.max(40, s.vers), t0 + s.duree);
  filtre.Q.value = s.q ?? 1.4;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(s.volume, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + s.duree);

  source.connect(filtre);
  filtre.connect(gain);
  gain.connect(sortie);
  source.start(t0);
  source.stop(t0 + s.duree + 0.05);
}

/** Le gobelet qu'on secoue : un souffle sec, deux clics d'os. */
export function secouerGobelet(): void {
  jouerSouffle({ quand: 0, duree: 0.22, volume: 0.1, de: 1800, vers: 2400, q: 3 });
  jouerNotes([
    { hz: 1200, quand: 0.05, duree: 0.03, volume: 0.05, forme: 'square' },
    { hz: 900, quand: 0.14, duree: 0.03, volume: 0.04, forme: 'square' },
  ]);
}

/** Un dé qui touche le feutre : un coup sourd, court. */
export function poserDe(): void {
  jouerNotes([{ hz: 140, quand: 0, duree: 0.07, volume: 0.09, forme: 'sine' }]);
  jouerSouffle({ quand: 0, duree: 0.05, volume: 0.06, de: 400, vers: 150, q: 1.2 });
}

/** Un dé mis de côté : un clic net, un ton plus haut que le contact. */
export function mettreEnReserve(): void {
  jouerNotes([{ hz: 660, quand: 0, duree: 0.05, volume: 0.08, forme: 'triangle' }]);
}

/** Le stylo qui écrit un chiffre : un grattement bref. */
export function ecrire(): void {
  jouerSouffle({ quand: 0, duree: 0.14, volume: 0.07, de: 2200, vers: 3400, q: 4 });
}

/** Le crayon qui raye : un trait plus long, plus grave. */
export function rayer(): void {
  jouerSouffle({ quand: 0, duree: 0.2, volume: 0.09, de: 900, vers: 500, q: 2 });
}

/** La cloche de fin de partie : deux partiels, comme chez Tartotom. */
export function sonnerFin(): void {
  jouerNotes([
    { hz: 880, quand: 0, duree: 0.6, volume: 0.14, forme: 'sine' },
    { hz: 880 * 2.4, quand: 0, duree: 0.35, volume: 0.05, forme: 'sine' },
  ]);
}
