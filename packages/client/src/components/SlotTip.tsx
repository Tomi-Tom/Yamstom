/**
 * L'explication d'une combinaison, au survol de son nom.
 *
 * Le Yams a treize cases et personne ne se rappelle le barème exact au moment
 * de choisir. Une phrase aide ; une phrase **plus cinq dés dessinés** se
 * comprend sans être lue. Les dés qui font la combinaison sont nets et posés
 * bien droit, les autres sont pâles et légèrement de travers : on voit trois
 * faces identiques mises en avant, et le brelan est expliqué avant que la
 * phrase ne soit finie.
 *
 * Trois choix méritent d'être dits.
 *
 * **Le score vient du moteur**, avec les options de la table. Une infobulle qui
 * annonce 23 quand la table compte à la française et paiera 15 est pire qu'une
 * absence d'infobulle : le joueur y croit.
 *
 * **Elle s'ouvre aussi au focus clavier**, pas seulement à la souris. C'est la
 * seule aide de l'écran, et la réserver à ceux qui ont une souris reviendrait à
 * la retirer à ceux qui en ont le plus besoin.
 *
 * **Elle est positionnée en `fixed`.** Le tableau des scores défile
 * horizontalement et rogne tout ce qui dépasse : une bulle en `absolute` serait
 * coupée par le premier bord venu.
 */

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type JSX } from 'react';

import type { RoomOptions, Slot } from '@yamstom/engine';

import { SLOT_COPY, slotRule } from '../anim/tokens.js';
import { counterExampleFor, exampleFor } from '../lib/examples.js';

/** Les points d'un dé, par face, sur une grille de trois par trois. */
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [
    [0, 0],
    [2, 2],
  ],
  3: [
    [0, 0],
    [1, 1],
    [2, 2],
  ],
  4: [
    [0, 0],
    [2, 0],
    [0, 2],
    [2, 2],
  ],
  5: [
    [0, 0],
    [2, 0],
    [1, 1],
    [0, 2],
    [2, 2],
  ],
  6: [
    [0, 0],
    [2, 0],
    [0, 1],
    [2, 1],
    [0, 2],
    [2, 2],
  ],
};

/**
 * Un dé de la taille d'un ongle.
 *
 * Dessiné à la main plutôt que réutilisé du plateau : le dé du jeu est un cube
 * en trois dimensions qui culbute, et il n'a rien à faire dans une explication.
 * Ici on veut un pictogramme, immobile et lisible à seize pixels.
 */
function MiniDie({ value, dim, tilt }: { value: number; dim: boolean; tilt: number }): JSX.Element {
  return (
    <span
      className="tip-die"
      data-dim={dim ? 'true' : undefined}
      style={{ transform: `rotate(${String(tilt)}deg)` }}
      aria-hidden="true"
    >
      <span className="tip-die-face">
        {(PIPS[value] ?? []).map(([x, y], index) => (
          <span
            key={index}
            className="tip-pip"
            style={{ gridColumn: x + 1, gridRow: y + 1 }}
          />
        ))}
      </span>
    </span>
  );
}

function Hand({ dice, keyPositions }: { dice: number[]; keyPositions: number[] }): JSX.Element {
  const kept = new Set(keyPositions);
  return (
    <span className="flex items-center gap-1">
      {dice.map((die, index) => (
        <MiniDie
          key={index}
          value={die}
          dim={!kept.has(index)}
          // Les dés hors combinaison sont posés de travers : ils ne comptent
          // pas, et l'œil le voit avant de lire quoi que ce soit.
          tilt={kept.has(index) ? 0 : index % 2 === 0 ? -7 : 6}
        />
      ))}
    </span>
  );
}

export interface SlotTipProps {
  slot: Slot;
  options: RoomOptions;
  /** Position d'ancrage à l'écran, telle que mesurée sur le nom survolé. */
  anchor: { x: number; y: number };
}

export function SlotTip({ slot, options, anchor }: SlotTipProps): JSX.Element {
  const copy = SLOT_COPY[slot];
  const example = exampleFor(slot, options);
  const miss = counterExampleFor(slot, options);

  // La bulle se replie vers la gauche quand elle n'a plus la place à droite :
  // sur un téléphone, l'ancre est presque au bord.
  const width = 268;
  const margin = 10;
  const flip = anchor.x + width + margin > window.innerWidth;
  const left = flip ? Math.max(margin, anchor.x - width - 14) : anchor.x + 14;
  const top = Math.min(Math.max(margin, anchor.y - 60), window.innerHeight - 200);

  return (
    <motion.div
      className="tip"
      role="tooltip"
      initial={{ opacity: 0, x: flip ? 6 : -6, scale: 0.97 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: flip ? 4 : -4, scale: 0.98 }}
      transition={{ duration: 0.14, ease: [0.2, 0.8, 0.3, 1] }}
      style={{ left, top, width }}
    >
      <p className="tip-title">{copy.label}</p>
      <p className="tip-rule">{slotRule(slot, options)}</p>

      <div className="tip-line">
        <Hand dice={example.dice} keyPositions={example.key} />
        <span className="tip-points tnum">
          {example.points}
          <span className="tip-unit"> pts</span>
        </span>
      </div>

      {miss !== null && (
        <div className="tip-line tip-line--miss">
          <Hand dice={miss.dice} keyPositions={[]} />
          <span className="tip-points tnum tip-points--zero">0</span>
        </div>
      )}
    </motion.div>
  );
}

/**
 * Le survol d'un nom de case, avec sa temporisation.
 *
 * Un délai à l'ouverture évite que la bulle clignote quand le regard traverse
 * la colonne des noms pour aller ailleurs. Aucun délai à la fermeture : une
 * bulle qui s'attarde recouvre ce qu'on voulait voir.
 */
export function useSlotTip(): {
  tip: { slot: Slot; anchor: { x: number; y: number } } | null;
  open: (slot: Slot, element: HTMLElement) => void;
  close: () => void;
} {
  const [tip, setTip] = useState<{ slot: Slot; anchor: { x: number; y: number } } | null>(null);
  const [pending, setPending] = useState<{ slot: Slot; anchor: { x: number; y: number } } | null>(
    null,
  );

  useEffect(() => {
    if (pending === null) return;
    const timer = setTimeout(() => setTip(pending), 130);
    return () => clearTimeout(timer);
  }, [pending]);

  return {
    tip,
    open: (slot, element) => {
      const box = element.getBoundingClientRect();
      setPending({ slot, anchor: { x: box.right, y: box.top } });
    },
    close: () => {
      setPending(null);
      setTip(null);
    },
  };
}

/** L'enveloppe qui monte et démonte la bulle avec son animation. */
export function SlotTipLayer({
  tip,
  options,
}: {
  tip: { slot: Slot; anchor: { x: number; y: number } } | null;
  options: RoomOptions;
}): JSX.Element {
  return (
    <AnimatePresence>
      {tip !== null && (
        <SlotTip key={tip.slot} slot={tip.slot} options={options} anchor={tip.anchor} />
      )}
    </AnimatePresence>
  );
}
