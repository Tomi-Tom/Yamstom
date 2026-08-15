/** Démarrage autonome : un port, un process, le client statique servi avec. */

import { createYamstomServer, SOCKET_PATH } from './app.js';

// 3004 par défaut : 3002 est déjà pris par le voisin, et deux jeux qui se
// battent pour un port sont deux jeux dont un ne démarre pas.
const PORT = Number(process.env.PORT ?? 3004);

createYamstomServer().listen(PORT, () => {
  console.log(`Yamstom écoute sur http://localhost:${String(PORT)} (canal ${SOCKET_PATH})`);
});
