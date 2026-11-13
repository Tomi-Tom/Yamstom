/**
 * Un dé. C'est aussi un bouton, et c'est tout le propos.
 *
 * Pas de zone de garde, pas de glisser-déposer, pas de case à cocher sous le
 * dé : on touche le dé pour le garder. C'est le geste le plus répété du jeu —
 * jusqu'à 156 fois par joueur et par partie — et chaque intermédiaire qu'on
 * ajoute entre l'intention et l'objet se paie autant de fois.
 *
 * Sémantiquement c'est un interrupteur (`role="switch"`), parce que c'est
 * exactement ce que c'est : un état à deux positions qu'on bascule. Un lecteur
 * d'écran annonce « dé 4, gardé, activé » ; l'état est en outre marqué trois
 * fois à l'écran — le dé rangé sur le bord, le liseré, la pastille — parce
 * qu'aucune de ces trois marques ne survit à toutes les conditions de lecture.
 *
 * L'**ordre** des dés ne change jamais (R23) : un dé gardé descend sur le bord
 * du tapis, dans sa colonne, sans passer devant ni derrière un autre. Le
 * joueur n'a pas à revérifier sa valeur.
 *
 * **Le mouvement.** Le cube n'est jamais remonté pour rejouer un jet (c'était
 * ce qui le faisait sauter sur la face 1 au clic, puis sur sa face finale à la
 * réponse : audit de la table, § 1.3). Il est animé par WAAPI, à partir des
 * poses que calcule `anim/throw.ts` : on sait toujours où il est, donc un
 * mouvement peut en relayer un autre sans téléportation.
 */

import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
} from 'react';

import {
  cupPose,
  landingRank,
  restPose,
  sample,
  scoopMotion,
  spinOf,
  throwMotion,
  type Motion,
  type Pose,
  type Spin,
} from '../anim/throw.js';
import {
  prefersReducedMotion,
  SCOOP_MS,
  SWEEP_MS,
  TUMBLE_MS,
  TUMBLE_STAGGER_MS,
  Z,
} from '../anim/tokens.js';
import { faceSpin, spinJitter } from '../lib/table.js';
import '../dice/dice.css';

/** Style en ligne portant des propriétés personnalisées, sans conversion forcée. */
type StyleWithVars = CSSProperties & Record<`--${string}`, string>;

/**
 * Le cadenas du sceau de garde.
 *
 * Un dé gardé est un dé **verrouillé** : il ne repartira pas au prochain jet.
 * Une coche dit « validé », ce qui n'est pas la même idée et laisse le joueur
 * se demander ce qu'il vient de valider ; un cadenas dit ce qui se passe
 * vraiment.
 */
function Padlock(): JSX.Element {
  return (
    <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" focusable="false">
      {/* L'anse, ouverte vers le bas et posée sur le corps. */}
      <path
        d="M4.1 5.3V3.9a1.9 1.9 0 0 1 3.8 0v1.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <rect x="2.7" y="5.2" width="6.6" height="4.9" rx="1.3" fill="currentColor" />
    </svg>
  );
}

/**
 * Position des points, en cases d'une grille 3×3 numérotée de 1 à 9.
 *
 * Disposition d'un vrai dé : le 2, le 3 et le 6 lisent en diagonale, le 5 a son
 * point central. C'est ce qui distingue un dé d'un carré à pastilles.
 */
const PIPS: Record<number, readonly number[]> = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const CELLS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Les six faces, dans l'ordre où le CSS les colle sur le cube. */
const FACE_ORDER: readonly number[] = [1, 6, 3, 4, 5, 2];

function Face({ value, numerals }: { value: number; numerals: boolean }): JSX.Element {
  const lit = PIPS[value] ?? PIPS[1] ?? [];
  return (
    <span className={`die-face die-face-${String(value)}`}>
      {CELLS.map((cell) => (
        <span key={cell} className={lit.includes(cell) ? 'die-pip' : 'die-pip is-empty'} />
      ))}
      {numerals && <span className="die-numeral">{value}</span>}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Le pilote WAAPI                                                     */
/* ------------------------------------------------------------------ */

/**
 * Une pose toutes les 25 ms pour un jet (le navigateur interpole entre elles),
 * toutes les 50 ms pour l'attente en l'air. Assez fin pour les rebonds, et deux
 * fois moins de travail au départ du jet qu'avec une pose par image : c'est à
 * cet instant que le processeur bridé perdait des images.
 */
const THROW_STEP_MS = 25;
const SPIN_STEP_MS = 50;

/**
 * Combien de temps un dé peut tourner en l'air en attendant le serveur.
 *
 * Au-delà, `DiceScene` le repose de lui-même (refus du serveur, table close) ;
 * l'animation dure un peu plus pour ne jamais s'arrêter avant.
 */
export const SPIN_HOLD_MS = 3200;

/** L'inclinaison de trois-quarts, que `dice.css` pose au repos sur `.die-tilt`. */
const TILT = 'rotateX(-13deg) rotateY(-14deg)';

function flyFrame(pose: Pose, size: number): string {
  // Plus haut, plus près de l'œil : le dé grossit un peu et remonte d'un rien,
  // comme vu de trois-quarts au-dessus du tapis.
  const x = pose.x * size;
  const y = (pose.y - 0.22 * pose.h) * size;
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${(1 + 0.16 * pose.h).toFixed(4)}) ${TILT}`;
}

function cubeFrame(pose: Pose): string {
  return `rotateZ(${pose.rz.toFixed(2)}deg) rotateX(${pose.rx.toFixed(2)}deg) rotateY(${pose.ry.toFixed(2)}deg)`;
}

function shadowFrame(pose: Pose, size: number): Keyframe {
  // L'ombre reste au sol : elle s'écarte du dé quand il monte, pâlit et
  // s'élargit ; elle le rejoint à l'impact.
  const lift = Math.max(0, pose.h);
  const x = (pose.x + 0.18 * lift) * size;
  const y = (pose.y + 0.12 * lift) * size;
  return {
    transform: `translate(-50%, 0) translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${(1 + 0.45 * lift).toFixed(4)})`,
    opacity: Math.max(0.25, 1 - 0.6 * lift),
  };
}

interface Running {
  motion: Motion;
  /** L'animation de référence (celle du cube) : son `currentTime` dit où en est le dé. */
  clock: Animation;
  all: Animation[];
  delay: number;
}

interface Parts {
  fly: HTMLElement;
  cube: HTMLElement;
  shadow: HTMLElement;
}

function play(parts: Parts, motion: Motion, step: number, delay: number, fade: boolean): Running {
  const size = parts.cube.offsetWidth || 58;
  const frames = sample(motion, step);
  const timing: KeyframeAnimationOptions = {
    duration: motion.duration,
    delay,
    fill: 'forwards',
    easing: 'linear',
  };
  // Bornés à [0, 1] : l'arrondi de la dernière pose donnait parfois 1,0000001,
  // et WAAPI refusait toute l'animation (« Offsets must be … in the range [0,1] »).
  const offsets = frames.map(({ t }) => Math.min(1, Math.max(0, t / motion.duration)));
  const fly = parts.fly.animate(
    frames.map(({ pose }, at) => ({
      transform: flyFrame(pose, size),
      offset: offsets[at],
      // Le dé sort du gobelet : il apparaît dans le premier dixième du vol au
      // lieu d'être là, en l'air, à la première image.
      ...(fade ? { opacity: Math.min(1, (offsets[at] ?? 1) / 0.1) } : {}),
    })),
    timing,
  );
  const cube = parts.cube.animate(
    frames.map(({ pose }, at) => ({ transform: cubeFrame(pose), offset: offsets[at] })),
    timing,
  );
  const shadow = parts.shadow.animate(
    frames.map(({ pose }, at) => ({
      ...shadowFrame(pose, size),
      offset: offsets[at],
      ...(fade ? { opacity: Math.min(1, (offsets[at] ?? 1) / 0.1) * 0.6 } : {}),
    })),
    timing,
  );
  return { motion, clock: cube, all: [fly, cube, shadow], delay };
}

/** Où en est un mouvement : `null` s'il n'a pas commencé (délai) ou s'il est fini. */
function poseOf(running: Running | null): Pose | null {
  if (running === null) return null;
  const time = running.clock.currentTime;
  if (typeof time !== 'number') return null;
  const local = time - running.delay;
  if (local < 0) return null;
  return running.motion.at(Math.min(local, running.motion.duration));
}

function cancel(running: Running | null): void {
  running?.all.forEach((animation) => animation.cancel());
}

/* ------------------------------------------------------------------ */
/* Le dé                                                               */
/* ------------------------------------------------------------------ */

export interface DieProps {
  /** Position sur le tapis. Elle ne change jamais de la partie (R23). */
  index: number;
  /** Valeur posée, ou `null` tant qu'aucun lancer n'a eu lieu dans ce tour. */
  value: number | null;
  kept: boolean;
  /** Faux après le troisième lancer, pendant le tour d'un autre, et pendant un sync. */
  interactive: boolean;
  /** Le joueur vient de relancer : le dé part au clic, avant la réponse du serveur. */
  spinning: boolean;
  /** Numéro du jet mis en scène : sa variation déclenche le jet. */
  rollId: number;
  /** Vrai si ce dé a effectivement roulé au dernier jet. Un dé gardé ne bouge pas. */
  rolled: boolean;
  numerals: boolean;
  /** Teinte du liseré de garde : celle du siège du joueur. */
  keepInk: string;
  onToggle: (index: number) => void;
  /** Le dé s'est arrêté sur sa face pour ce jet : on peut lire le résultat. */
  onSettled?: (index: number, rollId: number) => void;
  /** Ce dé fait partie d'une belle main qu'on fête : il s'illumine. */
  glowing?: boolean;
}

function DieBase({
  index,
  value,
  kept,
  interactive,
  spinning,
  rollId,
  rolled,
  numerals,
  keepInk,
  onToggle,
  onSettled,
  glowing = false,
}: DieProps): JSX.Element {
  const position = index + 1;
  const flyRef = useRef<HTMLSpanElement | null>(null);
  const cubeRef = useRef<HTMLSpanElement | null>(null);
  const shadowRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const spinRef = useRef<{ running: Running; spin: Spin; consumed: boolean } | null>(null);
  const throwRef = useRef<Running | null>(null);
  const lastRoll = useRef(rollId);
  const lastValue = useRef<number | null>(value);
  /** La dernière valeur posée : c'est elle qui sort du tapis en fin de tour. */
  const lastShown = useRef<number | null>(value);

  /*
    Le travers du dé (sa légère rotation dans le plan du tapis) change avec le
    jet, et seulement pour un dé qui a roulé : un dé gardé ne bouge pas d'un
    degré. Il est calculé au rendu — le style de repos du cube en dépend, et il
    doit être juste dès la première image où la nouvelle valeur est peinte.
  */
  const jitterRef = useRef({ rollId, jitter: spinJitter(rollId * 31 + index) });
  if (jitterRef.current.rollId !== rollId) {
    jitterRef.current = {
      rollId,
      jitter: rolled ? spinJitter(rollId * 31 + index) : jitterRef.current.jitter,
    };
  }
  const jitter = jitterRef.current.jitter;
  const rest = useRef<Pose>(restPose(value ?? 1, jitter));

  /* --- La sortie de fin de tour ---------------------------------------- */
  // Les dés du tour précédent ne s'effacent pas : ils glissent vers le gobelet.
  const [leaving, setLeaving] = useState<number | null>(null);
  const shown = value ?? leaving;

  const parts = (): Parts | null => {
    const fly = flyRef.current;
    const cube = cubeRef.current;
    const shadow = shadowRef.current;
    if (fly === null || cube === null || shadow === null) return null;
    if (typeof cube.animate !== 'function') return null;
    return { fly, cube, shadow };
  };

  const stopAll = useCallback(() => {
    cancel(throwRef.current);
    throwRef.current = null;
    if (spinRef.current !== null) cancel(spinRef.current.running);
    spinRef.current = null;
    flyRef.current?.classList.remove('is-landing');
    cubeRef.current?.classList.remove('is-spinning');
    if (buttonRef.current !== null) buttonRef.current.style.zIndex = '';
  }, []);

  /** Là où le dé se trouve à cet instant, qu'il vole, tourne ou repose. */
  const currentPose = (): Pose =>
    poseOf(throwRef.current) ?? (spinRef.current ? poseOf(spinRef.current.running) : null) ?? rest.current;

  /** Le dé quitte sa case et tourne en l'air, à partir d'où il est. */
  const startSpin = (seed: number): boolean => {
    const target = parts();
    if (target === null || prefersReducedMotion()) return false;
    const from = currentPose();
    cancel(throwRef.current);
    throwRef.current = null;
    if (spinRef.current !== null) cancel(spinRef.current.running);
    const motion = scoopMotion(from, seed, SPIN_HOLD_MS, index);
    spinRef.current = { running: play(target, motion, SPIN_STEP_MS, 0, false), spin: spinOf(seed), consumed: false };
    target.cube.classList.add('is-spinning');
    if (buttonRef.current !== null) buttonRef.current.style.zIndex = String(Z.dieAir + 1);
    return true;
  };

  /** Lance le dé vers sa case : depuis le gobelet, ou depuis où il tourne. */
  const startThrow = (to: Pose, seed: number, duration: number, fromCup: boolean, face: number): boolean => {
    const target = parts();
    if (target === null || prefersReducedMotion()) return false;
    let from: Pose;
    let delay = 0;
    let spin: Spin | undefined;
    const airborne = spinRef.current;
    if (fromCup && airborne === null) {
      from = cupPose(seed, face, index);
    } else {
      // Pas encore en l'air (dé d'un adversaire, ou jet sans clic préalable) :
      // il part d'abord de sa case, comme les autres.
      if (airborne === null && !startSpin(seed + 7)) return false;
      const current = spinRef.current;
      if (current === null) return false;
      const elapsed = typeof current.running.clock.currentTime === 'number' ? current.running.clock.currentTime : 0;
      // Un dé à peine ramassé finit de monter avant d'être lancé : sans quoi,
      // sur une réponse instantanée, il retomberait sur place sans avoir volé.
      const launchAt = Math.max(elapsed, SCOOP_MS);
      delay = launchAt - elapsed;
      from = current.running.motion.at(launchAt);
      spin = current.spin;
      current.consumed = true;
    }
    cancel(throwRef.current);
    // Le dé se pose à l'heure que le moteur a comptée (`rollReveal`), même
    // s'il a dû finir de monter : le ramassage est pris sur le vol, pas
    // ajouté après. Sinon un robot pourrait relancer avant qu'il soit posé.
    const flight = Math.max(Math.round(TUMBLE_MS * 0.6), duration - delay);
    const running = play(
      target,
      throwMotion({ from, to, seed, duration: flight, spin }),
      THROW_STEP_MS,
      delay,
      fromCup && airborne === null,
    );
    throwRef.current = running;
    target.fly.classList.add('is-landing');
    if (buttonRef.current !== null) {
      buttonRef.current.style.zIndex = String(Z.dieAir + Math.round((duration - TUMBLE_MS) / TUMBLE_STAGGER_MS));
    }
    const settledId = lastRoll.current;
    running.clock.onfinish = () => {
      if (throwRef.current !== running) return;
      stopAll();
      onSettled?.(index, settledId);
    };
    return true;
  };

  /* --- Le clic « Relancer » : le dé part tout de suite ----------------- */
  useLayoutEffect(() => {
    if (spinning) {
      if (value !== null && spinRef.current === null) startSpin(rollId * 31 + index + 1009);
      return;
    }
    // Le serveur n'a jamais répondu (lancer refusé, table close) : le dé revient
    // se poser sur la face qu'il avait.
    const current = spinRef.current;
    if (current !== null && !current.consumed) {
      if (!startThrow(rest.current, rollId * 31 + index + 2003, TUMBLE_MS, false, 0)) stopAll();
    }
    // `startSpin` et `startThrow` lisent les refs : seul `spinning` déclenche.
  }, [spinning]);

  /* --- Un jet mis en scène par la file -------------------------------- */
  useLayoutEffect(() => {
    if (rollId === lastRoll.current) {
      lastValue.current = value;
      return;
    }
    lastRoll.current = rollId;
    const fromCup = lastValue.current === null;
    lastValue.current = value;
    if (value === null) {
      stopAll();
      onSettled?.(index, rollId);
      return;
    }
    const seed = rollId * 31 + index;
    const to = restPose(value, jitter);
    rest.current = to;
    if (!rolled) {
      // Un dé gardé ne rejoue rien : R23 promet qu'il est resté où il était.
      onSettled?.(index, rollId);
      return;
    }
    const duration = TUMBLE_MS + landingRank(rollId, index) * TUMBLE_STAGGER_MS;
    if (!startThrow(to, seed, duration, fromCup, value)) {
      stopAll();
      onSettled?.(index, rollId);
    }
  }, [rollId, value, rolled]);

  /* --- La sortie : le dé du tour fini glisse hors du tapis ------------- */
  useLayoutEffect(() => {
    if (value !== null) {
      lastShown.current = value;
      setLeaving(null);
      return;
    }
    const had = lastShown.current;
    lastShown.current = null;
    stopAll();
    if (had !== null && !prefersReducedMotion()) setLeaving(had);
  }, [value, stopAll]);

  useLayoutEffect(() => stopAll, [stopAll]);

  if (shown === null) {
    return (
      <span className="die-btn" aria-hidden="true">
        <span className="die-ghost" />
      </span>
    );
  }

  const spin = faceSpin(shown);
  const cubeStyle: StyleWithVars = {
    '--spin-x': `${String(spin.x)}deg`,
    '--spin-y': `${String(spin.y)}deg`,
    '--jitter': `${String(jitter)}deg`,
  };

  if (value === null) {
    // Le dé quitte le tapis : plus un bouton, seulement un dessin qui s'en va.
    return (
      <span
        className="die-btn is-leaving"
        aria-hidden="true"
        style={{ '--sweep-ms': `${String(SWEEP_MS)}ms` } as StyleWithVars}
        onAnimationEnd={() => setLeaving(null)}
      >
        <span className="die-shadow" />
        <span className="die-3d">
          <span className="die-tilt">
            <span className="die-cube" style={cubeStyle}>
              {FACE_ORDER.map((face) => (
                <Face key={face} value={face} numerals={numerals} />
              ))}
            </span>
          </span>
        </span>
      </span>
    );
  }

  const label = `dé ${String(value)}, position ${String(position)}, ${kept ? 'gardé' : 'à relancer'}`;

  return (
    <button
      ref={buttonRef}
      type="button"
      role="switch"
      aria-checked={kept}
      aria-label={label}
      data-roll={rollId}
      disabled={!interactive}
      onClick={() => onToggle(index)}
      // Gardé, le dé descend sur le bord du tapis, dans sa colonne : il ne
      // quitte ni son index ni son rang dans le document (R23).
      className={`die-btn${kept ? ' is-reserved' : ''}${glowing ? ' is-glowing' : ''}`}
      style={{ '--keep-ink': keepInk, '--i': String(index) } as StyleWithVars}
    >
      <span ref={shadowRef} className="die-shadow" aria-hidden="true" />
      <span className="die-3d" aria-hidden="true">
        {/*
          Le trajet et la hauteur vivent ici, la rotation dans le cube : deux
          éléments, deux transformations qui ne se réécrivent pas l'une l'autre.
        */}
        <span ref={flyRef} className="die-tilt">
          <span ref={cubeRef} className="die-cube" style={cubeStyle}>
            {FACE_ORDER.map((face) => (
              <Face key={face} value={face} numerals={numerals} />
            ))}
          </span>
        </span>
      </span>
      <span className="die-pastille" aria-hidden="true">
        <Padlock />
      </span>
    </button>
  );
}

export const Die = memo(DieBase);
