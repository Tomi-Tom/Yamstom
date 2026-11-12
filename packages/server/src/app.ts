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
import { Redis } from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server as IOServer, type Socket } from 'socket.io';

import {
  socketPathFor,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type Ack,
} from '@yamstom/engine';

import {
  createMemoryRoomStore,
  RoomError,
  RoomManager,
  type Emitter,
  type Room,
  type RoomStateStore,
} from './rooms.js';
import { RedisRoomStore } from './redis-store.js';
import { Hub } from './hub.js';
import { mountChannel } from './ws-node.js';

export const SOCKET_PATH = socketPathFor(process.env);

/**
 * Où ranger les tables, et comment se parler entre instances.
 *
 * Sans `REDIS_URL`, rien ne change : les tables vivent dans ce processus, comme
 * avant. C'est le bon réglage en développement et pour un hébergement à un
 * seul processus.
 *
 * Avec `REDIS_URL`, deux choses arrivent ensemble, et elles sont indissociables :
 *
 * - **les tables passent dans Redis**, donc elles survivent à l'expiration de
 *   la fonction, à un redéploiement, et à une reconnexion qui atterrit sur une
 *   autre instance ;
 * - **socket.io reçoit son adaptateur**, sans quoi une diffusion émise sur une
 *   instance n'atteindrait jamais un joueur connecté à une autre. Persister
 *   l'état sans l'adaptateur donnerait des tables où les joueurs ne se voient
 *   pas : c'est pour ça que les deux sont branchés au même endroit.
 */
function wireStore(io: IOServer): RoomStateStore {
  const url = process.env.REDIS_URL;
  if (url === undefined || url.length === 0) return createMemoryRoomStore();

  const client = new Redis(url, { maxRetriesPerRequest: null, lazyConnect: false });
  const subscriber = client.duplicate();
  for (const connection of [client, subscriber]) {
    // Un Redis injoignable ne doit pas abattre le serveur : les parties en
    // cours continuent en mémoire, et la connexion se rétablit toute seule.
    connection.on('error', (error: Error) => {
      console.error('Redis', error.message);
    });
  }

  io.adapter(createAdapter(client, subscriber));
  return new RedisRoomStore<Room>(client);
}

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
function handle<T>(ack: ((result: Ack<T>) => void) | undefined, run: () => Promise<T>): void {
  run().then(
    (data) => {
      ack?.({ ok: true, data });
    },
    (error: unknown) => {
      if (error instanceof RoomError) {
        ack?.({ ok: false, error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'Erreur inattendue';
      ack?.({ ok: false, error: message });
    },
  );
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

  const store = wireStore(io);
  const manager = new RoomManager(emitter, store);

  // Le canal natif, à côté de Socket.IO et non à sa place, et **éteint par
  // défaut**.
  //
  // Les deux transports partagent le magasin mais pas leurs sessions : une
  // table où deux joueurs arriveraient chacun par un transport différent
  // verrait la moitié de ses diffusions se perdre, faute pour chaque
  // concentrateur de connaître les sockets de l'autre. Tant que la bascule
  // n'est pas faite, on n'ouvre donc le canal natif que sur demande explicite
  // — ce que font les essais, et rien d'autre.
  if (process.env.YAMSTOM_NATIVE_CHANNEL === '1') {
    const hub = new Hub();
    hub.serve(new RoomManager(hub, store));
    mountChannel(httpServer, hub);
  }

  io.on('connection', (socket: GameSocket) => {
    const origin = originOf(socket);

    socket.on('room:create', (payload, ack) => {
      handle(ack, async () => {
        const result = await manager.create(socket.id, origin, payload?.name, payload?.options);
        void socket.join(result.code);
        return result;
      });
    });

    socket.on('room:join', (payload, ack) => {
      handle(ack, async () => {
        const result = await manager.join(
          socket.id,
          origin,
          payload?.code,
          payload?.name,
          payload?.token,
        );
        void socket.join(result.code);
        return result;
      });
    });

    socket.on('room:add-bot', (_payload, ack) => {
      handle(ack, async () => {
        await manager.addBot(socket.id);
        return null;
      });
    });

    socket.on('room:remove-bot', (payload, ack) => {
      handle(ack, async () => {
        await manager.removeBot(socket.id, payload?.seat);
        return null;
      });
    });

    socket.on('room:options', (payload, ack) => {
      handle(ack, async () => {
        await manager.setOptions(socket.id, payload?.options);
        return null;
      });
    });

    socket.on('room:start', (_payload, ack) => {
      handle(ack, async () => {
        await manager.start(socket.id);
        return null;
      });
    });

    socket.on('room:rematch', (_payload, ack) => {
      handle(ack, async () => {
        await manager.rematch(socket.id);
        return null;
      });
    });

    socket.on('room:leave', (_payload, ack) => {
      handle(ack, async () => {
        await manager.leave(socket.id);
        return null;
      });
    });

    socket.on('room:resume', (_payload, ack) => {
      handle(ack, async () => {
        await manager.resume(socket.id);
        return null;
      });
    });

    // Les deux actions de jeu. Le siège de l'auteur vient de la session, jamais
    // du message : un client ne peut pas jouer à la place d'un autre.
    socket.on('game:roll', (payload, ack) => {
      handle(ack, async () => {
        await manager.roll(socket.id, payload?.keep);
        return null;
      });
    });

    socket.on('game:score', (payload, ack) => {
      handle(ack, async () => {
        await manager.score(socket.id, payload?.slot);
        return null;
      });
    });

    socket.on('disconnect', () => {
      // Personne n'attend d'accusé ici : on trace et on laisse filer.
      void manager.disconnect(socket.id).catch((error: unknown) => {
        console.error('Déconnexion mal refermée', error);
      });
    });
  });

  return httpServer;
}
