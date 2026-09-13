/**
 * La table de jeu : la grille de score et la scène de dés.
 *
 * Tout cet écran est réglé sur un seul chiffre. À six joueurs, une partie fait
 * soixante-dix-huit tours ; à vingt-cinq secondes le tour, elle dure trente-deux
 * minutes dont vingt-sept à regarder les autres. À neuf secondes le tour, elle
 * dure douze minutes et l'attente entre deux de mes tours tombe à quarante-cinq
 * secondes. Chaque décision d'écran se juge là-dessus, et trois d'entre elles
 * font l'essentiel du gain :
 *
 * — **le premier lancer part tout seul** (depuis `App.tsx`, R20 interdisant de
 *   garder quoi que ce soit à ce moment-là) : soixante-dix-huit clics vides
 *   supprimés par partie ;
 * — **le dé est le bouton**, sans zone de garde ni glisser-déposer, avec six
 *   compteurs de face pour dire « je garde tous mes quatre » d'un seul geste ;
 * — **la grille fantôme** occupe celui qui attend : pendant le tour d'un autre,
 *   mes cases vides affichent en encre pâle ce que SA main donnerait chez moi.
 *   C'est exactement la pensée qu'on a autour d'une vraie table, `preview` la
 *   fournit déjà pour tout destinataire, et cela n'invente aucune règle.
 *
 * Ce que l'écran ne fait jamais : désigner un coup. Pas de case surlignée comme
 * « la meilleure », pas d'espérance, aucune suggestion de garde, aucun appel à
 * `bot.ts`. Afficher un fait arithmétique vérifiable n'est pas jouer à la place
 * du joueur ; désigner un coup l'est. La seule exception est la case du tour
 * d'office, sous trois secondes — et c'est parce que le moteur va l'appliquer
 * lui-même (R151) et que la cacher serait déloyal.
 */

import { BoutonSon } from '@tombp/arcade';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState, type JSX } from 'react';

import {
  DEFAULT_OPTIONS,
  type GameView,
  type RoomView,
  type Sheet,
  type Slot,
} from '@yamstom/engine';

import { OPTION_LIST, seatOf, SPRING, TURN_MS, YAMS_MS } from '../anim/tokens.js';
import { BonusGauge } from '../components/BonusGauge.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { DiceScene } from '../components/DiceScene.js';
import { GameOver } from '../components/GameOver.js';
import { ScoreGrid } from '../components/ScoreGrid.js';
import { SeatBar } from '../components/SeatBar.js';
import { leaveTable, score } from '../lib/actions.js';
import { elapsedRatio, URGENT_MS, useRemaining } from '../lib/clock.js';
import {
  deadlineForSeat,
  forcedSlotFor,
  nameAtSeat,
  selectMe,
  shownSheetOf,
  upperPace,
  useStore,
} from '../lib/store.js';
import {
  armedPhrase,
  defaultLayout,
  diceDock,
  slotPhrase,
  totalsOfSheet,
  type GridLayout,
} from '../lib/table.js';

export function Table({ room }: { room: RoomView }): JSX.Element {
  const game = useStore((state) => state.game);
  const shownSheets = useStore((state) => state.shownSheets);
  const beat = useStore((state) => state.beat);
  const syncing = useStore((state) => state.syncing);
  const clockOffset = useStore((state) => state.clockOffset);
  const playerId = useStore((state) => state.playerId);

  /* --- Le barrage armé ------------------------------------------------- */

  const [armed, setArmed] = useState<Slot | null>(null);

  /**
   * Pointeur sans survol : au doigt, on ne clique pas et l'on n'a pas de Échap.
   *
   * Lu une fois au montage, comme dans `useSlotTip` : un appareil ne change pas
   * de pointeur au milieu d'une partie, et le mesurer à chaque rendu ferait
   * clignoter la phrase.
   */
  const [coarse] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none)').matches,
  );

  /* --- La disposition --------------------------------------------------- */

  const [override, setOverride] = useState<GridLayout | null>(null);
  // La hauteur compte autant que la largeur : c'est elle qui décide si la scène
  // de dés peut s'amarrer sous la grille ou doit passer à côté.
  const [viewport, setViewport] = useState(() =>
    typeof window === 'undefined'
      ? { width: 1280, height: 900 }
      : { width: window.innerWidth, height: window.innerHeight },
  );
  const { width, height } = viewport;

  useEffect(() => {
    const onResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    // Certains navigateurs mobiles changent la hauteur avant d'émettre `resize`
    // à la rotation : la mesure est idempotente, on écoute les deux.
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  /* --- La sortie, qui se demande deux fois ------------------------------- */

  const [leaving, setLeaving] = useState(false);

  // La question ne reste pas posée : revenir au jeu doit la faire disparaître,
  // sinon un « Oui, partir » traîne à côté d'une main en cours.
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), 6000);
    return () => clearTimeout(timer);
  }, [leaving]);

  /* --- Le Yams, seul évènement qui prend l'écran ------------------------- */

  const [flash, setFlash] = useState<{ id: number; who: string; sub: string } | null>(null);

  useEffect(() => {
    if (beat === null || game === null) return;
    const event = beat.event;
    const isYams =
      event.type === 'yams-bonus' ||
      (event.type === 'slot-scored' && event.slot === 'yams' && event.points > 0);
    if (!isYams || (event.type !== 'yams-bonus' && event.type !== 'slot-scored')) return;
    const seat = event.seat;
    setFlash({
      id: beat.id,
      who: seat === game.seat ? 'Vous' : nameAtSeat(room, seat),
      sub:
        event.type === 'yams-bonus'
          ? `Yams supplémentaire · +${String(event.points)} points`
          : `+${String(event.points)} points`,
    });
  }, [beat, game, room]);

  useEffect(() => {
    if (flash === null) return;
    const timer = setTimeout(() => setFlash(null), YAMS_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  /* --- « À vous de jouer », qui prend l'écran une seconde ----------------- */

  /**
   * L'annonce du tour.
   *
   * Le bandeau des dés dit déjà « À vous », et la barre des sièges surligne le
   * joueur actif — mais les deux vivent en bas de l'écran, là où l'on ne
   * regarde pas quand c'est le tour d'un autre. À six joueurs, l'attente dure
   * assez longtemps pour qu'on aille voir ailleurs, et l'on revient sans savoir
   * que la main a tourné. Une annonce qui prend l'écran coupe court à ça.
   *
   * Elle est repérée par le **numéro de tour** : la main ne revient qu'une fois
   * par tour, donc l'annonce ne peut pas se répéter dans le même. Un joueur qui
   * revient d'une coupure au milieu de son tour la voit, et c'est voulu —
   * c'est exactement le moment où il a besoin qu'on la lui rappelle.
   */
  const [turnCall, setTurnCall] = useState<number | null>(null);

  useEffect(() => {
    if (game === null || game.over || !game.myTurn) return;
    setTurnCall(game.turn);
  }, [game?.myTurn, game?.turn, game?.over]);

  useEffect(() => {
    if (turnCall === null) return;
    const timer = setTimeout(() => setTurnCall(null), TURN_MS);
    return () => clearTimeout(timer);
  }, [turnCall]);

  /* --- Annuler l'armement ------------------------------------------------ */

  /**
   * Un barrage armé ne survit jamais au tour où il a été armé.
   *
   * Sans cette remise à zéro, une case armée puis abandonnée (minuterie
   * expirée, tour joué d'office) reste armée : au tour suivant, un seul clic
   * suffisait à barrer définitivement une case qui rapportait des points. Le
   * garde-fou du double clic sautait exactement là où il sert.
   */
  useEffect(() => {
    setArmed(null);
  }, [game?.turn, game?.current, game?.over]);

  useEffect(() => {
    if (armed === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArmed(null);
    };
    // Un clic hors de la case armée annule aussi : sur écran tactile il n'y a
    // pas de touche Échap, et l'armement était alors impossible à défaire
    // autrement qu'en jouant un coup.
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-armed="true"]')) return;
      setArmed(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [armed]);

  /* --- Inscrire ---------------------------------------------------------- */

  const preview = game?.preview;
  const canWrite = game !== null && game.myTurn && !game.over && !syncing;

  const onActivate = useCallback(
    (slot: Slot) => {
      if (!canWrite || preview === undefined) return;
      // Une case pleine de potentiel qu'on sacrifie à zéro (R164) est le seul
      // geste irréversible de la partie que le moteur laisse passer sans un mot
      // (R41). L'asymétrie doit donc vivre ici, et nulle part ailleurs.
      if ((preview[slot] ?? 0) === 0) {
        setArmed((current) => {
          if (current !== slot) return slot;
          void score(slot);
          return null;
        });
        return;
      }
      setArmed(null);
      void score(slot);
    },
    [canWrite, preview],
  );

  /* --- L'horloge du serveur ---------------------------------------------- */

  const deadline = deadlineForSeat(room, game?.current ?? -1);
  const remaining = useRemaining(deadline, clockOffset);
  const ratio = elapsedRatio(deadline, room.deadlineDurationMs, clockOffset, Date.now());

  if (game === null) {
    return (
      <div className="desk grid min-h-full place-items-center p-6">
        <p className="text-sm" style={{ color: 'var(--ink-mid)' }}>
          La partie se met en place…
        </p>
      </div>
    );
  }

  const me = selectMe({ room, playerId });
  const mySheet = shownSheetOf(shownSheets, game.seat);
  const myPace = upperPace(mySheet);
  const myTotals = totalsOfSheet(mySheet, game.slots, game.options, game.players[game.seat]?.extraYams ?? 0);
  const identity = seatOf(game.seat);

  /**
   * L'écran amarré : une hauteur d'écran, et la grille qui glisse dedans.
   *
   * La page défilait sur 1421 px pour 844 de hauteur : les dés vivaient en haut,
   * la grille commençait au-delà du bord, et l'on faisait un aller-retour au
   * pouce entre le bouton de lancer et la case à remplir, deux fois par tour,
   * soixante-dix-huit tours durant. Amarrée, la scène ne bouge plus ; la grille
   * prend le reste et défile seule.
   *
   * **Le bureau est amarré comme le reste**, et c'est ce qui répare le
   * défilement qui n'avait pas lieu d'être. La grille y était bornée par une
   * hauteur écrite d'avance — `min(78vh, 46rem)` — donc calculée pour le pire
   * cas et appliquée partout : sur un écran de 1080 px, où le carnet entier
   * tenait avec cent trente pixels de rab, la grille se coupait quand même au
   * quarante-sixième `rem` et demandait un geste pour lire la ligne des as.
   * Amarrée, sa hauteur n'est plus devinée : c'est ce que la colonne lui laisse,
   * ni plus ni moins, et elle ne défile donc que lorsqu'il le faut vraiment.
   */
  // `diceDock` porte le raisonnement et ses seuils ; ici on n'en tire que trois
  // interrupteurs : l'écran tient-il sa hauteur, les deux surfaces sont-elles
  // côte à côte, et la colonne des dés a-t-elle la largeur d'en porter plus.
  const dock = diceDock(width, height);
  const docked = dock !== 'page';
  const sideBySide = dock === 'bureau' || dock === 'colonnes';
  const roomy = dock === 'bureau';

  const layout = override ?? defaultLayout(game.players.length, width);
  const seats = layout === 'complet' ? game.players.map((player) => player.seat) : [game.seat];
  const crowded = game.players.length >= 5;

  const forced =
    game.myTurn && !game.over && deadline !== null && remaining > 0 && remaining <= URGENT_MS
      ? forcedSlotFor(game)
      : null;

  const armedNotice = armed === null ? null : armedPhrase(slotPhrase(armed), coarse);

  const inked =
    beat !== null && beat.event.type === 'slot-scored'
      ? { seat: beat.event.seat, slot: beat.event.slot, id: beat.id }
      : null;

  const celebrating =
    beat !== null && beat.event.type === 'bonus-earned' && beat.event.seat === game.seat;

  // On affiche la règle telle qu'elle s'applique, pas l'écart au défaut : deux
  // options sont actives par défaut, et les lister parce qu'elles ont été
  // DÉCOCHÉES faisait lire exactement le contraire de ce qui est joué.
  const houseRules = OPTION_LIST.filter(
    (option) => game.options[option.id] !== DEFAULT_OPTIONS[option.id],
  ).map((option) => (game.options[option.id] ? option.label : `sans ${option.label.toLowerCase()}`));

  return (
    <div className={`desk ${docked ? 'desk--docked' : 'min-h-full overflow-auto p-3'}`}>
      <main
        className={`relative z-10 mx-auto flex w-[min(76rem,100%)] flex-col gap-3 ${
          docked ? 'h-full min-h-0' : ''
        }`}
      >
        <header className="sheet flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
          {/*
            Sur téléphone, le bandeau se réduit au code et aux deux commandes.

            Le format de la partie et les variantes sont des faits qu'on lit une
            fois, au salon, et qui ne changent plus : ils prenaient ici cent dix
            pixels de large, ce qui faisait passer l'en-tête à trois lignes — la
            pastille du thème seule sur la première, « Quitter » seul sur la
            troisième — soit cent trente pixels de haut sur huit cents pour deux
            phrases qu'on ne relit pas. Ils restent lisibles aux lecteurs
            d'écran, et reviennent à l'écran dès qu'il y a la place.
          */}
          <div className="flex items-baseline gap-3">
            <span className="stamp tnum text-xl leading-none font-bold">{room.code}</span>
            <span
              className="text-[11px] font-semibold max-sm:sr-only"
              style={{ color: 'var(--ink-lo)' }}
            >
              {game.slots.length} cases · {game.players.length} joueurs
            </span>
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
            {houseRules.length > 0 && (
              <p className="text-[11px] max-sm:sr-only" style={{ color: 'var(--ink-lo)' }}>
                <span className="font-bold">Variantes :</span>{' '}
                {houseRules.join(' · ')}
              </p>
            )}
            {/* Partir en cours de partie laisse un robot finir la grille : la
                table des autres ne s'arrête pas, et personne n'est pris en otage.
                Mais c'est irréversible, et une partie à six dure une demi-heure :
                ce bouton, haut à droite, est exactement là où l'on clique par
                réflexe pour fermer quelque chose. Il demande donc deux fois. */}
            <BoutonSon />
            <ThemeToggle />
            {leaving ? (
              <span className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold" style={{ color: 'var(--crayon)' }}>
                  Quitter la partie ?
                </span>
                <button
                  type="button"
                  onClick={() => void leaveTable()}
                  className="btn-ink px-2.5 py-1 text-[11px] font-bold"
                >
                  Oui, partir
                </button>
                <button
                  type="button"
                  onClick={() => setLeaving(false)}
                  className="btn-quiet px-2.5 py-1 text-[11px] font-bold"
                >
                  Rester
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setLeaving(true)}
                className="btn-quiet px-2.5 py-1 text-[11px] font-bold"
              >
                Quitter
              </button>
            )}
          </div>
        </header>

        <div className="shrink-0">
          <SeatBar
            room={room}
            game={game}
            shownSheets={shownSheets}
            remaining={deadline === null ? null : remaining}
            ratio={ratio}
            forcedSlot={forced}
          />
        </div>

        {/*
          La scène de dés vient en premier dans le document, et passe à droite
          sur grand écran — en bas sur téléphone — par `order`. C'est l'ordre du
          clavier qui commande : treize cases de grille avant d'atteindre le
          bouton de relance, c'est treize tabulations par tour pour qui ne
          navigue pas à la souris. Amarrée en bas, elle tombe en plus dans la
          zone que le pouce atteint sans que la main se déplace.
        */}
        <div
          className={
            docked
              ? `flex min-h-0 flex-1 gap-3 ${sideBySide ? 'flex-row' : 'flex-col'}`
              : 'flex flex-col gap-3'
          }
        >
          {/* --- La scène, la jauge --------------------------------------- */}
          {/* Amarrée et côte à côte, la colonne des dés défile pour son propre
              compte : sur une fenêtre de bureau très basse, le bouton de lancer
              doit rester atteignable sans que la grille cède sa place. */}
          <div
            data-testid="colonne-des"
            className={
              docked
                ? sideBySide
                  ? /* `justify-end` : la colonne fait déjà toute la hauteur — elle
                       s'étire avec sa rangée — mais son contenu s'arrêtait en haut
                       et laissait sous la jauge une bande de tapis de deux cent
                       soixante pixels (capture 42 de l'audit), pendant que la
                       grille, elle, était coupée. Les dés descendent au bas de la
                       colonne, là où la main les prend, et le vide remonte sous la
                       lampe où il se lit comme de l'air. */
                    `order-2 flex ${roomy ? 'w-[28rem]' : 'w-[21rem]'} shrink-0 flex-col justify-end gap-3 overflow-y-auto overscroll-contain`
                  : 'order-2 shrink-0'
                : 'flex flex-col gap-3'
            }
          >
            {game.over ? (
              <GameOver
                game={game}
                room={room}
                shownSheets={shownSheets}
                isHost={me?.isHost === true}
              />
            ) : (
              <DiceScene
                game={game}
                activeName={nameAtSeat(room, game.current)}
                mulliganLeft={(game.players[game.seat]?.mulligans ?? 0) > 0}
                armedNotice={armedNotice}
              />
            )}

            {/* La jauge et la règle de maison suivent la scène là où la colonne
                des dés a de la place. Sur un écran étroit ou bas, elles lui
                prendraient une hauteur qui se compte en pixels : elles
                rejoignent alors la grille, à laquelle elles appartiennent —
                c'est la même colonne qu'elles commentent. */}
            {(!docked || roomy) && game.options.bonusSuperieur && (
              <BonusGauge
                pace={myPace}
                earned={myTotals.bonus > 0}
                color={identity.color}
                shade={identity.shade}
                celebrating={celebrating}
              />
            )}

            {(!docked || roomy) && !game.options.ordreLibre && !game.over && (
              <p className="text-[11px]" style={{ color: 'var(--ink-sur-tapis)' }}>
                Inscription dans l’ordre : à chaque tour, une seule case est ouverte, et
                il faut la remplir même à zéro.
              </p>
            )}
          </div>

          {/* --- La grille ------------------------------------------------- */}
          <section
            className={`sheet ruled overflow-hidden p-2 ${
              docked ? 'order-1 flex min-h-0 flex-1 flex-col' : ''
            }`}
          >
            {/* Amarrée, c'est cette enveloppe qui défile — et elle seule dans
                tout l'écran. `overscroll-contain` empêche le geste de fuir vers
                la page derrière une fois la grille au bout. */}
            <div className={docked ? 'min-h-0 flex-1 overflow-auto overscroll-contain' : ''}>
              <ScoreGrid
                game={game}
                room={room}
                seats={seats}
                shownSheets={shownSheets}
                armed={armed}
                frozen={syncing}
                inked={inked}
                pinMine={layout === 'complet' && game.players.length > 2}
                docked={docked}
                onActivate={onActivate}
              />

              {docked && layout === 'resume' && (
                <OpponentDigest game={game} room={room} shownSheets={shownSheets} />
              )}

              {docked && !roomy && game.options.bonusSuperieur && (
                <div className="mt-2">
                  <BonusGauge
                    pace={myPace}
                    earned={myTotals.bonus > 0}
                    color={identity.color}
                    shade={identity.shade}
                    celebrating={celebrating}
                  />
                </div>
              )}

              {docked && !roomy && !game.options.ordreLibre && !game.over && (
                <p className="mt-2 px-1 text-[11px]" style={{ color: 'var(--ink-lo)' }}>
                  Inscription dans l’ordre : à chaque tour, une seule case est ouverte, et
                  il faut la remplir même à zéro.
                </p>
              )}
            </div>

            {crowded && (
              <div
                className="flex shrink-0 justify-center border-t px-2 pt-2"
                style={{ borderColor: 'var(--rule)' }}
              >
                <button
                  type="button"
                  onClick={() => setOverride(layout === 'complet' ? 'resume' : 'complet')}
                  className="btn-quiet px-3 py-1.5 text-xs font-bold"
                >
                  {layout === 'complet'
                    ? 'Ma colonne seule'
                    : `Tableau complet (${String(game.players.length)} colonnes)`}
                </button>
              </div>
            )}

            {layout === 'resume' && !docked && (
              <OpponentDigest game={game} room={room} shownSheets={shownSheets} />
            )}
          </section>
        </div>
      </main>

      {/* Le seul évènement du Yams qui a droit au plein écran. Sans capture de
          clic : il traverse la table, il ne l'interrompt pas. */}
      <AnimatePresence>
        {flash !== null && (
          <motion.div
            key={flash.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-90 grid place-items-center"
            style={{ background: 'color-mix(in srgb, var(--paper-other) 72%, transparent)' }}
          >
            <motion.div
              initial={{ scale: 1.5, rotate: -8, opacity: 0 }}
              animate={{ scale: 1, rotate: -3, opacity: 1 }}
              transition={SPRING.badge}
              className="flex flex-col items-center gap-1"
            >
              <span
                className="text-[clamp(3.5rem,18vmin,9rem)] leading-none font-bold tracking-tight"
                style={{ color: 'var(--or)', textShadow: '0 3px 0 rgb(60 44 20 / 0.18)' }}
              >
                YAMS
              </span>
              <span className="text-base font-bold" style={{ color: 'var(--ink-hi)' }}>
                {flash.who} · {flash.sub}
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/*
        L'annonce du tour.

        Sans animation, et c'est délibéré : posée dans l'`AnimatePresence`
        voisine, elle restait bloquée à son opacité de départ — on voyait la
        carte en filigrane derrière la grille sans jamais la voir arriver. Une
        annonce qui doit sauter aux yeux n'a pas besoin d'entrer en scène ; elle
        a besoin d'être là.

        Elle s'efface devant le Yams : deux voiles superposés ne diraient plus
        rien, et le Yams est le seul évènement qui a le droit de prendre
        l'écran pour lui.
      */}
      {turnCall !== null && flash === null && (
        <div
          role="status"
          className="fixed inset-0 grid cursor-pointer place-items-center p-6"
          style={{
            zIndex: 95,
            background: 'color-mix(in srgb, var(--paper-other) 88%, transparent)',
          }}
          // Un clic la renvoie : le joueur pressé ne doit jamais attendre après
          // une annonce qui ne lui apprend plus rien.
          onClick={() => {
            setTurnCall(null);
          }}
        >
          <div
            className="card flex flex-col items-center gap-3 px-10 py-8 text-center"
            style={{
              background: `linear-gradient(180deg, ${identity.wash}, transparent 70%), var(--paper-mine)`,
              boxShadow: `inset 0 0 0 2px ${identity.color}, var(--lift-1)`,
            }}
          >
            <span
              className={`motif motif-${identity.motif} grid size-12 place-items-center rounded-full text-base font-bold`}
              style={{ background: identity.color, color: identity.ink }}
            >
              <span className="relative z-10">{identity.mark}</span>
            </span>
            <span
              className="text-[clamp(1.75rem,7vmin,2.75rem)] leading-none font-bold tracking-tight"
              style={{ color: identity.shade }}
            >
              À vous de jouer
            </span>
            <span className="text-sm font-semibold" style={{ color: 'var(--ink-lo)' }}>
              Tour {String(game.turn)} sur {String(game.turns)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Le résumé des adversaires, quand la table est trop peuplée pour l'écran.
 *
 * Ce n'est pas une grille au rabais : c'est ce qu'on regarde vraiment chez le
 * voisin quand on n'a pas le temps de lire sa colonne — son total, sa marche
 * vers les 63, et ce qu'il lui reste à remplir. La bascule vers le tableau
 * complet reste à un clic pour qui veut la ligne par ligne.
 */
function OpponentDigest({
  game,
  room,
  shownSheets,
}: {
  game: GameView;
  room: RoomView;
  shownSheets: readonly Sheet[];
}): JSX.Element {
  const others = game.players.filter((player) => player.seat !== game.seat);

  return (
    <ul className="mt-2 flex flex-col gap-1 px-1 pb-1">
      {others.map((player) => {
        const identity = seatOf(player.seat);
        const sheet = shownSheetOf(shownSheets, player.seat);
        const pace = upperPace(sheet);
        const totals = totalsOfSheet(sheet, game.slots, game.options, player.extraYams);
        const filled = game.slots.filter((slot) => sheet[slot] !== undefined).length;
        const active = player.seat === game.current && !game.over;

        return (
          <li
            key={player.seat}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5"
            style={{
              background: active ? identity.wash : 'color-mix(in srgb, var(--paper-mine) 60%, transparent)',
              boxShadow: active
                ? `inset 0 0 0 1px ${identity.color}`
                : 'inset 0 0 0 1px var(--rule)',
            }}
          >
            <span
              className={`motif motif-${identity.motif} grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold`}
              style={{ background: identity.color, color: identity.ink }}
            >
              <span className="relative z-10">{identity.mark}</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-xs font-bold" style={{ color: identity.shade }}>
                {nameAtSeat(room, player.seat)}
              </span>
              <span className="tnum text-[10px]" style={{ color: 'var(--ink-lo)' }}>
                {filled}/{game.slots.length} cases · haut {pace.total}/{pace.threshold}
              </span>
            </span>
            <span className="tnum text-sm font-bold" style={{ color: identity.shade }}>
              {totals.total}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
