/**
 * Le même scénario de bout en bout, mais sur le canal natif.
 *
 * `smoke.ts` prouve que Socket.IO parle bien au serveur ; celui-ci prouve la
 * même chose du transport qui doit le remplacer. Tant que les deux passent, la
 * bascule ne repose sur aucune supposition : on tient une partie entière,
 * robots compris, sur du WebSocket nu.
 */

import { WebSocket } from 'ws';

import {
  Channel,
  CHANNEL_PATH,
  chooseAction,
  SLOTS,
  type GameView,
  type JoinResult,
  type SocketLike,
  type SyncPayload,
} from '@yamstom/engine';

import { createYamstomServer } from './app.js';

function fail(message: string): never {
  console.error(`ÉCHEC : ${message}`);
  process.exit(1);
}

/**
 * Adapte une socket `ws` à ce que le canal attend.
 *
 * Deux différences avec le navigateur : `ws` livre les messages en `Buffer`, et
 * il faut donc les rendre en texte ; et ses gestionnaires se posent par
 * propriété comme dans le navigateur, ce qui rend l'adaptation minuscule.
 */
function adapt(url: string): SocketLike {
  const socket = new WebSocket(url);
  const like: SocketLike = {
    send: (data) => socket.send(data),
    close: () => socket.close(),
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
  };
  socket.onopen = () => like.onopen?.();
  socket.onclose = () => like.onclose?.();
  socket.onerror = () => like.onerror?.();
  socket.onmessage = (event: { data: unknown }) => {
    like.onmessage?.({ data: String(event.data) });
  };
  return like;
}

function connect(url: string): Channel {
  return new Channel(() => adapt(url));
}

function opened(channel: Channel): Promise<void> {
  if (channel.connected) return Promise.resolve();
  return new Promise((resolve) => {
    channel.on('connect', function ready() {
      channel.off('connect', ready);
      resolve();
    });
  });
}

/** Le dernier état reçu par ce joueur. */
function watch(channel: Channel): { last: () => SyncPayload | null } {
  let last: SyncPayload | null = null;
  channel.on('sync', (payload) => {
    last = payload;
  });
  return { last: () => last };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  process.env.YAMSTOM_BOT_DELAY_MS = '0';
  // L'essai est le seul endroit qui allume le canal natif pour l'instant.
  process.env.YAMSTOM_NATIVE_CHANNEL = '1';

  // Avec une adresse fournie, on éprouve un serveur déjà debout — un Worker
  // local ou déployé. Sans, on monte le serveur Node ici même.
  const external = process.env.YAMSTOM_CHANNEL_URL;
  let server: ReturnType<typeof createYamstomServer> | null = null;
  let url: string;

  if (external !== undefined && external.length > 0) {
    url = external;
    console.log(`Serveur visé : ${url}`);
  } else {
    server = createYamstomServer();
    await new Promise<void>((resolve) => server?.listen(0, resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') fail('port introuvable');
    url = `ws://127.0.0.1:${String(address.port)}${CHANNEL_PATH}`;
    console.log(`Serveur d'essai sur ${url}`);
  }

  const alice = connect(url);
  const bob = connect(url);
  const aliceState = watch(alice);
  const bobState = watch(bob);
  await Promise.all([opened(alice), opened(bob)]);
  console.log('Deux canaux ouverts');

  const table = await alice.request<JoinResult>('room:create', { name: 'Alice', options: {} });
  console.log(`Table ${table.code} créée`);
  await bob.request<JoinResult>('room:join', { code: table.code, name: 'Bob' });

  // Deux humains plus deux robots : on couvre le cas à quatre joueurs.
  await alice.request('room:add-bot', {});
  await alice.request('room:add-bot', {});
  await alice.request('room:start', {});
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

  // Large à dessein : contre un serveur distant, les robots gardent leur délai
  // de réflexion (650 ms), ce qui suffit à dépasser une demi-minute.
  const budget = external === undefined ? 30_000 : 180_000;
  while (Date.now() - start < budget) {
    const payload = aliceState.last();
    const game: GameView | undefined = payload?.game ?? undefined;
    if (!game || game.over) break;

    if (![aliceSeat, bobSeat].includes(game.current)) {
      await wait(20);
      continue;
    }

    const isAlice = game.current === aliceSeat;
    const channel = isAlice ? alice : bob;
    const view = (isAlice ? aliceState.last() : bobState.last())?.game;
    if (!view || !view.myTurn) {
      await wait(20);
      continue;
    }

    const action = chooseAction(view);
    actions += 1;
    if (action.type === 'roll') await channel.request('game:roll', { keep: action.keep });
    else await channel.request('game:score', { slot: action.slot });
    await wait(10);
  }

  const final = aliceState.last();
  if (!final?.game?.over) fail('la partie ne s’est pas terminée');

  const filled = final.game.players.every(
    (player) => Object.keys(player.sheet).length === final.game?.slots.length,
  );
  if (!filled) fail('toutes les grilles ne sont pas remplies');

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`Partie terminée en ${elapsed} s (${String(actions)} actions humaines)`);
  console.log(`  totaux : ${final.game.players.map((player) => player.total).join(', ')}`);
  console.log(`  vainqueur(s) : siège ${final.game.winners.join(', ')}`);

  await alice.request('room:rematch', {});
  await wait(200);
  if (aliceState.last()?.room.status !== 'lobby') fail('la revanche ne ramène pas au salon');
  console.log('Revanche : la table est revenue au salon');

  await alice.request('room:options', { options: { grilleRapide: true } });
  await wait(150);
  if (aliceState.last()?.room.options.grilleRapide !== true) fail('option non prise en compte');
  console.log(`Grille rapide : ${String(SLOTS.length - 2)} cases au lieu de ${String(SLOTS.length)}`);

  // Un refus doit rester lisible de bout en bout.
  const refus = await bob.request('room:start', {}).then(
    () => null,
    (error: Error) => error.message,
  );
  if (refus === null || !refus.includes('hôte')) fail('un refus métier ne remonte pas');
  console.log(`Refus transmis tel quel : « ${refus} »`);

  alice.close();
  bob.close();
  server?.close();
  console.log('Tout est vert.');
  process.exit(0);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
