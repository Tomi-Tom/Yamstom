# Où vit une partie

- **La page** est servie par Vercel, rebâtie à chaque poussée sur `main`
  (`vercel.json`). Son build pose `VITE_CHANNEL_URL`, l'adresse du salon.
- **Les tables** vivent dans le Worker Cloudflare `yamstom-salon`
  (`packages/worker`), dans un seul Durable Object, et dans son stockage (voir
  `PERSISTANCE.md`). Le worker importe le concentrateur et le gestionnaire de
  `@yamstom/server` tels quels : `Hub` aiguille, `RoomManager` tient les tables.
- **Le canal** est un WebSocket nu sur `/ws` : des cadres `req` / `ack` / `ev`
  (`packages/engine/src/transport.ts`), et côté client un `Channel` qui corrèle
  les accusés et se reconnecte seul (`channel.ts`).
- **En développement**, `npm run dev` lance le client Vite (port 5176) et un
  petit salon Node sur `ws` (port 3006, `packages/server/src/ws-node.ts`) qui
  monte le même `Hub` et le même `RoomManager`, sur un magasin en mémoire : le
  protocole est identique à celui du Worker. Vite relaie `/ws` jusqu'à lui, le
  client n'a rien à configurer.

Le worker se déploie depuis `packages/worker` (`npx wrangler deploy`) ; sa santé
se lit sur `https://yamstom-salon.yamstom-worker.workers.dev/health`.

## Éprouver

```sh
# une partie complète, sur un salon Node monté pour l'occasion
npm run smoke:ws -w @yamstom/server

# la même contre le Worker déployé
YAMSTOM_CHANNEL_URL=wss://yamstom-salon.yamstom-worker.workers.dev/ws npm run smoke:ws -w @yamstom/server

# six minutes sans rien envoyer : aucune coupure attendue
YAMSTOM_CHANNEL_URL=wss://…/ws npx tsx packages/server/src/smoke-endurance.ts
```
