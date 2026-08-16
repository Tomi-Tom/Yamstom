# Où vit une table, et pourquoi ailleurs qu'ici

## Le problème

Le serveur tourne en fonctions Vercel. Une connexion y est plafonnée à **300 s**
(le maximum du plan Hobby, déclaré dans `vercel.json`), et surtout : rien ne
garantit qu'une reconnexion atteigne l'instance précédente. Tant que les tables
vivaient dans une `Map` en mémoire, trois évènements ordinaires coûtaient une
partie en cours :

1. **le recyclage de l'instance** — plus aucune connexion tenue, le processus
   s'éteint et la `Map` avec lui ;
2. **un redéploiement** — certain, à chaque `git push` ;
3. **une reconnexion routée ailleurs** — dès qu'une deuxième instance existe.

Le troisième cas n'arrive pas encore : avec un trafic faible, une seule instance
tiède absorbe tout. C'est ce qui rendait le défaut invisible — et c'est ce qui le
rendait dangereux, puisqu'il se serait déclenché le jour où le site marche.

## La réponse

Une table ne vit plus dans le processus. Chaque action suit le même cycle —
**lire, appliquer, écrire** — à travers un `RoomStore` (`src/store.ts`).

Deux implémentations, un seul contrat, éprouvé par les mêmes tests
(`src/store.contract.test.ts`) :

| | |
|---|---|
| `MemoryRoomStore` | Le défaut. Le comportement d'avant : les tables vivent ici et disparaissent avec le processus. C'est le bon réglage en développement. |
| `RedisRoomStore` | Les tables vivent dans Redis. Elles survivent à l'expiration, au redéploiement et au changement d'instance. |

Le magasin en mémoire **copie à la lecture comme à l'écriture**, exactement comme
le ferait Redis. Sans cela il partagerait des références, les tests ne
prouveraient rien de la production, et une mutation interrompue par une erreur
serait quand même persistée.

## L'allumer

Une seule variable d'environnement. Sans elle, rien ne change.

```
REDIS_URL=rediss://…
```

Elle branche **deux choses à la fois, et elles sont indissociables** :

- les tables passent dans Redis ;
- socket.io reçoit son adaptateur Redis, sans quoi une diffusion émise sur une
  instance n'atteindrait jamais un joueur connecté à une autre. Persister l'état
  sans l'adaptateur donnerait des tables où les joueurs ne se voient pas.

Pour éprouver le pilote Redis, il faut un serveur — les tests de contrat sont
**sautés**, jamais réputés verts, quand `REDIS_URL` manque :

```sh
REDIS_URL=redis://127.0.0.1:6379 npm test -w @yamstom/server
```

## Trois décisions qui méritent d'être expliquées

**Les minuteries ne sont pas sérialisables, donc elles restent locales.** L'état
ne retient que des échéances (`turnDeadline`, `disconnectedUntil`) ; le
`setTimeout` n'est qu'une commodité, armée par l'instance qui tient une
connexion vivante et réarmée par `armTurn` dès la première interaction. Une
table reprise ailleurs retrouve donc son compte à rebours sans que rien ne soit
perdu.

**On sérialise les actions d'une même table, et on réessaie sur conflit.**
Passer par un magasin introduit une attente entre la lecture et l'écriture —
attente qui n'existait pas du temps où tout était synchrone. Deux joueurs
cliquant dans la même milliseconde pouvaient donc lire la même version et
s'écraser l'un l'autre. Une file par code règle le cas courant (à l'intérieur
d'une instance), et jusqu'à trois tentatives règlent le cas restant (entre
instances). C'est testé dans `src/concurrence.test.ts`.

**On ne diffuse qu'après avoir écrit.** Annoncer aux joueurs un état qui vient
d'être refusé serait pire que de ne rien annoncer. Les messages sont donc
tamponnés pendant la transformation — qui est strictement synchrone, ce qui
garantit que rien ne s'intercale — puis envoyés une fois l'écriture acquise.

**Le contenu est opaque pour Redis.** Le script Lua ne décode jamais le JSON de
la table. En Lua, un tableau vide et un objet vide sont la même valeur : un
aller-retour par `cjson` transformerait `[]` en `{}` et corromprait des grilles
sans lever la moindre erreur. Le JSON reste une chaîne, produite et relue par
nous seuls. Un test du contrat verrouille précisément ce point.

## Ce qui reste imparfait, et assumé

- **Les compteurs de bridage** (créations et arrivées par minute) restent par
  instance. C'est une approximation acceptable pour un garde-fou anti-abus ;
  le nombre de tables ouvertes, lui, est bien partagé.
- **Une instance qui meurt laisse ses joueurs marqués « connectés »** dans la
  table, puisque son gestionnaire de déconnexion est parti avec elle. La
  reconnexion corrige l'entrée concernée, et l'expiration Redis (6 h sans
  écriture) nettoie ce que personne ne reprend.
- **Le compteur global peut dériver légèrement** si une table expire sans passer
  par `remove`. C'est un plafond anti-abus, pas une comptabilité.
