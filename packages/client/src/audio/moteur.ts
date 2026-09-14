/**
 * L'atelier sonore de Yamstom : zéro fichier, zéro requête.
 *
 * Tout sort d'oscillateurs et de bruit blanc filtré. C'est un choix de fond et
 * pas une économie : un dé qui roule, un stylo qui gratte et une cloche de fin
 * de partie sont des sons **courts**, qu'on entend cent fois en une demi-heure.
 * Synthétisés, ils se règlent au hertz près, ne coûtent rien à livrer, et ne
 * posent aucune question de licence.
 *
 * Le contexte n'est **pas** ouvert ici. Il appartient au cadre commun
 * (`@tombp/arcade`), qui en tient un seul pour tout l'onglet et y branche le
 * volume partagé de la collection — la clé `tombp.volume`, celle que le bouton
 * de son règle dans les onze jeux et dans le hub. Un second contexte ouvert
 * par le jeu aurait donné un second volume, qui aurait démenti le premier.
 * Ce fichier ne fait donc que deux choses : retrouver ce contexte, et tenir la
 * réserve de bruit blanc dont les bruitages percussifs se servent.
 */

import { bus as busArcade, contexte, deverrouiller } from '@tombp/arcade';

/**
 * Le contexte partagé, réveillé s'il dort.
 *
 * `deverrouiller()` n'est appelé que si le contexte existe déjà : avant le
 * premier geste du joueur, l'ouvrir serait refusé par le navigateur et
 * écrirait un avertissement par appel. Le cadre commun s'en charge — le bouton
 * de son pose lui-même l'amorce sur le premier clic, la première touche ou le
 * premier contact.
 */
export function reveiller(): AudioContext | null {
  return contexte() === null ? null : deverrouiller();
}

/** Le bus du cadre commun : tout ce qu'on y branche suit le volume partagé. */
export function bus(): GainNode | null {
  return busArcade();
}

/**
 * Une réserve de bruit blanc, fabriquée une fois.
 *
 * Chaque bruitage percussif en rejoue un extrait filtré autrement ; refabriquer
 * une seconde de bruit à chaque dé qui tombe coûterait plus cher que tout le
 * reste du rendu réuni. Le générateur est à état pour que le grain soit le même
 * d'une session à l'autre.
 *
 * Rend `null` quand le contexte ne sait pas fabriquer de tampon — c'est le cas
 * de la doublure des tests, et le repli silencieux vaut mieux qu'une exception
 * levée depuis un gestionnaire de clic.
 */
let reserve: AudioBuffer | null = null;

export function bruitBlanc(ctx: AudioContext): AudioBuffer | null {
  if (reserve !== null && reserve.sampleRate === ctx.sampleRate) return reserve;
  if (typeof ctx.createBuffer !== 'function') return null;
  try {
    const taille = Math.floor(ctx.sampleRate * 1.2);
    const tampon = ctx.createBuffer(1, taille, ctx.sampleRate);
    const donnees = tampon.getChannelData(0);
    let etat = 123456789;
    for (let i = 0; i < taille; i += 1) {
      etat = (Math.imul(etat, 1664525) + 1013904223) >>> 0;
      donnees[i] = etat / 2147483648 - 1;
    }
    reserve = tampon;
    return tampon;
  } catch {
    return null;
  }
}
