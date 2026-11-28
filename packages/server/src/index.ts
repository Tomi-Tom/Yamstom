/** Le salon local, pour le développement : `PORT` (3006 par défaut). */

import { CHANNEL_PATH } from '@yamstom/engine';

import { createYamstomServer } from './ws-node.js';

// 3006, comme TBP-006 : chacun son rang dans l'arcade (Garoutom tient 3004),
// et deux jeux qui se battent pour un port sont deux jeux dont un ne démarre pas.
const PORT = Number(process.env.PORT ?? 3006);

createYamstomServer().listen(PORT, () => {
  console.log(`Le salon de Yamstom écoute sur ws://localhost:${String(PORT)}${CHANNEL_PATH}`);
});
