/**
 * Le serveur HTTP et le canal temps réel.
 *
 * `createYamstomServer` ne se met pas à l'écoute : elle rend le serveur nu.
 * C'est ce qui permet à `index.ts` d'ouvrir un port en hébergement classique,
 * et à `api/socket.ts` de laisser la plateforme s'en charger quand le tout
 * tourne en fonctions.
 */

import { createServer, type Server as HttpServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import express from 'express';
import { Server as IOServer, type Socket } from 'socket.io';

import {
  socketPathFor,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type Ack,
} from '@yamstom/engine';

import { RoomError, RoomManager, type Emitter } from './rooms.js';

export const SOCKET_PATH = socketPathFor(process.env);

type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/** Le client compilé, s'il a été construit à côté. */
function clientDist(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(here, '../../client/dist');
  return existsSync(candidate) ? candidate : null;
}

/**
 * Enveloppe d'accusé de réception.
 *
 * Toute erreur métier devient une réponse négative lisible ; tout le reste
 * remonte, parce qu'une erreur inattendue ne doit pas être maquillée en refus
 * ordinaire.
 */
function handle<T>(ack: ((result: Ack<T>) => void) | undefined, run: () => T): void {
  try {
    const data = run();
    ack?.({ ok: true, data });
  } catch (error) {
    if (error instanceof RoomError) {
      ack?.({ ok: false, error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Erreur inattendue';
    ack?.({ ok: false, error: message });
  }
}

/** L'origine d'un client, pour le bridage. Derrière un proxy, l'en-tête. */
function originOf(socket: GameSocket): string {
  const forwarded = socket.handshake.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  return (first ?? socket.handshake.address).trim();
}

export function createYamstomServer(): HttpServer {
  const app = express();
  app.get('/health', (_request, response) => {
    response.json({ ok: true });
  });

  const dist = clientDist();
  if (dist !== null) {
    app.use(express.static(dist));
    // Le routage du client se fait par hash : tout chemin inconnu rend l'index.
    app.get(/.*/, (_request, response) => {
      response.sendFile(resolve(dist, 'index.html'));
    });
  }

  const httpServer = createServer(app);
  const io = new IOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    path: SOCKET_PATH,
    addTrailingSlash: false,
    // Le repli en long-polling suppose un état partagé entre deux requêtes, ce
    // qu'un hébergement en fonctions n'a pas.
    transports: ['websocket'],
    cors: { origin: true },
    maxHttpBufferSize: 16 * 1024,
  });

  const emitter: Emitter = {
    toRoom: (code, event, payload) => {
      io.to(code).emit(event, payload as never);
    },
    toSocket: (socketId, event, payload) => {
      io.to(socketId).emit(event, payload as never);
    },
  };

  const manager = new RoomManager(emitter);

  io.on('connection', (socket: GameSocket) => {
    const origin = originOf(socket);

    socket.on('room:create', (payload, ack) => {
      handle(ack, () => {
        const result = manager.create(socket.id, origin, payload?.name, payload?.options);
        void socket.join(result.code);
        return result;
      });
    });

    socket.on('room:join', (payload, ack) => {
      handle(ack, () => {
        const result = manager.join(socket.id, origin, payload?.code, payload?.name, payload?.token);
        void socket.join(result.code);
        return result;
      });
    });

    socket.on('room:add-bot', (_payload, ack) => {
      handle(ack, () => {
        manager.addBot(socket.id);
        return null;
      });
    });

    socket.on('room:remove-bot', (payload, ack) => {
      handle(ack, () => {
        manager.removeBot(socket.id, payload?.seat);
        return null;
      });
    });

    socket.on('room:options', (payload, ack) => {
      handle(ack, () => {
        manager.setOptions(socket.id, payload?.options);
        return null;
      });
    });

    socket.on('room:start', (_payload, ack) => {
      handle(ack, () => {
        manager.start(socket.id);
        return null;
      });
    });

    socket.on('room:rematch', (_payload, ack) => {
      handle(ack, () => {
        manager.rematch(socket.id);
        return null;
      });
    });

    socket.on('room:leave', (_payload, ack) => {
      handle(ack, () => {
        manager.leave(socket.id);
        return null;
      });
    });

    // Les deux actions de jeu. Le siège de l'auteur vient de la session, jamais
    // du message : un client ne peut pas jouer à la place d'un autre.
    socket.on('game:roll', (payload, ack) => {
      handle(ack, () => {
        manager.roll(socket.id, payload?.keep);
        return null;
      });
    });

    socket.on('game:score', (payload, ack) => {
      handle(ack, () => {
        manager.score(socket.id, payload?.slot);
        return null;
      });
    });

    socket.on('disconnect', () => {
      manager.disconnect(socket.id);
    });
  });

  return httpServer;
}
