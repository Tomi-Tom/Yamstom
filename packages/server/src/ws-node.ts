/**
 * Le canal natif, monté sur un serveur HTTP Node.
 *
 * C'est l'implémentation « ici et maintenant » du transport : elle sert à
 * l'éprouver contre le serveur existant, sans rien déployer et sans toucher à
 * Socket.IO, qui continue de tourner à côté. Le jour où le salon déménagera
 * dans un Worker, seul ce fichier sera remplacé — le concentrateur et le canal
 * client, eux, ne bougeront pas.
 */

import type { Server as HttpServer } from 'node:http';

import { WebSocketServer, type WebSocket } from 'ws';

import { CHANNEL_PATH, MAX_FRAME_BYTES } from '@yamstom/engine';

import { Hub } from './hub.js';

/** L'origine d'un client, pour le bridage. Derrière un proxy, l'en-tête. */
function originOf(request: { headers: Record<string, unknown>; socket: { remoteAddress?: string } }): string {
  const forwarded = request.headers['x-forwarded-for'];
  const first =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : Array.isArray(forwarded)
        ? String(forwarded[0])
        : undefined;
  return (first ?? request.socket.remoteAddress ?? '').trim();
}

/**
 * Ouvre le canal natif sur le serveur donné.
 *
 * `noServer` plutôt qu'un port à soi : Socket.IO occupe déjà le même serveur
 * HTTP, et deux écouteurs sur la même bascule d'protocole se marcheraient
 * dessus. On n'accepte donc la bascule que sur notre chemin.
 */
export function mountChannel(httpServer: HttpServer, hub: Hub, path = CHANNEL_PATH): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = request.url ?? '';
    // Ne rien répondre aux autres chemins : Socket.IO écoute le sien, et une
    // réponse de notre part le priverait de sa connexion.
    if (!url.startsWith(path)) return;
    wss.handleUpgrade(request, socket, head, (client) => {
      wss.emit('connection', client, request);
      attach(hub, client, originOf(request as never));
    });
  });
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
