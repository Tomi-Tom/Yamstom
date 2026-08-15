/**
 * Point d'entrée temps réel pour un hébergement en fonctions (Vercel).
 *
 * La plateforme se charge de l'écoute : on exporte le serveur HTTP tel quel,
 * elle lui transmet les requêtes et gère la bascule en WebSocket. Le client
 * vise `/api/socket/socket.io`, préfixe imposé par l'emplacement du fichier.
 *
 * En dehors de ce contexte, `packages/server/src/index.ts` ouvre un port
 * classique et sert aussi le client statique.
 */

import { createYamstomServer } from '../packages/server/src/app.js'

export default createYamstomServer()
