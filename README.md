# Yamstom

Le Yams en ligne, de 2 à 6 joueurs. Cinq dés, trois lancers par tour, une
grille de treize cases à remplir : le plus haut total gagne. On ouvre une
table, on coche ses options, on invite par un lien.

**En ligne :** https://yamstom.tombp.fr — fait partie de l'arcade
[arcade.tombp.fr](https://arcade.tombp.fr).

## Ce qui distingue cette version

- **Les variantes de famille se cochent avant de commencer** : quatrième
  lancer de secours une fois par partie (`mulligan`), Yams sec à 100 points,
  départage des égalités… Tout est fixé avant le premier lancer.
- **Les dés sont tirés par le serveur.** Le client ne fait que mettre en scène
  un résultat déjà décidé.
- **Le premier joueur est tiré au sort**, puis tourne d'un siège à chaque
  revanche : l'hôte ne commence pas à tous les coups.

## Commandes

```bash
npm install
npm run dev        # salon local + client sur http://localhost:5176
npm run build      # moteur puis client
npm test           # moteur, serveur, client et worker
npm run typecheck  # les quatre paquets
```

## Structure

```
packages/engine/   Les règles. TypeScript pur, sans dépendance ni réseau.
packages/server/   L'autorité : tables, sièges, minuteries, tirage des dés.
                   Valide chaque action contre le moteur.
packages/client/   L'affichage. Ne décide de rien.
packages/worker/   Le salon en production : Worker Cloudflare + Durable Object.
docs/RULES.md      Les règles numérotées (R1…). Les tests les citent.
docs/HEBERGEMENT.md   Où vit une partie (Vercel, Worker, WebSocket).
docs/PERSISTANCE.md   Comment une table survit aux redéploiements.
```

## Comment c'est tenu

`docs/RULES.md` est normatif : chaque règle porte un identifiant citable, et
les tests s'intitulent par ce numéro (`R43 — un carré est aussi un brelan`).
En cas de désaccord entre le code et ce document, c'est le code qui a tort.

Les tables ne vivent pas en mémoire : chaque action suit le cycle *lire,
appliquer, écrire* à travers un `RoomStore`, stocké dans le Durable Object en
production. Elles survivent ainsi à l'éviction du worker et aux déploiements.
