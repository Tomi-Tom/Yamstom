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
 * fois à l'écran — l'enfoncement, le liseré, la pastille — parce qu'aucune de
 * ces trois marques ne survit à toutes les conditions de lecture.
 *
 * Les positions ne bougent jamais (R23). Un dé gardé ne se déplace pas vers une
 * zone : il change d'apparence sur place. Trier les dés ferait perdre le fil à
 * chaque relance, pour une lisibilité qu'on gagne déjà par les compteurs de face.
 */

import { memo, type CSSProperties, type JSX } from 'react';

import { TUMBLE_MS, TUMBLE_STAGGER_MS } from '../anim/tokens.js';
import { faceSpin, spinJitter, tumbleTurns } from '../lib/table.js';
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
 *
 * Dessiné plutôt qu'emprunté à une police d'emoji : à onze pixels, un emoji
 * arrive avec ses propres couleurs et son propre dessin selon le système, là où
 * ce tracé hérite de l'encre du sceau et reste net à toutes les densités.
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

/**
 * Le cube seul, remonté à chaque jet.
 *
 * L'appelant lui donne une clé qui change quand le dé roule : c'est ce qui
 * relance le culbutage même lorsque deux lancers consécutifs donnent la même
 * face — sans quoi le second jet ne bougerait pas, et le joueur croirait que
 * son clic n'est pas parti.
 */
function Cube({
  value,
  seed,
  numerals,
  mode,
  delayMs,
}: {
  value: number;
  seed: number;
  numerals: boolean;
  mode: 'pose' | 'culbute' | 'tourne';
  delayMs: number;
}): JSX.Element {
  const spin = faceSpin(value);
  const style: StyleWithVars = {
    '--spin-x': `${String(spin.x)}deg`,
    '--spin-y': `${String(spin.y)}deg`,
    '--jitter': `${String(spinJitter(seed))}deg`,
    '--turns': String(tumbleTurns(seed)),
    '--tumble-ms': `${String(TUMBLE_MS)}ms`,
    '--tumble-delay': `${String(delayMs)}ms`,
  };

  const className =
    mode === 'culbute'
      ? 'die-cube is-tumbling'
      : mode === 'tourne'
        ? 'die-cube is-spinning'
        : 'die-cube';

  return (
    <span className={className} style={style}>
      {FACE_ORDER.map((face) => (
        <Face key={face} value={face} numerals={numerals} />
      ))}
    </span>
  );
}

export interface DieProps {
  /** Position sur le tapis. Elle ne change jamais de la partie (R23). */
  index: number;
  /** Valeur posée, ou `null` tant qu'aucun lancer n'a eu lieu dans ce tour. */
  value: number | null;
  kept: boolean;
  /** Faux après le troisième lancer, pendant le tour d'un autre, et pendant un sync. */
  interactive: boolean;
  /** Culbutage local, lancé au clic avant la réponse du serveur. */
  spinning: boolean;
  /** Numéro du jet mis en scène : sa variation déclenche la pose. */
  rollId: number;
  /** Vrai si ce dé a effectivement roulé au dernier jet. Un dé gardé ne bouge pas. */
  rolled: boolean;
  numerals: boolean;
  /** Teinte du liseré de garde : celle du siège du joueur. */
  keepInk: string;
  onToggle: (index: number) => void;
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
}: DieProps): JSX.Element {
  const position = index + 1;

  if (value === null) {
    return (
      <span className="die-btn" aria-hidden="true">
        <span className="die-ghost" />
      </span>
    );
  }

  // Un dé gardé garde sa clé d'un jet à l'autre : il ne rejoue rien, ce qui est
  // exactement ce que R23 promet au joueur — le dé qu'il a mis de côté est resté
  // où il était, et il n'a pas à revérifier sa valeur.
  const cubeKey = spinning ? 'tourne' : rolled ? `jet-${String(rollId)}` : 'garde';
  const mode = spinning ? 'tourne' : rolled ? 'culbute' : 'pose';

  const label = `dé ${String(value)}, position ${String(position)}, ${kept ? 'gardé' : 'à relancer'}`;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={kept}
      aria-label={label}
      disabled={!interactive}
      onClick={() => onToggle(index)}
      // Gardé, le dé se soulève sur place — il ne quitte ni son index ni son
      // rang dans le document (R23 : les positions ne bougent jamais).
      className={`die-btn${kept ? ' is-reserved' : ''}`}
      style={{ '--keep-ink': keepInk } as StyleWithVars}
    >
      <span className="die-slot" aria-hidden="true" />
      <span className="die-shadow" aria-hidden="true" />
      <span className="die-3d" aria-hidden="true">
        {/*
          Le rebond vit ici et la rotation dans le cube.
          
          Les deux ne peuvent pas partager une transformation : les images-clés
          de la culbute réécrivent `transform` en entier, et y glisser un saut
          obligerait à recalculer les rotations à chaque étape. Séparés, chacun
          garde sa courbe — la rotation freine, le corps rebondit.
        */}
        <span className={`die-tilt${mode === 'culbute' ? ' is-landing' : ''}`}>
          <Cube
            key={cubeKey}
            value={value}
            seed={rollId * 31 + index}
            numerals={numerals}
            mode={mode}
            delayMs={mode === 'culbute' ? index * TUMBLE_STAGGER_MS : 0}
          />
        </span>
      </span>
      <span className="die-pastille" aria-hidden="true">
        <Padlock />
      </span>
    </button>
  );
}

export const Die = memo(DieBase);
