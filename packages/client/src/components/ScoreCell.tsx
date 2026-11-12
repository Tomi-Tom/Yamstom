/**
 * Une case de la grille.
 *
 * Elle a trois vies. Vide et sans main sur le tapis, elle ne dit rien. Vide dans
 * la colonne de celui qui joue, elle dit ce que sa main y rapporterait, en encre
 * pâle : c'est exactement le calcul qu'on fait autour d'une vraie table en
 * regardant tomber les dés du voisin — sur *sa* feuille, pas sur la sienne.
 * Remplie, elle porte un chiffre d'encre franche, et elle ne changera plus
 * jamais (R4).
 *
 * Ce qu'elle ne fait **jamais** : désigner la case la plus rentable. Afficher un
 * fait arithmétique vérifiable — « ici, cette main vaut 24 » — n'est pas jouer à
 * la place du joueur ; surligner la meilleure case l'est. La frontière tient
 * dans cette phrase, et elle passe entre les deux.
 *
 * Le barrage a droit à un traitement à part. Le moteur accepte un zéro
 * volontaire sans avertir (R40, R41) et la case est définitive : l'asymétrie
 * entre « j'inscris 24 » et « je sacrifie mon Yams » doit donc exister dans
 * l'interface, sinon elle n'existe nulle part. Un premier clic arme, un second
 * valide, Échap annule. Pas de modale : une boîte de dialogue déplace le regard,
 * casse le rythme, et se clique de toute façon sans être lue.
 */

import type { JSX } from 'react';

import type { Slot } from '@yamstom/engine';

import type { SeatIdentity } from '../anim/tokens.js';
import { cellTone, slotPhrase } from '../lib/table.js';

/**
 * Papier plein : une case collante doit être opaque, sinon elle laisse défiler
 * dessous. Les teintes vivent dans la feuille de style, pour que le thème
 * sombre les reprenne sans repasser par ici.
 */
const PAPER_MINE = 'var(--paper-mine)';
const PAPER_OTHER = 'var(--paper-other)';

/**
 * Le fond d'une case déjà remplie.
 *
 * C'est la distinction qui manquait le plus : entre un 24 inscrit et une case
 * vide, il n'y avait que la présence d'un chiffre, et il fallait lire la grille
 * case par case pour savoir où l'on en était. Un aplat léger suffit à faire
 * apparaître d'un coup d'œil ce qui est joué et ce qui reste à jouer — sur sa
 * propre colonne comme sur celle du voisin.
 */
const PAPER_DONE = 'var(--paper-done)';

/**
 * L'encre des aperçus : un gris chaud, celui du crayon de papier.
 *
 * Assez pâle pour qu'on ne la confonde jamais avec un chiffre inscrit — qui,
 * lui, porte la couleur du siège — assez sombre pour rester lisible. Un aperçu
 * illisible ne vaut pas mieux qu'un aperçu absent, et c'est la seule chose que
 * regarde le joueur pendant le tour des cinq autres.
 */
const PREVIEW_INK = 'var(--color-ink-500)';

/** Le bord d'un volet figé : deux pixels d'ombre, pas une falaise. */
export const PIN_SHADOW = '3px 0 7px -3px rgb(60 44 20 / 0.32)';

function wash(tint: string, base: string): string {
  return `linear-gradient(0deg, ${tint}, ${tint}), ${base}`;
}

export interface ScoreCellProps {
  slot: Slot;
  /** Ce que la grille affichée porte : `shownSheets`, jamais l'état serveur. */
  value: number | undefined;
  /**
   * Ce que la main courante rapporterait ici.
   *
   * Renseigné pour la seule colonne de celui qui a la main : ce sont ses dés et
   * ses cases libres. La grille s'en charge, la cellule n'a plus à trancher.
   */
  preview: number | undefined;
  /** Colonne du joueur local : la seule qui accepte un clic. */
  mine: boolean;
  /** Le moteur accepterait une inscription ici, maintenant. */
  writable: boolean;
  /** Cette case attend sa confirmation de barrage. */
  armed: boolean;
  /** L'affichage n'a pas rattrapé le serveur : on n'accepte rien. */
  frozen: boolean;
  /** Colonne épinglée au bord droit du tableau quand il défile. */
  pinned: boolean;
  /**
   * Le dernier lancer est passé : l'accent lumineux quitte les dés pour venir ici.
   *
   * Avant cela l'ouverture reste discrète — inscrire au premier lancer est
   * parfaitement légal, mais souligner treize cases dès le premier jet ferait
   * crier l'écran à un moment où il n'y a rien à décider.
   */
  strong: boolean;
  /** Clé d'animation de l'encre, `null` si cette case ne vient pas d'être écrite. */
  inkKey: number | null;
  identity: SeatIdentity;
  onActivate: (slot: Slot) => void;
}

export function ScoreCell({
  slot,
  value,
  preview,
  mine,
  writable,
  armed,
  frozen,
  pinned,
  strong,
  inkKey,
  identity,
  onActivate,
}: ScoreCellProps): JSX.Element {
  // L'aperçu n'est plus filtré ici : la grille ne le passe qu'à la colonne de
  // celui qui a la main. Le refiltrer sur `mine` le faisait disparaître dès que
  // le joueur actif était quelqu'un d'autre — c'est-à-dire la plupart du temps.
  const tone = cellTone(value, preview);
  const live = writable && !frozen;
  const name = slotPhrase(slot);

  const body =
    tone === 'ecrite' || tone === 'barree' ? (
      /*
        Le chiffre s'écrit de gauche à droite, comme un stylo le pose — et non
        en surgissant à l'échelle, ce qui est le geste d'une notification, pas
        celui d'une main. La clé fraîche relance le tracé ; sans elle — une case
        déjà remplie au chargement de la page — rien ne rejoue, parce que
        personne ne vient de l'écrire.
      */
      <span
        key={inkKey ?? 'pose'}
        className={`relative inline-block${inkKey === null ? '' : ' ink-write'}`}
      >
        <span
          className="tnum text-[15px] font-bold"
          style={{ color: tone === 'barree' ? 'var(--crayon)' : identity.shade }}
        >
          {value ?? 0}
        </span>
        {/*
          La rature est un trait de crayon, pas une bordure CSS. `line-through`
          donne un segment droit, épais et parfaitement centré, qui a l'air d'un
          barème imprimé — alors que barrer une case est un geste de dépit qu'on
          fait à la main, en dépassant des deux côtés.
        */}
        {tone === 'barree' && (
          <svg
            className="rature-svg pointer-events-none absolute top-1/2 -inset-x-[3px] h-3 w-[calc(100%+6px)] -translate-y-1/2"
            viewBox="0 0 100 12"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M1 8 C 30 3, 70 11, 99 5"
              fill="none"
              stroke="var(--crayon)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        )}
      </span>
    ) : tone === 'apercu' ? (
      /* L'italique, et la trame sous la case : l'aperçu doit se distinguer de
         l'écrit **sans la couleur**. En niveaux de gris — ou pour qui distingue
         mal un gris chaud d'un bleu marine — le chiffre pâle d'un aperçu et un
         chiffre inscrit se ressemblaient trait pour trait. */
      <span
        className="preview-ink tnum text-[15px] font-semibold italic"
        style={{ color: PREVIEW_INK }}
      >
        {preview ?? 0}
        <span className="sr-only"> en aperçu</span>
      </span>
    ) : tone === 'barrer' ? (
      <span
        className="preview-ink tnum text-[15px] font-semibold italic"
        style={{
          color: PREVIEW_INK,
          textDecoration: 'line-through',
          textDecorationThickness: '2px',
        }}
      >
        0<span className="sr-only"> en aperçu</span>
      </span>
    ) : (
      <span aria-hidden="true" style={{ color: 'var(--color-paper-400)' }}>
        ·
      </span>
    );

  const done = tone === 'ecrite' || tone === 'barree';
  /** La trame hachurée : le fond dit lui aussi « ceci n'est pas encore écrit ». */
  const hatched = tone === 'apercu' || tone === 'barrer';
  const base = done ? PAPER_DONE : mine ? PAPER_MINE : PAPER_OTHER;
  const surface = armed
    ? wash('rgb(180 52 42 / 0.14)', base)
    : live
      ? wash(strong ? 'rgb(36 64 111 / 0.1)' : 'rgb(36 64 111 / 0.035)', base)
      : base;

  const ring = armed
    ? 'inset 0 0 0 2px var(--crayon)'
    : live
      ? strong
        ? 'inset 0 0 0 2px rgb(36 64 111 / 0.55)'
        : 'inset 0 0 0 1px rgb(36 64 111 / 0.22)'
      : null;

  // Une colonne épinglée flotte au-dessus de celles qui glissent dessous : sans
  // cette ombre au bord, on croit à un tableau cassé plutôt qu'à un volet figé.
  const shadow = [ring, pinned ? PIN_SHADOW : null].filter((rule) => rule !== null).join(', ');

  const label = armed
    ? `Confirmer : barrer ${name}, 0 point`
    : tone === 'barrer'
      ? `Barrer ${name}, 0 point`
      : `Inscrire ${String(preview ?? 0)} dans ${name}`;

  const content = (
    <span className="flex flex-col items-center justify-center leading-none">
      {body}
      {armed && (
        <span
          className="mt-0.5 text-[8px] font-bold tracking-[0.08em] uppercase"
          style={{ color: 'var(--crayon)' }}
        >
          Confirmer
        </span>
      )}
    </span>
  );

  return (
    <td
      className={`border-b p-0 text-center${pinned ? ' sticky left-[7.5rem] right-0 z-(--z-gridSticky)' : ''}`}
      style={{
        borderColor: 'var(--rule)',
        background: surface,
        boxShadow: shadow === '' ? undefined : shadow,
        // Une colonne de score ne descend pas sous trois chiffres et demi : en
        // dessous, le tableau se comprime au lieu de défiler, et les en-têtes
        // collants ne servent plus à rien.
        minWidth: '3.25rem',
      }}
    >
      {live ? (
        <button
          type="button"
          onClick={() => onActivate(slot)}
          aria-label={label}
          // Repère lu par l'annulation au clic : sans lui, le clic de
          // confirmation s'annulerait lui-même avant d'être traité.
          data-armed={armed ? 'true' : undefined}
          className={`grid h-11 w-full min-w-[3.25rem] place-items-center${
            hatched ? ' cell-hatched' : ''
          }`}
        >
          {content}
        </button>
      ) : (
        <span
          className={`grid h-11 w-full min-w-[3.25rem] place-items-center${
            hatched ? ' cell-hatched' : ''
          }`}
        >
          {content}
        </span>
      )}
    </td>
  );
}
