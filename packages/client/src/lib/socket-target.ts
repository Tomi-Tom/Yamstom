/**
 * Où joindre le salon.
 *
 * - **en production**, le Worker Cloudflare : `VITE_CHANNEL_URL`, posée au
 *   build par `vercel.json` ;
 * - **en développement**, l'origine de la page : Vite relaie `/ws` jusqu'au
 *   salon local (`npm run dev`, port 3006).
 *
 * Décidé au build, jamais à l'exécution : c'est une propriété du déploiement.
 * Une fonction pure, pour se tester sans monter de socket.
 */

import { CHANNEL_PATH } from '@yamstom/engine';

/** Une valeur de build utilisable, ou rien. */
function text(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  return clean.length > 0 ? clean : undefined;
}

/**
 * L'adresse absolue du canal.
 *
 * Le navigateur exige un schéma WebSocket : `https` devient `wss`, `http`
 * devient `ws`, et le chemin du canal remplace celui de l'adresse.
 *
 * Une page servie en `https` impose `wss`, **quoi que dise l'adresse
 * configurée**. Le navigateur refuse d'ouvrir un canal en clair depuis une page
 * sûre, et il le refuse à la construction : l'exception remonte au montage et
 * l'application ne s'affiche pas du tout. Deux jeux voisins ont passé la
 * journée en écran noir pour un `http://` laissé dans une variable de
 * déploiement ; la table de Yamstom ne tombera pas par la même porte.
 */
export function channelUrl(env: { VITE_CHANNEL_URL?: unknown }, page: { origin: string; protocol: string }): string {
  const url = new URL(text(env.VITE_CHANNEL_URL) ?? page.origin);
  const secure = page.protocol === 'https:' || url.protocol === 'https:' || url.protocol === 'wss:';
  url.protocol = secure ? 'wss:' : 'ws:';
  url.pathname = CHANNEL_PATH;
  return url.toString();
}
