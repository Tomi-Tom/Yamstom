/**
 * La scène de dés : une seule, au même endroit pour tout le monde.
 *
 * Pas de dés miniatures par joueur, pas de tapis personnel. Le Yams se joue avec
 * un gobelet qui tourne autour de la table : il n'y a jamais qu'une main sur le
 * feutre, et c'est elle que tout le monde regarde. La seule chose qui change
 * quand la main passe, c'est la couleur qui entoure la scène.
 *
 * Trois décisions gouvernent ce composant :
 *
 * — **Le premier lancer n'est pas ici.** `App.tsx` l'envoie tout seul dès que
 *   c'est notre tour, parce que R20 interdit de garder quoi que ce soit au
 *   premier lancer : ce clic ne porte aucune décision. On affiche « les dés
 *   partent… » et l'on attend, sans bouton — sauf si l'envoi a échoué, auquel
 *   cas un bouton de secours apparaît, seul recours d'un geste automatique.
 *
 * — **Optimisme sur le geste, jamais sur la valeur.** Au clic, les cubes partent
 *   en culbutage local, avant la réponse du serveur — le jeu répond en
 *   seize millisecondes plutôt qu'en un aller-retour réseau. Mais aucune valeur
 *   n'est tirée de ce côté (R132) : les cubes tournent à vide et se posent sur
 *   ce que le moteur a décidé, quand `rollId` change.
 *
 * — **Après le troisième lancer, la garde disparaît.** Les dés deviennent inertes
 *   et le bouton cède la place à « Choisissez une case ». Laisser des dés qui
 *   répondent au clic sans rien produire est la première cause du sentiment que
 *   le jeu ne répond plus.
 */

import { useCallback, useEffect, useRef, useState, type JSX } from 'react';

import { DICE_COUNT } from '@yamstom/engine';
import type { Combo, GameView } from '@yamstom/engine';

import { THROW_MS } from '@yamstom/engine';

import { seatOf } from '../anim/tokens.js';
import { manualFirstRoll, roll } from '../lib/actions.js';
import { mettreEnReserve, poserDe, secouerGobelet } from '../audio/bruitages.js';
import { useStore } from '../lib/store.js';
import { padKeep, rerollCount, rollLabel, toggleFace } from '../lib/table.js';
import { Die } from './Die.js';
import { FaceCounters } from './FaceCounters.js';

const POSITIONS: readonly number[] = Array.from({ length: DICE_COUNT }, (_, index) => index);

/**
 * Le mot posé sur le tapis quand une belle main tombe. Petite suite et brelan
 * n'en ont pas, et le Yams non plus : il a sa scène plein écran (`FeteYams`).
 */
export const COMBO_STAMP: Partial<Record<Combo, string>> = {
  grandeSuite: 'Grande suite',
  carre: 'Carré',
  full: 'Full',
};

/**
 * Les dés qui font la belle main : tous pour un Yams, une suite ou un full,
 * les quatre identiques pour un carré.
 */
export function comboDice(dice: readonly number[], combo: Combo): boolean[] {
  if (combo !== 'carre') return dice.map(() => true);
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  const face = [...counts.entries()].find(([, count]) => count >= 4)?.[0];
  return dice.map((die) => die === face);
}

/**
 * Garde-fou du culbutage optimiste.
 *
 * Si le serveur refuse le lancer — tour perdu entre-temps, table close — aucun
 * `rollId` n'arrive et les cubes tourneraient indéfiniment. On les repose de
 * force un peu après le temps normal d'un jet : mieux vaut un dé figé sur son
 * ancienne valeur qu'une scène qui tourne dans le vide.
 */
const SPIN_GIVE_UP_MS = THROW_MS + 1600;
// (Le dé lui-même tourne jusqu'à `SPIN_HOLD_MS`, un peu plus longtemps.)

export interface DiceSceneProps {
  game: GameView;
  /** Nom d'un siège, résolu par la table. */
  nameOf: (seat: number) => string;
  /** Le quatrième lancer est encore disponible, d'après la vue du moteur. */
  mulliganLeft: boolean;
  /** Phrase de l'armement en cours, qui prend la place de « Choisissez une case ». */
  armedNotice: string | null;
  /** Grand écran : la scène remplit sa colonne et les dés grandissent. */
  roomy?: boolean;
}

export function DiceScene({
  game,
  nameOf,
  armedNotice,
  roomy = false,
}: DiceSceneProps): JSX.Element {
  const {
    shownDice,
    shownKept,
    shownKeep,
    spinning,
    staging,
    rollId,
    settled,
    shownRolls,
    started,
    numerals,
    guardOpen,
    canRoll,
    reroll,
    mulliganOffer,
    combo,
    glowing,
    shownSeat,
    identity,
    barRef,
    firstRollStuck,
    toggleDie,
    onToggleFace,
    launch,
    onSettled,
  } = useDes(game);
  const settledRollId = useStore((state) => state.settledRollId);
  const activeName = nameOf(shownSeat);

  return (
    <section
      aria-label="Les dés"
      className={`dice-scene card relative flex flex-col gap-3 p-4${roomy ? ' dice-scene--roomy' : ''}`}
      style={{
        background: `linear-gradient(180deg, ${identity.wash}, transparent 55%), var(--paper-mine)`,
        boxShadow: `inset 0 0 0 2px ${identity.color}, var(--lift-1)`,
      }}
    >
      <header className="flex items-baseline justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-bold">
          <span
            className={`motif motif-${identity.motif} grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold`}
            style={{ background: identity.color, color: identity.ink }}
          >
            <span className="relative z-(--z-mark)">{identity.mark}</span>
          </span>
          <span style={{ color: identity.shade }}>
            {shownSeat === game.seat ? 'À vous' : activeName}
          </span>
        </span>
        <span className="tnum text-[11px] font-semibold" style={{ color: 'var(--ink-lo)' }}>
          {!started
            ? 'Gobelet en main'
            : shownRolls > 3
              ? 'Quatrième lancer'
              : `Lancer ${String(shownRolls)} sur 3`}
        </span>
      </header>

      {/* Les cinq positions, dans un ordre qui ne bouge jamais de la partie (R23). */}
      <div
        data-testid="tapis-des"
        data-roll-id={rollId}
        data-settled={settledRollId}
        className={`dice-table${combo === null ? '' : ` is-festive combo-${combo}`}`}
      >
        {POSITIONS.map((index) => (
          <Die
            key={index}
            index={index}
            value={shownDice[index] ?? null}
            kept={shownKeep[index] === true}
            interactive={guardOpen}
            spinning={(game.myTurn ? spinning : staging) && shownKeep[index] !== true}
            rollId={rollId}
            rolled={shownKept[index] !== true}
            numerals={numerals}
            keepInk={identity.shade}
            onToggle={toggleDie}
            onSettled={onSettled}
            glowing={glowing?.[index] === true}
          />
        ))}
        {combo !== null && COMBO_STAMP[combo] !== undefined && (
          <span key={rollId} className="dice-stamp" aria-hidden="true">
            {COMBO_STAMP[combo]}
          </span>
        )}
      </div>

      <FaceCounters
        dice={settled ? shownDice : []}
        keep={shownKeep}
        interactive={guardOpen}
        onToggleFace={onToggleFace}
      />

      {/*
        La barre d'action change de contenu deux fois par tour : le bouton de
        lancer disparaît après le troisième jet, puis revient au tour suivant.
        Chaque disparition renvoyait le focus clavier sur `<body>`, d'où il faut
        retraverser toute la page à la tabulation pour revenir aux dés. On le
        rattrape ici, et seulement s'il a effectivement été perdu.
      */}
      <div ref={barRef} tabIndex={-1} className="outline-none">
      <ActionBar
        game={game}
        activeName={nameOf(game.current)}
        canRoll={canRoll}
        reroll={reroll}
        mulliganOffer={mulliganOffer}
        armedNotice={armedNotice}
        onRoll={launch}
        firstRollStuck={firstRollStuck}
        onFirstRoll={() => void manualFirstRoll()}
      />
      </div>
    </section>
  );
}

/**
 * Le bas de la scène : un bouton, ou une phrase.
 *
 * Il n'y a jamais les deux. Après le dernier lancer, l'accent lumineux quitte
 * cette zone pour passer aux cases de la grille — c'est le seul endroit où
 * quelque chose reste à décider, et le seul endroit où l'œil doit aller.
 */
function ActionBar({
  game,
  activeName,
  canRoll,
  reroll,
  mulliganOffer,
  armedNotice,
  firstRollStuck,
  onRoll,
  onFirstRoll,
}: {
  game: GameView;
  activeName: string;
  canRoll: boolean;
  reroll: number;
  mulliganOffer: boolean;
  armedNotice: string | null;
  firstRollStuck: boolean;
  onRoll: () => void;
  onFirstRoll: () => void;
}): JSX.Element {
  if (!game.myTurn) {
    // L'aperçu se lit dans la colonne de celui qui a la main (`previewSeat`),
    // pas dans la mienne : la phrase disait le contraire (audit, § 6).
    return (
      <p className="text-center text-sm" style={{ color: 'var(--ink-mid)' }}>
        {game.rolls === 0 ? `${activeName} prend le gobelet.` : `${activeName} joue.`}{' '}
        {game.rolls > 0 && (
          <span style={{ color: 'var(--ink-lo)' }}>
            Ce que sa main donnerait s’écrit en pâle dans sa colonne.
          </span>
        )}
      </p>
    );
  }

  if (game.rolls === 0) {
    // « Les dés partent… » est vrai tant que l'envoi est en vol. S'il a échoué,
    // cette phrase devient un mensonge qui dure jusqu'au minuteur du serveur :
    // le joueur n'a aucun bouton, puisque la scène n'en montre qu'avec des dés
    // sur la table. Le seul recours d'un geste automatique, c'est de pouvoir le
    // refaire à la main.
    if (!firstRollStuck) {
      return (
        <div data-testid="gobelet" className="dice-cup flex flex-col items-center gap-1.5">
          {/* Le gobelet se retourne une fois, et s'arrête penché : l'attente du
              premier lancer devient un geste au lieu d'une phrase. */}
          <span aria-hidden="true" className="dice-cup-shape" />
          <p className="text-center text-sm font-semibold" style={{ color: 'var(--ink-mid)' }}>
            Les dés partent…
          </p>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={onFirstRoll}
          className="btn-ink w-full px-4 py-3 text-sm font-bold"
        >
          Lancer les dés
        </button>
        <p className="text-center text-[11px]" style={{ color: 'var(--ink-lo)' }}>
          Le lancer automatique n’est pas parti. Relancez-le avant la fin du temps.
        </p>
      </div>
    );
  }

  // L'armement d'un barrage se dit ici, quel que soit le lancer : c'est la seule
  // phrase de l'écran qui annonce un geste irréversible, et la case elle-même
  // est trop étroite pour la porter.
  const notice =
    armedNotice !== null ? (
      <p
        className="anim-pop rounded-lg px-3 py-2.5 text-center text-[13px] font-bold"
        style={{
          color: 'var(--crayon)',
          background: 'rgb(180 52 42 / 0.09)',
          boxShadow: 'inset 0 0 0 1px rgb(180 52 42 / 0.35)',
        }}
      >
        {armedNotice}
      </p>
    ) : null;

  if (game.rollsLeft > 0 || mulliganOffer) {
    return (
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={onRoll}
          disabled={!canRoll}
          className="btn-ink w-full px-4 py-3 text-sm font-bold"
        >
          {mulliganOffer && game.rollsLeft === 0
            ? `Quatrième lancer · ${String(reroll)} dé${reroll > 1 ? 's' : ''}`
            : rollLabel(reroll, game.rollsLeft)}
        </button>
        {notice ?? (
          <p className="dice-hint text-center text-[11px]" style={{ color: 'var(--ink-lo)' }}>
            {mulliganOffer && game.rollsLeft === 0
              ? 'Un seul quatrième lancer par partie. Sinon, choisissez une case.'
              : (
                  <>
                    Touchez un dé pour le garder
                    <span className="dice-keys"> · touches 1 à 6 pour une face entière</span>
                  </>
                )}
          </p>
        )}
      </div>
    );
  }

  return (
    notice ?? (
      <p
        className="anim-pop rounded-lg py-3 text-center text-sm font-bold"
        style={{
          color: 'var(--bille)',
          background: 'rgb(36 64 111 / 0.08)',
          boxShadow: 'inset 0 0 0 1px rgb(36 64 111 / 0.3)',
        }}
      >
        Choisissez une case
      </p>
    )
  );
}


/**
 * La logique des dés, partagée par la scène souple (téléphone, petites
 * fenêtres) et par l'Atelier (16:9) : la garde locale, l'envol optimiste, le
 * premier lancer, les touches 1 à 6, la fête d'une belle main. Les deux
 * habillages ne diffèrent que par le dessin.
 */
export function useDes(game: GameView) {
  const shownDice = useStore((state) => state.shownDice);
  const shownKept = useStore((state) => state.shownKept);
  const rollingSeat = useStore((state) => state.rollingSeat);
  const rollId = useStore((state) => state.rollId);
  const settledRollId = useStore((state) => state.settledRollId);
  const shownRolls = useStore((state) => state.shownRolls);
  const staging = useStore((state) => state.staging);
  const landing = useStore((state) => state.landing);
  const settled = settledRollId >= rollId;
  const syncing = useStore((state) => state.syncing);
  const firstRollStuck = useStore((state) => state.firstRollStuck);
  const numerals = useStore((state) => state.diceNumerals);

  const [keep, setKeep] = useState<boolean[]>(() => padKeep(shownKept));
  const [spinning, setSpinning] = useState(false);

  /*
    Le jet qui touche le feutre, et le gobelet qu'on secoue avant lui.

    **Un seul coup par jet, pas un par dé** : la lecture en production du
    14 septembre au soir compte soixante `poserDe()` pour soixante lancers.
    C'est ce que le plan demande (tâche 25, « sur le changement de `rollId` »),
    et il faut le dire ici, parce que les cinq dés retombent en décalé à
    l'écran (`--tumble-delay`) — l'oreille entend un jet là où l'œil voit cinq
    atterrissages. Les étager est une décision de rythme, pas une correction.

    Avant le premier geste du joueur il n'y a pas de contexte audio : ces appels
    sont alors silencieux, sans erreur ni avertissement. C'est voulu — le
    navigateur refuse le son tant que personne n'a touché la page, et le bouton
    de son du cadre commun pose l'amorce au premier contact.
  */
  useEffect(() => {
    if (rollId > 0) poserDe();
  }, [rollId]);

  useEffect(() => {
    if (game.myTurn && game.rolls === 0 && !game.over) secouerGobelet();
  }, [game.myTurn, game.rolls, game.over]);

  // Le masque local se réinitialise sur ce que le moteur a effectivement gardé :
  // les dés mis de côté le restent d'un lancer à l'autre, ce que R23 promet, et
  // aucun état local ne peut diverger de la table.
  useEffect(() => {
    setKeep(padKeep(useStore.getState().shownKept));
    setSpinning(false);
  }, [rollId]);

  // Un tour qui change de main remet la garde à plat, même sans nouveau jet.
  useEffect(() => {
    setKeep(padKeep([]));
  }, [game.turn, game.current]);

  /*
    Les dés disent eux-mêmes quand ils se sont posés. Le jet n'est lu — aperçu,
    compteurs, fête — qu'une fois le dernier arrêté : avant, l'œil lisait la
    grille au lieu des dés (audit des règles, P2).
  */
  const landed = useRef<{ rollId: number; dice: Set<number> }>({ rollId: -1, dice: new Set() });
  const onSettled = useCallback((index: number, id: number) => {
    const state = useStore.getState();
    if (id !== state.rollId) return;
    if (landed.current.rollId !== id) landed.current = { rollId: id, dice: new Set() };
    landed.current.dice.add(index);
    if (landed.current.dice.size >= DICE_COUNT) state.settleDice(id);
  }, []);

  useEffect(() => {
    if (!spinning) return;
    const timer = setTimeout(() => setSpinning(false), SPIN_GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [spinning]);

  const onTable = shownDice.length === DICE_COUNT;
  const started = shownRolls > 0;
  const mulliganLeft = (game.players[game.seat]?.mulligans ?? 0) > 0;
  const mulliganOffer = game.options.mulligan && game.rollsLeft === 0 && mulliganLeft;

  /** La garde n'existe que pendant notre tour, entre le premier et le dernier lancer. */
  const guardOpen =
    game.myTurn &&
    !game.over &&
    onTable &&
    !syncing &&
    settled &&
    (game.rollsLeft > 0 || mulliganOffer);

  // Ce qu'on voit gardé : mon masque local pendant mon tour, celui du moteur
  // pendant le tour d'un autre (qui se montre avant sa relance).
  const shownKeep = game.myTurn ? keep : padKeep(shownKept);

  /** La belle main du jet posé, fêtée le temps que le moteur lui donne. */
  const [festive, setFestive] = useState<number | null>(null);
  useEffect(() => {
    if (!settled || landing === null || landing.rollId !== rollId) return;
    if (landing.combo === null || landing.celebrateMs <= 0) return;
    setFestive(rollId);
    const timer = setTimeout(() => setFestive(null), landing.celebrateMs + 500);
    return () => clearTimeout(timer);
  }, [settled, landing, rollId]);
  const combo = festive !== null && festive === rollId && landing !== null ? landing.combo : null;

  const reroll = rerollCount(shownDice, keep);
  const canRoll = guardOpen && reroll > 0;

  const toggleDie = useCallback(
    (index: number) => {
      setKeep((current) => {
        const suivant = current.map((flag, at) => (at === index ? !flag : flag));
        // Le son et la vibration ne marquent que la **mise** en réserve, pas le
        // retrait : on met de côté par choix, on reprend par correction, et
        // sonner les deux ferait du crépitement à chaque hésitation.
        if (suivant[index] === true) {
          mettreEnReserve();
          navigator.vibrate?.(12);
        }
        return suivant;
      });
    },
    [],
  );

  const onToggleFace = useCallback(
    (face: number) => {
      setKeep((current) => toggleFace(useStore.getState().shownDice, current, face));
    },
    [],
  );

  const launch = useCallback(() => {
    if (!guardOpen || rerollCount(useStore.getState().shownDice, keep) === 0) return;
    setSpinning(true);
    void roll(keep);
  }, [guardOpen, keep]);

  // Les touches 1 à 6 doublent les compteurs de face. Elles ne sont branchées que
  // pendant la garde : ailleurs, elles doivent rester disponibles pour le reste
  // de la page et pour les aides techniques.
  useEffect(() => {
    if (!guardOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      const face = Number.parseInt(event.key, 10);
      if (!Number.isInteger(face) || face < 1 || face > 6) return;
      event.preventDefault();
      onToggleFace(face);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guardOpen, onToggleFace]);

  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.activeElement !== document.body) return;
    barRef.current?.focus({ preventScroll: true });
  }, [game.rolls, game.myTurn]);

  // La scène parle de la main qu'elle montre : la couleur, l'initiale et le nom
  // suivent le même siège. Le nom suivait l'état du serveur, déjà passé au
  // suivant, pendant que la couleur et les dés restaient ceux du précédent.
  const shownSeat = rollingSeat ?? game.current;
  const identity = seatOf(shownSeat);
  const glowing = combo === null ? null : comboDice(shownDice, combo);

  return {
    shownDice,
    shownKept,
    shownKeep,
    keep,
    spinning,
    staging,
    rollId,
    settled,
    shownRolls,
    started,
    numerals,
    guardOpen,
    canRoll,
    reroll,
    mulliganOffer,
    combo,
    glowing,
    shownSeat,
    identity,
    barRef,
    firstRollStuck,
    toggleDie,
    onToggleFace,
    launch,
    onSettled,
  };
}
