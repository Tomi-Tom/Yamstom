# Où vit une table

Une table ne vit pas dans le tas du gestionnaire. Chaque action suit le même
cycle — **lire, appliquer, écrire** — à travers un `RoomStore`
(`packages/server/src/store.ts`).

Deux implémentations, un seul contrat :

| | |
|---|---|
| `DurableRoomStore` (`packages/worker/src/store.ts`) | La production. Les tables vivent dans le stockage du Durable Object : elles survivent à l'éviction de l'objet et aux redéploiements du worker. |
| `MemoryRoomStore` | Le salon local de développement, et la doublure des tests (`src/store.contract.test.ts`). Les tables disparaissent avec le processus. |

Le magasin en mémoire **copie à la lecture comme à l'écriture**, exactement comme
le fait un stockage persistant. Sans cela il partagerait des références, les
tests ne prouveraient rien de la production, et une mutation interrompue par une
erreur serait quand même persistée.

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

## Ce qui reste imparfait, et assumé

- **Les compteurs de bridage** (créations et arrivées par minute) vivent en
  mémoire de l'objet : une éviction les remet à zéro. C'est une approximation
  acceptable pour un garde-fou anti-abus ; le nombre de tables ouvertes, lui,
  est bien stocké.
- **Le compteur global peut dériver légèrement** si une table disparaît sans
  passer par `remove`. C'est un plafond anti-abus, pas une comptabilité.
