/**
 * Ce que le paquet serveur offre à qui veut l'héberger.
 *
 * Volontairement séparé de `index.ts`, qui lance un processus : un Worker
 * n'ouvre pas de port, il importe ces pièces et les branche à son propre
 * transport. Rien ici ne dépend d'Express, de Socket.IO ni d'un serveur HTTP.
 */

export {
  createMemoryRoomStore,
  RoomError,
  RoomManager,
  type Emitter,
  type Room,
  type RoomStateStore,
} from './rooms.js';
export { Hub, type HubSession, type HubSocket } from './hub.js';
export { RoomConflictError, type RoomStore, type StoredRoom } from './store.js';
