/**
 * Le salon sur un serveur HTTP Node : `/ws` pour le canal, `/health` pour la
 * santé.
 *
 * Sert au développement (Vite relaie `/ws` jusqu'ici) et aux essais de bout en
 * bout. En production, c'est le Worker qui tient ce rôle, avec le même
 * concentrateur et le même gestionnaire : seul le magasin change (la mémoire
 * ici, le stockage du Durable Object là-bas).
 */

import { createServer, type IncomingMessage, type Server as HttpServer } from 'node:http';

import { WebSocketServer, type WebSocket } from 'ws';

import { CHANNEL_PATH, MAX_FRAME_BYTES } from '@yamstom/engine';

import { Hub } from './hub.js';
import { createMemoryRoomStore, RoomManager } from './rooms.js';

/** L'origine d'un client, pour le bridage. Derrière un proxy, l'en-tête. */
function originOf(request: IncomingMessage): string {
  const forwarded = request.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  return (first ?? request.socket.remoteAddress ?? '').trim();
}

/** Un serveur prêt à écouter : rien n'est ouvert tant qu'on n'appelle pas `listen`. */
export function createYamstomServer(): HttpServer {
  const hub = new Hub();
  hub.serve(new RoomManager(hub, createMemoryRoomStore()));

  const httpServer = createServer((request, response) => {
    if (request.url === '/health') {
      response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`Rien ici. Le salon écoute sur ${CHANNEL_PATH}.`);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  httpServer.on('upgrade', (request, socket, head) => {
    if (!(request.url ?? '').startsWith(CHANNEL_PATH)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (client) => {
      attach(hub, client, originOf(request));
    });
  });

  return httpServer;
}

function attach(hub: Hub, client: WebSocket, origin: string): void {
  const session = hub.attach(
    {
      send: (data) => {
        // Une socket qui se ferme pendant qu'on lui parle n'est pas une erreur.
        if (client.readyState === client.OPEN) client.send(data);
      },
      close: () => {
        client.close();
      },
    },
    origin,
  );

  client.on('message', (raw: unknown) => {
    void session.receive(String(raw)).catch((error: unknown) => {
      console.error('Message mal traité', error);
    });
  });

  client.on('close', () => {
    void session.close().catch((error: unknown) => {
      console.error('Fermeture mal refermée', error);
    });
  });

  client.on('error', (error: Error) => {
    console.error('Canal en erreur', error.message);
  });
}
