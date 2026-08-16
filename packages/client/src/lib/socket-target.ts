/**
 * Où joindre le canal temps réel.
 *
 * Trois hébergements possibles, et c'est la seule chose qui les distingue côté
 * client :
 *
 * - **même origine** (développement, ou serveur classique servant le client) :
 *   ni adresse ni chemin particulier, la valeur du protocole suffit ;
 * - **fonctions Vercel** : le canal vit sous la route de la fonction, d'où
 *   `VITE_SOCKET_PATH`, posée par `vercel.json` au build ;
 * - **serveur séparé et persistant** : le client est servi ici, le socket vit
 *   ailleurs, d'où `VITE_SOCKET_URL`.
 *
 * Ce dernier cas est celui qui supprime le plafond de durée : une connexion
 * n'est plafonnée que parce qu'elle est tenue dans une invocation de fonction.
 * Un processus qui écoute sur un port n'a pas d'invocation, donc pas de
 * plafond — le serveur reste autoritaire, et rien n'est concédé à la triche.
 *
 * Décidé au build, jamais à l'exécution : c'est une propriété du déploiement.
 */

import { CHANNEL_PATH, SOCKET_PATH_STANDALONE } from '@yamstom/engine';

export interface SocketTarget {
  /** L'origine à joindre, ou `undefined` pour rester sur celle de la page. */
  url: string | undefined;
  path: string;
}

/** Une valeur de build utilisable, ou rien. */
function text(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  return clean.length > 0 ? clean : undefined;
}

export function socketTarget(env: {
  VITE_SOCKET_URL?: unknown;
  VITE_SOCKET_PATH?: unknown;
}): SocketTarget {
  // La barre finale ferait doubler le séparateur une fois le chemin ajouté.
  const url = text(env.VITE_SOCKET_URL)?.replace(/\/+$/, '');
  // Une adresse séparée signifie canal natif, donc son chemin à lui. Sans
  // adresse, on reste sur celui de Socket.IO, servi par la même origine.
  const fallback = url === undefined ? SOCKET_PATH_STANDALONE : CHANNEL_PATH;
  return { url, path: text(env.VITE_SOCKET_PATH) ?? fallback };
}
