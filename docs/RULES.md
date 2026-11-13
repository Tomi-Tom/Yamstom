# Yamstom — Règles de référence

Document normatif. Toute règle porte un identifiant `Rn` **citable par les tests**
(`it('R43 — un carré est aussi un brelan', ...)`). En cas de désaccord entre le code
et ce document, c'est le code qui a tort.

Yamstom est le Yams (Yahtzee) en ligne, de 2 à 6 joueurs. Cinq dés, trois lancers par
tour, une grille de treize cases à remplir. Le plus haut total gagne.

---

## 1. Vocabulaire et cadre

- **R1** — Une partie oppose de 2 à 6 joueurs. Chaque joueur occupe un **siège**
  (`seat`), numéroté de `0` à `n-1`. L'ordre des sièges est l'ordre de jeu.
- **R2** — Un **tour** (`turn`) est numéroté à partir de `1`. Au tour `t`, tous les
  sièges jouent une fois, dans l'ordre croissant des sièges **à partir du premier
  joueur** `first` : `first, first+1, … n-1, 0, … first-1`. Le tour change quand la main
  revient à `first`.
- **R2a** — Le moteur reçoit `first` à la création (`0` par défaut). Le serveur le
  **tire au sort** à la première partie d'une table, puis le fait **tourner d'un siège**
  à chaque revanche : l'hôte ne commence pas à tous les coups.
- **R3** — Un **dé** est un entier de `1` à `6`. Une **main** est un tableau de cinq
  dés. La position des dés dans le tableau est stable (voir R23).
- **R4** — Une **case** (`Slot`) est l'un des treize identifiants de la §5. Une case
  est soit **vide**, soit **remplie** avec une valeur entière ≥ 0. Une case remplie ne
  peut plus jamais changer.
- **R5** — Il n'y a **aucune information secrète** dans Yamstom : tous les joueurs
  voient toutes les grilles, tous les dés, tous les scores, à tout instant.

---

## 2. Le tour d'un joueur

- **R10** — Un tour commence par un **premier lancer** des cinq dés. Le joueur ne peut
  rien faire d'autre avant d'avoir lancé (R81).
- **R11** — Après un lancer, le joueur peut **garder** autant de dés qu'il veut
  (de zéro à cinq) et **relancer** les autres.
- **R12** — Un tour comporte **au plus trois lancers**. Seule exception : le
  quatrième lancer de l'option `mulligan`, une fois par partie et par joueur (R182).
- **R13** — Le joueur **doit** terminer son tour en inscrivant un résultat dans une
  case encore vide de sa grille, **même si ce résultat vaut zéro**. On ne passe jamais
  son tour.
- **R14** — Le joueur peut inscrire **avant** d'avoir épuisé ses trois lancers : après
  le premier ou le deuxième lancer. Les lancers non utilisés sont perdus.
- **R15** — Inscrire termine immédiatement le tour du joueur. La main est jetée ; le
  siège suivant commence un nouveau tour avec un compteur de lancers remis à zéro.
- **R16** — Les dés du tour précédent n'ont aucune influence sur le tour suivant.

### Le premier lancer

- **R20** — Le premier lancer d'un tour se fait obligatoirement avec
  `keep = [false, false, false, false, false]`. Les cinq dés sont tirés.
- **R21** — Un premier lancer qui garderait au moins un dé est **illégal** (R72).
  Il n'y a rien à garder : la main n'existe pas encore.

### Les relances

- **R22** — Une relance prend un masque `keep` de **longueur exactement 5**. `keep[i] =
  true` signifie « le dé en position `i` est conservé tel quel ».
- **R23** — Les dés conservent leur position. Pour chaque `i` tel que `keep[i] ===
  false`, le dé en position `i` est remplacé par un nouveau tirage. Les autres sont
  inchangés, valeur **et** position. L'affichage peut trier les dés ; le moteur, jamais.
- **R24** — `keep = [true × 5]` lors d'une relance est **légal** : c'est un lancer qui
  ne change rien et qui consomme un lancer. Le moteur ne juge pas de l'intérêt du coup.
- **R25** — Les dés sont tirés **par le moteur**, via le `Rng` injecté, dans l'ordre
  croissant des positions relancées. Jamais par le client (R91).

---

## 3. La grille

- **R30** — La grille comporte treize cases, dans cet ordre canonique :

  | # | id | section |
  |---|---|---|
  | 1 | `as` | haute |
  | 2 | `deux` | haute |
  | 3 | `trois` | haute |
  | 4 | `quatre` | haute |
  | 5 | `cinq` | haute |
  | 6 | `six` | haute |
  | 7 | `brelan` | basse |
  | 8 | `carre` | basse |
  | 9 | `full` | basse |
  | 10 | `petiteSuite` | basse |
  | 11 | `grandeSuite` | basse |
  | 12 | `yams` | basse |
  | 13 | `chance` | basse |

- **R31** — Cet ordre est celui de l'affichage, celui du départage des égalités
  internes (R64, R121) et celui de la contrainte `ordreLibre` désactivée (R114).
- **R32** — Une partie dure **autant de tours qu'il y a de cases** : 13 en règle de
  base, 11 avec l'option `grilleRapide` (R112).

---

## 4. Zéro volontaire

- **R40** — Inscrire dans une case dont la condition n'est pas remplie est **légal** :
  la case vaut alors **0** et est **consommée**. C'est ce qu'on appelle « barrer une
  case ». C'est un choix fréquent et parfaitement normal, pas une erreur.
- **R41** — Le moteur ne met **jamais** en garde, ne demande **jamais** confirmation,
  n'interdit **jamais** un zéro volontaire. Un avertissement éventuel est une affaire
  d'interface, pas de règle.
- **R42** — Un joueur peut barrer une case même s'il existe une case qui rapporterait
  des points. Aucun « meilleur coup » n'est imposé.

---

## 5. Calcul de chaque case

`scoreFor(dice, slot, options)` est la fonction publique qui calcule ces valeurs. Elle
est **pure** : mêmes entrées, même sortie, aucun effet de bord, aucune dépendance à
l'état de la partie (voir R95 pour le cas du joker).

Convention des exemples : la main est notée `[a,b,c,d,e]`, l'ordre est sans importance
pour le calcul (**R50** — le score d'une case ne dépend que du **multiset** des cinq
dés, jamais de leur ordre).

### 5.1 Partie haute — `as`, `deux`, `trois`, `quatre`, `cinq`, `six`

- **R51** — Le score d'une case de la partie haute est la **somme des dés montrant la
  face correspondante**, c'est-à-dire `face × nombre d'occurrences de face`.
- **R52** — Aucun dé de cette face : le score est **0**.
- **R53** — Les autres dés sont **ignorés**. La partie haute ne compte jamais les cinq
  dés.

#### `as` (face 1)

| main | score | commentaire |
|---|---|---|
| `[1,1,4,5,6]` | **2** | deux as |
| `[1,1,1,1,1]` | **5** | cas limite : maximum de la case, et c'est aussi un Yams |
| `[2,3,4,5,6]` | **0** | aucun as — zéro forcé |

#### `deux` (face 2)

| main | score | commentaire |
|---|---|---|
| `[2,2,2,5,1]` | **6** | trois deux |
| `[2,2,2,2,2]` | **10** | cas limite : maximum de la case |
| `[1,1,3,4,5]` | **0** | aucun deux |

#### `trois` (face 3)

| main | score | commentaire |
|---|---|---|
| `[3,3,4,4,4]` | **6** | deux trois ; les 4 sont ignorés |
| `[3,3,3,3,3]` | **15** | cas limite : maximum de la case |
| `[1,2,4,5,6]` | **0** | aucun trois |

#### `quatre` (face 4)

| main | score | commentaire |
|---|---|---|
| `[4,4,4,1,2]` | **12** | trois quatre |
| `[4,4,4,4,4]` | **20** | cas limite : maximum de la case |
| `[1,2,3,5,6]` | **0** | aucun quatre |

#### `cinq` (face 5)

| main | score | commentaire |
|---|---|---|
| `[5,5,1,1,1]` | **10** | deux cinq ; le brelan d'as est ignoré ici |
| `[5,5,5,5,5]` | **25** | cas limite : maximum de la case |
| `[1,2,3,4,6]` | **0** | aucun cinq |

#### `six` (face 6)

| main | score | commentaire |
|---|---|---|
| `[6,6,6,2,2]` | **18** | trois six |
| `[6,6,6,6,6]` | **30** | cas limite : maximum de la case, et plus haut score possible en partie haute |
| `[1,2,3,4,5]` | **0** | aucun six |

### 5.2 Bonus de la partie haute

- **R54** — Soit `H` la somme des six cases de la partie haute. Si `H ≥ 63`, le joueur
  reçoit un **bonus de 35 points**.
- **R55** — Le seuil est `≥ 63`, pas `= 63`. `H = 70` ouvre droit au bonus.
- **R56** — 63 correspond à trois dés de chaque face (`3+6+9+12+15+18`). C'est un
  repère de jeu, pas une condition : n'importe quelle combinaison atteignant 63 suffit.
- **R57** — Le bonus est accordé **au plus une fois** par joueur et par partie.
- **R58** — Le bonus est acquis **dès l'instant** où `H` franchit 63, sans attendre la
  fin de la partie : `H` ne peut que croître. L'événement `bonus-earned` est émis à ce
  moment précis (R103).
- **R59** — Le bonus n'existe pas si l'option `bonusSuperieur` est décochée (R111).
- **R60** — Le bonus ne compte **pas** dans `H` : il s'ajoute au total général.

| cases hautes | `H` | bonus | commentaire |
|---|---|---|---|
| `3,6,9,12,15,18` | 63 | **35** | cas limite exact : le seuil est atteint |
| `2,6,9,12,15,18` | 62 | **0** | un point manque, rien |
| `5,10,15,12,15,18` | 75 | **35** | largement au-dessus, le bonus reste 35 |
| `0,0,0,0,25,30` | 55 | **0** | deux cases barrées, seuil manqué |

### 5.3 `brelan` — au moins trois dés identiques

- **R61** — Condition : au moins une face apparaît **au moins 3 fois**.
- **R62** — Score si la condition est remplie : la **somme des CINQ dés**, pas
  seulement celle du brelan. Option `brelanCarreFrancais` : la somme des trois dés du
  brelan seulement (R180).
- **R63** — Sinon : **0**.
- **R64** — Un **carré est aussi un brelan**, et un **Yams est aussi un brelan** :
  « au moins 3 » se lit littéralement.

| main | score | commentaire |
|---|---|---|
| `[4,4,4,2,1]` | **15** | brelan de 4 ; somme des cinq dés = 4+4+4+2+1 |
| `[6,6,6,6,1]` | **25** | cas limite : un carré est aussi un brelan |
| `[5,5,5,5,5]` | **25** | cas limite : un Yams est aussi un brelan |
| `[2,2,3,3,4]` | **0** | deux paires ne font pas un brelan |
| `[1,1,1,1,1]` | **5** | brelan valide au score le plus bas possible |

### 5.4 `carre` — au moins quatre dés identiques

- **R65** — Condition : au moins une face apparaît **au moins 4 fois**.
- **R66** — Score : la **somme des CINQ dés**. Le cinquième dé compte, même s'il ne
  fait pas partie du carré. Option `brelanCarreFrancais` : les quatre dés du carré
  seulement (R180).
- **R67** — Sinon : **0**.
- **R68** — Un **Yams est aussi un carré**.

| main | score | commentaire |
|---|---|---|
| `[3,3,3,3,6]` | **18** | carré de 3 + un 6 ; le 6 est bien compté |
| `[2,2,2,2,2]` | **10** | cas limite : un Yams est aussi un carré |
| `[5,5,5,1,2]` | **0** | brelan seul : insuffisant |
| `[1,1,1,1,1]` | **5** | cas limite : carré valide au score le plus bas possible |
| `[6,6,6,6,6]` | **30** | maximum de la case |

### 5.5 `full` — exactement trois identiques + deux identiques

- **R69** — Condition : la distribution des faces est **exactement** `3 + 2`, sur deux
  faces **distinctes**.
- **R70** — Score fixe : **25 points**. La valeur des dés n'entre pas dans le calcul.
- **R71bis** — Sinon : **0**.
- **R72bis** — **Cinq dés identiques ne font PAS un full** en règle de base : la
  distribution est `5`, pas `3 + 2`. Voir l'option `yamsJoker` (R113) pour l'inverse.
- **R73** — Un carré plus un dé isolé (`4 + 1`) n'est pas un full.

| main | score | commentaire |
|---|---|---|
| `[3,3,3,5,5]` | **25** | full classique |
| `[6,6,1,1,1]` | **25** | l'ordre et les valeurs n'importent pas : toujours 25 |
| `[4,4,4,4,4]` | **0** | cas limite : cinq identiques ≠ full en règle de base |
| `[2,2,2,2,5]` | **0** | carré + 1 : distribution `4+1` |
| `[1,1,2,2,3]` | **0** | deux paires + 1 |

### 5.6 `petiteSuite` — quatre dés consécutifs

- **R74** — Condition : les faces présentes contiennent `{1,2,3,4}`, `{2,3,4,5}` **ou**
  `{3,4,5,6}`. Le cinquième dé est libre, y compris s'il double une face déjà présente.
- **R75** — Score fixe : **30 points**.
- **R76** — Sinon : **0**.
- **R77** — Une **grande suite contient toujours une petite suite** : `[1,2,3,4,5]` et
  `[2,3,4,5,6]` valent 30 dans `petiteSuite`.
- **R78** — Le test porte sur l'**ensemble** des faces présentes, pas sur le tableau :
  les doublons ne cassent pas une suite.

| main | score | commentaire |
|---|---|---|
| `[1,2,3,4,6]` | **30** | suite 1-2-3-4, cinquième dé libre |
| `[3,4,5,6,6]` | **30** | suite 3-4-5-6, doublon toléré |
| `[2,3,4,5,6]` | **30** | cas limite : une grande suite compte comme petite suite |
| `[1,1,2,3,4]` | **30** | doublon en tête, la suite 1-2-3-4 est bien là |
| `[2,3,4,4,6]` | **0** | il manque le 5 (et le 1) : `{2,3,4,6}` n'est pas consécutif |
| `[6,6,6,6,6]` | **0** | en règle de base ; 30 si `yamsJoker` est actif (R113) |

### 5.7 `grandeSuite` — cinq dés consécutifs

- **R79** — Condition : les cinq faces sont exactement `{1,2,3,4,5}` **ou**
  `{2,3,4,5,6}`. Aucune autre combinaison.
- **R80** — Score fixe : **40 points**.
- **R81bis** — Sinon : **0**. En particulier, un doublon interdit la grande suite : il
  ne reste que quatre faces distinctes.
- **R82** — L'ordre des dés est sans importance (R50).

| main | score | commentaire |
|---|---|---|
| `[1,2,3,4,5]` | **40** | petite suite basse |
| `[6,5,4,3,2]` | **40** | cas limite : ordre inversé, toujours 40 |
| `[1,2,3,4,6]` | **0** | quatre consécutifs seulement : c'est une petite suite |
| `[2,3,4,5,5]` | **0** | doublon : quatre faces distinctes |
| `[6,6,6,6,6]` | **0** | en règle de base ; 40 si `yamsJoker` est actif (R113) |

### 5.8 `yams` — cinq dés identiques

- **R83** — Condition : les cinq dés montrent la même face.
- **R84** — Score fixe : **50 points**, quelle que soit la face — **100** avec
  l'option `yamsSec` si le Yams est tombé au premier lancer (R181).
- **R85** — Sinon : **0**.
- **R86** — Un Yams inscrit dans `yams` vaut 50 (ou 100, R181), jamais 5×face.

| main | score | commentaire |
|---|---|---|
| `[4,4,4,4,4]` | **50** | Yams |
| `[1,1,1,1,1]` | **50** | cas limite : la face la plus basse vaut autant que la plus haute |
| `[6,6,6,6,1]` | **0** | carré, pas Yams |

### 5.9 `chance` — aucune condition

- **R87** — Aucune condition. Score : la **somme des cinq dés**.
- **R88** — `chance` ne vaut jamais 0 : la somme est comprise entre 5 et 30.

| main | score | commentaire |
|---|---|---|
| `[1,2,3,4,5]` | **15** | somme simple |
| `[6,6,6,6,6]` | **30** | cas limite : maximum |
| `[1,1,1,1,1]` | **5** | cas limite : minimum ; la seule case qui ne peut pas valoir 0 |

---

## 6. Fin de partie et classement

- **R100** — La partie se termine quand **tous** les joueurs ont rempli **toutes**
  leurs cases. Tous jouent exactement le même nombre de tours (R32).
- **R101** — La partie ne s'arrête jamais avant : il n'y a ni abandon anticipé ni
  victoire par forfait au niveau du moteur (voir DECISIONS D12).
- **R102** — Total d'un joueur = `partie haute + bonus supérieur + partie basse +
  bonus Yams supplémentaires`.
- **R103** — Le plus haut total gagne.
- **R104** — En cas d'égalité parfaite entre les meilleurs totaux, la **victoire est
  partagée** : `winners` contient tous les sièges à égalité, triés par numéro de siège
  croissant. Aucun départage par la partie haute, par le nombre de Yams ou par l'ordre
  de jeu — sauf si la table a coché `departageEgalites` (R183).
- **R105** — `winners` contient toujours au moins un siège, et `totals` a exactement
  une entrée par siège, indexée par `seat`.

---

## 7. Options de partie

Les options sont réglées **au salon, par l'hôte, avant le début de la partie**. Elles
sont figées pour toute la durée de la partie (DECISIONS D8).

| id | libellé UI | défaut | effet |
|---|---|---|---|
| `bonusSuperieur` | Bonus de 35 à 63 points | `true` | Le bonus classique de la partie haute. |
| `yamsJoker` | Yams supplémentaire : 100 points | `false` | Bonus de 100 points et joker en partie basse. |
| `grilleRapide` | Grille courte | `false` | Retire `chance` et `full`. Onze cases. |
| `ordreLibre` | Inscription libre | `true` | Décoché : les cases doivent être remplies dans l'ordre. |
| `brelanCarreFrancais` | Comptage français | `false` | Brelan et carré ne paient que leurs propres dés. |
| `yamsSec` | Yams du premier coup | `false` | Un Yams obtenu au premier lancer vaut 100. |
| `mulligan` | Quatrième lancer | `false` | Un lancer de plus, une seule fois par partie. |
| `departageEgalites` | Départager les égalités | `false` | Un seul vainqueur : partie haute, puis Yams, puis siège. |
| `tempsParTour` | Temps par tour | `45` | Secondes par tour : 0 (sans limite), 30, 45, 60, 90, 120. |

### 7.1 `bonusSuperieur`

- **R111** — Décochée, l'option supprime le bonus : `H ≥ 63` ne rapporte rien et
  l'événement `bonus-earned` n'est jamais émis. Le seuil de 63 et la valeur de 35 ne
  sont pas paramétrables (DECISIONS D3).

### 7.2 `grilleRapide`

- **R112** — Cochée, les cases `chance` et `full` **n'existent pas** : elles ne sont
  ni affichées, ni inscriptibles, ni comptées. La grille compte 11 cases et la partie
  dure 11 tours.
- **R112a** — Inscrire dans `chance` ou `full` en grille rapide est une action
  **illégale** (R144), pas un zéro.
- **R112b** — La partie haute est inchangée : le bonus reste à `H ≥ 63` pour 35 points.
- **R112c** — L'ordre canonique de la grille rapide est : `as, deux, trois, quatre,
  cinq, six, brelan, carre, petiteSuite, grandeSuite, yams`.

### 7.3 `yamsJoker`

- **R113** — Un **Yams supplémentaire** est un Yams obtenu alors que la case `yams`
  est **déjà remplie avec un Yams** — 50, ou 100 s'il est tombé du premier coup
  (option `yamsSec`, R181). Il ouvre deux droits, cumulables :
  1. **Bonus de 100 points**, ajouté au total du joueur, émis via `yams-bonus`.
  2. **Joker** : la main peut être inscrite dans n'importe quelle case **de la partie
     basse** encore vide, **à sa valeur pleine**.
- **R113a** — Valeur pleine, pour une main de cinq dés identiques de face `f` :
  | case | valeur jokerisée |
  |---|---|
  | `brelan` | `5 × f` (identique à la règle de base) |
  | `carre` | `5 × f` (identique à la règle de base) |
  | `full` | **25** (au lieu de 0) |
  | `petiteSuite` | **30** (au lieu de 0) |
  | `grandeSuite` | **40** (au lieu de 0) |
  | `chance` | `5 × f` (identique à la règle de base) |
- **R113b** — Le joker ne modifie donc réellement que `full`, `petiteSuite` et
  `grandeSuite`. Les autres cases basses valaient déjà leur pleine valeur.
- **R113c** — Le joker ne s'applique **pas** à la partie haute : `[4,4,4,4,4]` inscrit
  dans `quatre` vaut 20 par la règle normale, et 0 dans `cinq`. Aucune faveur.
- **R113d** — Le joker exige que `yams` soit remplie **avec un Yams** (50 ou 100,
  jamais 0). Si la case `yams` a
  été **barrée** (valeur 0), il n'y a ni bonus de 100 ni joker : un Yams ultérieur est
  scoré par la règle de base.
- **R113e** — Si la case `yams` est **encore vide**, un Yams n'est pas « supplémentaire » :
  aucun bonus, aucun joker. Le joueur peut évidemment l'inscrire dans `yams` pour 50,
  ou ailleurs, à ses risques.
- **R113f** — Le bonus de 100 est accordé **à chaque** Yams supplémentaire : trois Yams
  après le premier valent 300 points de bonus. Il n'y a pas de plafond.
- **R113g** — Le bonus de 100 est accordé au moment de l'**inscription** de la main,
  quelle que soit la case choisie, y compris une case de la partie haute et y compris
  une case barrée à 0 : c'est le Yams qui est récompensé, pas la case.
- **R113h** — Option décochée : aucun bonus de 100, aucun joker. `[4,4,4,4,4]` dans
  `full` vaut 0 (R72bis).

Exemples, `yamsJoker` actif, case `yams` déjà remplie à 50 (ou 100 avec `yamsSec`) :

| main | case choisie | points de la case | bonus `yams-bonus` | commentaire |
|---|---|---|---|---|
| `[5,5,5,5,5]` | `full` | **25** | **100** | joker : la case paie plein |
| `[5,5,5,5,5]` | `grandeSuite` | **40** | **100** | joker |
| `[3,3,3,3,3]` | `petiteSuite` | **30** | **100** | joker |
| `[3,3,3,3,3]` | `chance` | **15** | **100** | déjà plein tarif sans joker |
| `[3,3,3,3,3]` | `trois` | **15** | **100** | partie haute : règle normale (R113c) |
| `[3,3,3,3,3]` | `deux` | **0** | **100** | case barrée volontairement, bonus quand même (R113g) |

### 7.4 `ordreLibre`

- **R114** — Décochée, le joueur doit remplir ses cases **dans l'ordre canonique**
  (R30, ou R112c en grille rapide). À chaque tour, la seule case inscriptible est la
  **première case vide** de sa grille.
- **R115** — Inscrire ailleurs est **illégal** (R145), pas un zéro. Le joueur n'a alors
  qu'un choix : lancer ou inscrire dans la case imposée, éventuellement à 0.
- **R116** — La contrainte est **par joueur** : chacun avance dans sa propre grille.
- **R117** — Le joker (R113) ne permet **pas** de sauter une case : l'ordre prime. Le
  joker n'agit que sur la valeur, pas sur le droit d'inscrire (DECISIONS D4).
- **R118** — Cochée (défaut), toute case vide est inscriptible.

### 7.5 `brelanCarreFrancais`

- **R180** — Cochée, `brelan` vaut `3 × f` et `carre` vaut `4 × f`, où `f` est la face
  répétée (ex. `[2,2,2,5,5]` en brelan → 6, `[3,3,3,3,6]` en carré → 12). La condition
  ne change pas (R61, R65) ; seul le barème change.
- **R180a** — Un Yams de `f` vaut donc `3 × f` en brelan et `4 × f` en carré.

### 7.6 `yamsSec`

- **R181** — Cochée, un Yams inscrit dans `yams` vaut **100** s'il est tombé au **premier
  lancer** du tour (`rollIndex = 1`), 50 sinon. `preview` en tient compte.
- **R181a** — Une case `yams` remplie à 100 ouvre les mêmes droits qu'à 50 : avec
  `yamsJoker`, les Yams suivants donnent le bonus de 100 et le joker (R113, R113d).

### 7.7 `mulligan`

- **R182** — Cochée, chaque joueur reçoit **un** quatrième lancer pour toute la partie
  (`PlayerView.mulligans`). Il se joue comme une relance ordinaire (`keep`, R22–R25),
  après le troisième lancer d'un tour, et n'est consommé que s'il est joué.
- **R182a** — Sans jeton (option décochée, ou déjà joué), un quatrième lancer est
  illégal (R141). Jamais de cinquième lancer.

### 7.8 `departageEgalites`

- **R183** — Cochée, les égalités de total sont départagées : plus haute **partie
  haute**, puis plus grand **nombre de Yams réalisés**, puis **plus petit siège**.
  `winners` ne contient alors qu'un siège.

### 7.9 `tempsParTour`

- **R184** — Durée en secondes laissée à chacun pour **tout son tour** (lancers et
  inscription), prise dans `0, 30, 45, 60, 90, 120` ; toute autre valeur retombe sur 45.
  `0` = pas de limite. L'option ne change pas les règles, seulement le rythme.
- **R184a** — L'échéance est fixée **une fois** quand le tour commence (après
  l'affichage des évènements qui l'ouvrent) et ne bouge plus : ni un lancer, ni une
  reconnexion ne la remettent à plein. À l'expiration, le tour est joué d'office (R151).
- **R184b** — Si le joueur qui a la main se déconnecte, la table **attend** (délai de
  reconnexion, 60 s) et son temps restant est mis de côté, puis lui est rendu à son
  retour. Un joueur déconnecté **hors de son tour** ne fige rien.
- **R184c** — Après **deux** tours joués d'office d'affilée (ou, sans limite, 2 min sans
  rien faire sur son tour), un robot joue à la place du joueur ; il reprend la main en
  jouant, en revenant ou par `room:resume`. Un absent dont le délai de reconnexion est
  écoulé est aussi remplacé par un robot.

---

## 8. Contrat du moteur

### 8.1 Types imposés

```ts
type Slot = 'as'|'deux'|'trois'|'quatre'|'cinq'|'six'
          | 'brelan'|'carre'|'full'|'petiteSuite'|'grandeSuite'|'yams'|'chance'

type Action =
  | { type: 'roll'; keep: boolean[] }   // longueur 5 ; true = ce dé est gardé
  | { type: 'score'; slot: Slot }

type GameEvent =
  | { type: 'turn-started'; seat: number; turn: number }
  | { type: 'dice-rolled'; seat: number; dice: number[]; kept: boolean[]; rollIndex: number }
  | { type: 'slot-scored'; seat: number; slot: Slot; points: number; dice: number[] }
  | { type: 'bonus-earned'; seat: number; points: number }
  | { type: 'yams-bonus'; seat: number; points: number }
  | { type: 'turn-passed'; seat: number; reason: 'timeout' }
  | { type: 'game-over'; winners: number[]; totals: number[] }
```

- **R120** — Ces types sont **normatifs**. Aucun champ ne peut être retiré ou renommé.
- **R121** — Dans `dice-rolled`, `dice` est la main **après** le lancer, `kept` est le
  masque `keep` fourni par le joueur, `rollIndex` vaut `1`, `2` ou `3` (`4` pour le
  quatrième lancer, R182).
- **R122** — Dans `slot-scored`, `dice` est la main au moment de l'inscription et
  `points` la valeur effectivement écrite dans la case, joker compris (R113a), hors
  bonus.

### 8.2 Fonctions publiques

- **R130** — `applyAction(state, action, rng, actor?) -> { state, events }`.
  **Immuable** : `state` n'est jamais modifié en place ; la fonction retourne un
  nouvel état. Les tests peuvent geler l'état d'entrée.
- **R131** — Si `actor` est fourni, il doit être égal au siège dont c'est le tour,
  sinon `IllegalActionError` (R140). S'il est omis, le moteur fait confiance à
  l'appelant (usage : tests, rejeu de log).
- **R132** — **Les dés sont tirés par le moteur**, via le `Rng` injecté. Le client
  n'envoie jamais de valeurs de dés. Une action `roll` ne transporte que `keep`.
- **R133** — `Rng` est une source déterministe injectable. Deux exécutions avec le même
  `Rng` et la même suite d'actions produisent exactement le même état et les mêmes
  événements. Aucun appel à `Math.random` dans le moteur.
- **R134** — `scoreFor(dice, slot, options)` est **exporté publiquement**. C'est la
  fonction qu'utilise le client pour afficher **en grisé** ce que chaque case
  rapporterait avec les dés courants. C'est l'aide de jeu la plus utile du Yams : elle
  doit être disponible sans instancier de partie.
- **R135** — `scoreFor` accepte un quatrième paramètre optionnel
  `ctx?: { jokerActive?: boolean; rollIndex?: number }` (`rollIndex` pour R181). Sans lui, elle applique la règle de base ; avec
  `jokerActive: true` et une main de cinq dés identiques, elle applique R113a. La
  signature à trois arguments reste valide (DECISIONS D2).
- **R136** — `viewFor(state, seat) -> GameView`. Il n'y a **rien de secret** (R5) : la
  vue sert au confort, pas à la sécurité. Elle expose notamment `preview:
  Partial<Record<Slot, number>>`, le score que rapporterait chaque case encore vide
  avec les dés courants et le contexte joker déjà résolu.
- **R137** — `preview` est vide tant qu'aucun lancer n'a eu lieu dans le tour courant.

### 8.3 Ordre des événements

- **R138** — Une action `roll` légale émet exactement un `dice-rolled`.
- **R139** — Une action `score` légale émet, **dans cet ordre** :
  1. `slot-scored`
  2. `yams-bonus` si R113 s'applique
  3. `bonus-earned` si `H` vient d'atteindre 63 (R58)
  4. puis soit `turn-started` (siège suivant), soit `game-over` si la partie est finie
     (R100). Jamais les deux.
- **R139a** — La création de la partie émet un `turn-started` pour `{ seat: first, turn: 1 }`
  (`first = 0` par défaut, R2a).
- **R139b** — Aucune action n'émet d'événement si elle est illégale : `IllegalActionError`
  est levée et l'état est inchangé.

### 8.4 Actions illégales — `IllegalActionError`

Chaque cas ci-dessous lève `IllegalActionError`. L'état reste rigoureusement inchangé.

- **R140** — **Jouer hors de son tour** : `actor` ≠ siège courant.
- **R141** — **Relancer une quatrième fois** : `rollIndex` serait `4`, sauf jeton de
  quatrième lancer disponible (R182).
- **R142** — **Garder des dés au premier lancer** : `keep` contient au moins un `true`
  alors qu'aucun lancer n'a eu lieu dans le tour (R21).
- **R143** — **Inscrire dans une case déjà remplie**.
- **R144** — **Inscrire dans une case inexistante** : identifiant inconnu, ou `chance` /
  `full` en grille rapide (R112a).
- **R145** — **Inscrire hors de l'ordre imposé** quand `ordreLibre` est décochée (R115).
- **R146** — **Inscrire avant d'avoir lancé** : aucun lancer dans le tour courant.
- **R147** — **`keep` de mauvaise longueur** : `keep.length !== 5`. Vaut aussi pour un
  `keep` absent ou non tableau.
- **R148** — **Agir dans une partie terminée**.
- **R149** — `IllegalActionError` porte un `code` machine (ex. `'not-your-turn'`,
  `'no-rolls-left'`, `'slot-taken'`) et un message lisible en français. Le code est
  stable et testable ; le message ne l'est pas.

### 8.5 Timeout

- **R150** — Le moteur ne mesure pas le temps. Une horloge extérieure (le serveur)
  déclenche l'expiration du tour.
- **R151** — À l'expiration, le tour n'est pas « sauté » : R13 reste vrai. Le moteur
  joue le tour à la place du joueur, de façon **déterministe** :
  1. si aucun lancer n'a eu lieu, il effectue le premier lancer (`keep = [false × 5]`) ;
  2. il inscrit la main dans la case vide **la plus rentante** ;
  3. à égalité de points, il choisit la **première case dans l'ordre canonique** (R30).
- **R152** — Les événements émis sont, dans l'ordre : `dice-rolled` si un lancer a été
  nécessaire, puis `turn-passed { reason: 'timeout' }`, puis la séquence normale de
  R139 (`slot-scored`, bonus éventuels, `turn-started` ou `game-over`).
- **R153** — `turn-passed` signale donc « ce tour a été joué automatiquement », pas
  « ce tour n'a rien produit ».

### 8.6 Tempo

- **R154** — Les durées d'affichage (jet, garde d'un autre joueur, passage de main,
  inscription, bonus, fête des belles mains) vivent dans un seul module,
  `engine/src/pacing.ts`, partagé par le serveur et le client. Le serveur ne fait agir
  un robot qu'après `displayHold(évènements)` puis un temps de réflexion
  (`thinkingDelay`) ; le client retient l'écran pendant ces mêmes durées.

---

## 9. Cas de test obligatoires

Les tests du moteur doivent couvrir nommément, au minimum :

- **R160** — Chaque case, avec ses trois exemples chiffrés de la §5 au moins.
- **R161** — Un carré compté en `brelan` (R64) et un Yams compté en `brelan` et en
  `carre` (R64, R68).
- **R162** — Cinq dés identiques dans `full` : 0 en règle de base, 25 avec joker actif
  (R72bis, R113a).
- **R163** — Une grande suite comptée en `petiteSuite` pour 30 (R77).
- **R164** — Un zéro volontaire dans une case pleine de potentiel (R40).
- **R165** — Bonus supérieur : `H = 62` → rien, `H = 63` → 35, `H = 75` → 35, option
  décochée → rien (R54–R59).
- **R166** — Refus des six familles d'actions illégales (R140–R148).
- **R167** — Immutabilité : l'état d'entrée gelé n'est jamais muté (R130).
- **R168** — Déterminisme : même `Rng`, même suite d'actions, mêmes événements (R133).
- **R169** — Partie complète 2 joueurs et 6 joueurs jusqu'à `game-over`, avec égalité
  parfaite produisant deux vainqueurs (R104).
- **R170** — Grille rapide : 11 tours, `chance` et `full` illégales (R112).
- **R171** — Ordre imposé : seule la première case vide est acceptée (R114, R117).
