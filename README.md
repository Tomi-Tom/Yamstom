# Yamstom

**TBP-006** · Le Yams en ligne, de 2 à 6 joueurs. Cinq dés, trois lancers par tour, une grille de
treize cases à remplir : le plus haut total gagne.

- En ligne : https://yamstom.tombp.fr
- Statut : jouable, affiché dans l'arcade (https://arcade.tombp.fr)
- Dépôt : https://github.com/Tomi-Tom/Yamstom

## Reprendre en 2 minutes

Prendre **Node 24**. `package.json` annonce « 20 ou plus », mais Vitest et Wrangler, dans les versions
verrouillées, demandent au moins 22.19.

```bash
npm install
npm run dev          # salon local sur le port 3006 + page sur http://localhost:5176
```

`npm run dev` compile le moteur, puis lance les deux ensemble. Séparément : `npm run dev:server`
et `npm run dev:client`. Pour jouer seul, l'hôte ajoute des robots au salon.

Avant de livrer, dans cet ordre (le premier compile le moteur dont les tests ont besoin) :

```bash
npm run typecheck                        # les quatre paquets
npm test                                 # moteur, serveur, client
npm run build                            # la page de production
npm run smoke:ws -w @yamstom/server      # une partie complète sur un salon local
```

Contre le vrai serveur : poser `YAMSTOM_CHANNEL_URL` avant `smoke:ws`. Un essai de six minutes sans
rien envoyer existe aussi : `npx tsx packages/server/src/smoke-endurance.ts` (même variable, obligatoire).

## Où est quoi

```
packages/
  engine/   les règles, en TypeScript pur : ni réseau, ni horloge
  server/   le salon : tables, délais, tirage des dés, robots. Partagé avec le worker
  worker/   le salon en production (Cloudflare Worker + Durable Object)
  client/   la page (React, Vite, Tailwind)
docs/       règles, hébergement, sauvegarde des tables, captures
vendor/     copie figée du paquet commun @tombp/arcade
```

À ouvrir en premier :

- **Règles** : `packages/engine/src/game.ts` (déroulé), `score.ts` (points), `rules.ts` (variantes)
- **Durées** : `packages/engine/src/pacing.ts`
- **Réseau** : `packages/engine/src/protocol.ts` (messages), `channel.ts` (connexion)
- **Serveur** : `packages/server/src/rooms.ts` (tables), `hub.ts` (aiguillage), `store.ts` (magasin des tables)
- **Production** : `packages/worker/src/index.ts`, `store.ts` (sauvegarde), `porte.ts` (sites admis, débit)
- **Page** : `packages/client/src/main.tsx`, `App.tsx`, puis `screens/Home.tsx`, `Lobby.tsx`, `Table.tsx`
- **Grille et dés** : `packages/client/src/components/ScoreGrid.tsx`, `packages/client/src/atelier/des3d/`
- **État côté page** : `packages/client/src/lib/store.ts` et `queue.ts`
- **Décor et styles** : `packages/client/src/atelier/`, `packages/client/src/styles.css`

## Comment ça marche

1. Le joueur garde des dés et relance (`game:roll`), puis choisit une case (`game:score`). Les messages
   passent par WebSocket (une connexion qui reste ouverte) sur `/ws`.
2. **Le serveur tire les dés** et vérifie le coup avec le moteur. L'animation ne fait que montrer un
   résultat déjà décidé.
3. Pour chaque action, il **lit la table, applique, écrit, puis seulement prévient les joueurs** : on
   n'annonce jamais un état qui n'est pas enregistré.

**État.** Les tables sont dans le stockage d'un seul Durable Object (un petit serveur à exemplaire
unique chez Cloudflare) : elles **survivent à un redéploiement**. En local, elles sont en mémoire et
disparaissent avec le processus.

**Coupure.** Le navigateur garde un jeton (`yamstom.tokens`) qui rend la place au retour. Un robot joue
pour l'absent après 60 s de coupure ou deux tours manqués de suite ; sans limite de temps, après 2 min
d'inaction. Le joueur reprend la main dès son premier geste. Une table vide disparaît après 15 min.

**Déroulé.** Un tour dure 45 s par défaut, réglable ou sans limite. Le premier joueur est tiré au sort,
puis change à chaque revanche. Les variantes (quatrième lancer de secours, Yams sec à 100 points,
départage des égalités…) se choisissent avant de commencer.

## L'univers et le téléphone

**Le téléphone a ses propres écrans**, dans `packages/client/src/poche/` (`poche.css` pour le style,
`telephone.ts` pour savoir si l'on est sur un téléphone). L'ordinateur et la tablette gardent les leurs.

**Un seul téléphone** : `packages/client/src/local/` fait tourner les règles dans la page, sans serveur ni
réseau, robots compris, et reprend la partie après un rechargement. Adresse directe : `#/ici`.

« L'Atelier » : 17 h en hiver, au fond de la quincaillerie, une lampe sur l'établi, du hêtre et de la
fonte. Polices Big Shoulders Stencil, Archivo Narrow et Caveat Brush, livrées avec le jeu.

Sur grand écran, la scène est dessinée en 1920 × 1080 puis mise à l'échelle
(`packages/client/src/atelier/geometrie.ts`).

## Mise en ligne

- **La page part toute seule** : chaque push sur `main` est reconstruit par Vercel (`vercel.json`).
- **Le serveur se déploie à la main**, après `npx wrangler login` une fois :

```bash
npm run build -w @yamstom/engine && npm run deploy -w @yamstom/worker
```

Santé du serveur : https://yamstom-salon.yamstom-worker.workers.dev/health

Variables (noms seulement) : `VITE_CHANNEL_URL` (adresse du serveur, posée dans `vercel.json`),
`ORIGINES` (sites admis, dans `packages/worker/wrangler.jsonc`), `PORT` (salon local) ; pour les
essais, `YAMSTOM_BOT_DELAY_MS`, `YAMSTOM_CHANNEL_URL`, `YAMSTOM_HOLD_MS`.

## Pièges connus

- **Le port 3006 est aussi celui du salon de Motustom** : ne pas lancer les deux jeux en même temps.
- Les minuteries ne s'enregistrent pas. L'état garde seulement des heures d'échéance, et le serveur
  réarme les minuteries à la première action (voir `docs/PERSISTANCE.md`).
- Deux clics dans la même milliseconde pouvaient s'écraser : les actions d'une table passent par une
  file. Ne pas écrire dans le magasin en la contournant.
- `packages/worker/src/porte.test.ts` n'est jamais lancé : `npm test` l'appelle « si présent », et le
  worker n'a pas de script `test`.
- Si le protocole change, page et worker doivent partir ensemble : Vercel ne déploie pas le worker.
- Changer une fiche au hub ne change rien ici tant que l'archive de `vendor/` n'est pas remplacée.

## Documentation, crédits

- [docs/RULES.md](docs/RULES.md) : les règles numérotées, citées par les tests. En cas de désaccord,
  c'est le code qui a tort
- [docs/HEBERGEMENT.md](docs/HEBERGEMENT.md) : où vit une partie
- [docs/PERSISTANCE.md](docs/PERSISTANCE.md) : comment une table survit à un redéploiement
- [Licences des sons](packages/client/public/sounds/LICENCES.md) : tout est en CC0 (domaine public),
  auteurs nommés fichier par fichier. Sons : Kenney.nl et contributeurs Freesound
