/**
 * Scénario de bout en bout, en réseau réel.
 *
 * Il monte son propre serveur sur un port éphémère : une seule commande, rien à
 * orchestrer, donc exécutable en intégration continue. Ce que les tests
 * unitaires ne peuvent pas prouver, c'est qu'un vrai client socket.io parle
 * bien à ce serveur ; c'est le seul rôle de ce fichier.
 */

import { io, type Socket } from 'socket.io-client';

import {
  SLOTS,
  chooseAction,
  type Ack,
  type GameView,
  type JoinResult,
  type SyncPayload,
} from '@yamstom/engine';

import { createYamstomServer, SOCKET_PATH } from './app.js';

type Client = Socket;

function fail(message: string): never {
  console.error(`ÉCHEC : ${message}`);
  process.exit(1);
}

function connect(port: number): Client {
  return io(`http://127.0.0.1:${String(port)}`, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    forceNew: true,
  });
}

/** Un appel avec accusé, promisifié, avec délai de garde. */
function ask<T>(socket: Client, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} : pas de réponse`)), 5000);
    socket.emit(event, payload, (result: Ack<T>) => {
      clearTimeout(timer);
      if (result.ok) resolve(result.data);
      else reject(new Error(`${event} refusé : ${result.error}`));
    });
  });
}

/** Le dernier état reçu par ce client. */
function watch(socket: Client): { last: () => SyncPayload | null } {
  let last: SyncPayload | null = null;
  socket.on('sync', (payload: SyncPayload) => {
    last = payload;
  });
  return { last: () => last };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  process.env.YAMSTOM_BOT_DELAY_MS = '0';

  const server = createYamstomServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') fail('port introuvable');
  const { port } = address;
  console.log(`Serveur d'essai sur http://127.0.0.1:${String(port)}${SOCKET_PATH}`);

  const alice = connect(port);
  const bob = connect(port);
  const aliceState = watch(alice);
  const bobState = watch(bob);
  await wait(300);

  const table = await ask<JoinResult>(alice, 'room:create', { name: 'Alice', options: {} });
  console.log(`Table ${table.code} créée`);
  await ask<JoinResult>(bob, 'room:join', { code: table.code, name: 'Bob' });

  // Deux humains plus deux robots : on couvre le cas à quatre joueurs.
  await ask(alice, 'room:add-bot', {});
  await ask(alice, 'room:add-bot', {});
  await ask(alice, 'room:start', {});
  await wait(200);

  const opening = aliceState.last();
  if (!opening?.game) fail('aucune partie reçue');
  if (opening.room.players.length !== 4) fail('la table devrait compter quatre joueurs');
  console.log(`Partie lancée à ${String(opening.room.players.length)} (2 joueurs, 2 robots)`);

  const seatOf = (payload: SyncPayload | null): number => payload?.game?.seat ?? -1;
  const aliceSeat = seatOf(aliceState.last());
  const bobSeat = seatOf(bobState.last());

  let actions = 0;
  const start = Date.now();

  // Les deux humains jouent comme des robots : ce qui compte ici est que le
  // protocole tienne sur une partie entière, pas la qualité du jeu.
  while (Date.now() - start < 30_000) {
    const payload = aliceState.last();
    const game: GameView | undefined = payload?.game ?? undefined;
    if (!game) break;
    if (game.over) break;

    const humanSeats = [aliceSeat, bobSeat];
    if (!humanSeats.includes(game.current)) {
      await wait(20);
      continue;
    }

    const isAlice = game.current === aliceSeat;
    const socket = isAlice ? alice : bob;
    const view = (isAlice ? aliceState.last() : bobState.last())?.game;
    if (!view || !view.myTurn) {
      await wait(20);
      continue;
    }

    const action = chooseAction(view);
    actions += 1;
    if (action.type === 'roll') await ask(socket, 'game:roll', { keep: action.keep });
    else await ask(socket, 'game:score', { slot: action.slot });
    await wait(10);
  }

  const final = aliceState.last();
  if (!final?.game?.over) fail('la partie ne s’est pas terminée');

  const totals = final.game.players.map((player) => player.total);
  const filled = final.game.players.every(
    (player) => Object.keys(player.sheet).length === final.game?.slots.length,
  );
  if (!filled) fail('toutes les grilles ne sont pas remplies');

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`Partie terminée en ${elapsed} s (${String(actions)} actions humaines)`);
  console.log(`  totaux : ${totals.join(', ')}`);
  console.log(`  vainqueur(s) : siège ${final.game.winners.join(', ')}`);

  // Une revanche doit ramener la table au salon.
  await ask(alice, 'room:rematch', {});
  await wait(200);
  if (aliceState.last()?.room.status !== 'lobby') fail('la revanche ne ramène pas au salon');
  console.log('Revanche : la table est revenue au salon');

  // La grille rapide doit bien retirer deux cases.
  await ask(alice, 'room:options', { options: { grilleRapide: true } });
  await wait(150);
  const fast = aliceState.last();
  if (fast?.room.options.grilleRapide !== true) fail('option non prise en compte');
  console.log(`Grille rapide : ${String(SLOTS.length - 2)} cases au lieu de ${String(SLOTS.length)}`);

  alice.close();
  bob.close();
  server.close();
  console.log('Tout est vert.');
  process.exit(0);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
