/**
 * La preuve du chantier : une connexion qui dépasse les cinq minutes.
 *
 * Tout le reste — la persistance, le transport, le Durable Object — n'a été
 * entrepris que pour ça. Une fonction Vercel coupe la connexion à 300 s parce
 * qu'elle vit dans une invocation ; un Durable Object n'en a pas.
 *
 * Le scénario est volontairement bête : on ouvre une table, on ne fait plus
 * rien pendant plus longtemps que le plafond qu'on prétend avoir supprimé,
 * puis on rejoue. Si la connexion a été coupée et rétablie en douce, le compteur
 * de reconnexions le dira ; si la table avait disparu, l'action échouerait.
 *
 *     YAMSTOM_CHANNEL_URL=wss://… npx tsx packages/server/src/smoke-endurance.ts
 */

import { WebSocket } from 'ws';

import { Channel, type JoinResult, type SocketLike, type SyncPayload } from '@yamstom/engine';

const HOLD_MS = Number(process.env.YAMSTOM_HOLD_MS ?? 360_000);

function fail(message: string): never {
  console.error(`ÉCHEC : ${message}`);
  process.exit(1);
}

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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const url = process.env.YAMSTOM_CHANNEL_URL;
  if (url === undefined || url.length === 0) fail('YAMSTOM_CHANNEL_URL est requis');

  let drops = 0;
  let opens = 0;
  const channel = new Channel(() => adapt(url));
  channel.on('disconnect', () => {
    drops += 1;
    console.log(`  … coupure ${String(drops)} à ${new Date().toISOString()}`);
  });
  channel.on('connect', () => {
    opens += 1;
  });

  let last: SyncPayload | null = null;
  channel.on('sync', (payload) => {
    last = payload;
  });

  while (!channel.connected) await wait(50);
  const table = await channel.request<JoinResult>('room:create', {
    name: 'Sentinelle',
    options: {},
  });
  console.log(`Table ${table.code} ouverte sur ${url}`);
  console.log(`On ne touche plus à rien pendant ${String(Math.round(HOLD_MS / 1000))} s…`);

  const start = Date.now();
  while (Date.now() - start < HOLD_MS) {
    await wait(30_000);
    const held = Math.round((Date.now() - start) / 1000);
    console.log(`  ${String(held)} s — connecté : ${String(channel.connected)}`);
  }

  // La connexion a-t-elle tenu, et la table est-elle toujours là ?
  const elapsed = Math.round((Date.now() - start) / 1000);
  await channel.request('room:add-bot', {});
  await wait(500);
  const players = last === null ? 0 : (last as SyncPayload).room.players.length;
  if (players !== 2) fail(`la table a perdu ses joueurs (${String(players)} au lieu de 2)`);

  console.log('');
  console.log(`Tenu ${String(elapsed)} s sans rien envoyer.`);
  console.log(`  coupures subies : ${String(drops)}`);
  console.log(`  ouvertures      : ${String(opens)} (1 = jamais rouvert)`);
  console.log('  la table a répondu après l’attente : oui');

  if (elapsed < 300) fail('l’attente n’a pas dépassé le plafond qu’on teste');
  if (drops > 0) {
    console.log('');
    console.log('⚠ La connexion a été coupée puis rétablie : le plafond existe encore.');
    process.exit(1);
  }

  console.log('');
  console.log('Aucune coupure au-delà de cinq minutes. Le plafond a disparu.');
  channel.close();
  process.exit(0);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
