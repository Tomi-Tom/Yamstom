/**
 * La grille : un vrai tableau HTML, et rien d'autre.
 *
 * Ce n'est pas un détail d'implémentation, c'est la seule façon d'obtenir qu'un
 * lecteur d'écran annonce « Carré, Marie, 24 » quand on entre dans une case. Une
 * grille faite de `div` en flex ne le fera jamais, quel que soit le nombre
 * d'attributs qu'on lui ajoute : c'est l'association `th scope="row"` /
 * `th scope="col"` que les lecteurs exploitent, et elle n'existe que dans un
 * tableau.
 *
 * Deux conséquences qu'on assume :
 *
 * — **Les cases sont en lignes, les joueurs en colonnes**, toujours, dans
 *   l'ordre canonique (R30) et l'ordre des sièges. Jamais transposée, jamais
 *   retriée par score. Une grille qui bouge n'est plus une grille : le joueur
 *   qui cherche son brelan le cherche à la même hauteur du premier au dernier
 *   tour, et c'est ce qui permet de la lire du coin de l'œil.
 *
 * — **Les colonnes sont triées par `.seat`**, pas par position dans
 *   `room.players`. Le serveur renumérote les sièges sans réordonner le tableau
 *   des joueurs ; se fier à l'ordre du tableau ferait un jour glisser toute une
 *   colonne d'un joueur à l'autre. On passe donc par `game.players`, qui est
 *   indexé par siège.
 *
 * Les valeurs viennent de `shownSheets` et jamais de l'état serveur : la file
 * d'affichage écrit case par case, et un total qui saurait déjà tout avant que
 * l'encre ne coule trahirait le résultat.
 */

import { useEffect, useRef, useState, type JSX } from 'react';

import type { GameView, RoomView, Sheet, Slot } from '@yamstom/engine';

import {
  lowerOf,
  prefersReducedMotion,
  seatOf,
  SLOT_COPY,
  TOTAL_ROLL_MS,
  upperOf,
} from '../anim/tokens.js';
import { nameAtSeat, shownSheetOf } from '../lib/store.js';
import { totalsOfSheet, type ColumnTotals } from '../lib/table.js';
import { PIN_SHADOW, ScoreCell } from './ScoreCell.js';
import { SlotTipLayer, useSlotTip } from './SlotTip.js';

/* ------------------------------------------------------------------ */
/* Le total qui roule                                                  */
/* ------------------------------------------------------------------ */

/**
 * Un total qui rejoint sa nouvelle valeur au lieu de sauter dessus.
 *
 * Trois cents millisecondes : assez pour que l'œil suive le chiffre et
 * comprenne *de combien* il a bougé, pas assez pour qu'on l'attende. C'est la
 * seule information de la grille qui gagne à être racontée plutôt que posée.
 */
function RollingTotal({ value }: { value: number }): JSX.Element {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    if (start === value || prefersReducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const ratio = Math.min(1, (now - t0) / TOTAL_ROLL_MS);
      const eased = 1 - (1 - ratio) ** 3;
      setShown(Math.round(start + (value - start) * eased));
      if (ratio < 1) frame = requestAnimationFrame(step);
      else from.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{shown}</>;
}

/* ------------------------------------------------------------------ */
/* La grille                                                           */
/* ------------------------------------------------------------------ */

export interface ScoreGridProps {
  game: GameView;
  room: RoomView;
  /** Colonnes à dessiner, déjà triées par siège. */
  seats: readonly number[];
  shownSheets: readonly Sheet[];
  /** Case armée pour un barrage, en attente de son second clic. */
  armed: Slot | null;
  /** L'affichage n'a pas rattrapé le serveur. */
  frozen: boolean;
  /**
   * Les dés roulent encore : l'aperçu attend qu'ils se posent.
   *
   * Il arrivait avec le jet, et affichait « 50 » en Yams pendant que les dés
   * tournaient : le seul suspense du jeu était tué, et l'œil lisait la grille
   * au lieu des dés (audit des règles, P2).
   */
  hidePreview?: boolean;
  /** La case que la file vient d'écrire, pour l'animation d'encre. */
  inked: { seat: number; slot: Slot; id: number } | null;
  /** La ligne à faire briller pendant qu'un évènement est fêté. `null` le reste du temps. */
  celebratingSlot: Slot | null;
  /** Épingler ma colonne au bord droit : seulement quand le tableau peut défiler. */
  pinMine: boolean;
  /**
   * Le tableau est le seul objet qui défile de l'écran.
   *
   * La page entière ne défile plus : la scène de dés est amarrée — en bas dans
   * la zone du pouce, à côté quand la largeur abonde — et c'est la grille qui
   * glisse, sous ses en-têtes collants. On évite ainsi ce que le commentaire
   * d'origine redoutait à juste titre — un cadre qui défile *à l'intérieur*
   * d'une page qui défile — en supprimant le second défilement plutôt que le
   * premier.
   *
   * Amarrée, la grille ne porte plus le défilement elle-même : c'est la table
   * qui l'enveloppe dans le cadre qui glisse, pour que la jauge des 63 et le
   * résumé des adversaires glissent avec elle plutôt que de rester en marge.
   */
  docked: boolean;
  onActivate: (slot: Slot) => void;
}

/**
 * Largeur figée de la colonne des noms de case.
 *
 * Elle est fixe pour une raison précise : ma colonne s'épingle juste après elle
 * quand le tableau défile, et un décalage exprimé en pixels a besoin d'une
 * référence qui ne bouge pas d'une ligne à l'autre. `7.5rem` tient « Grande
 * suite » sans césure à toutes les tailles de texte raisonnables.
 */
const NAME_WIDTH = '7.5rem';

const NAME_COL = 'sticky left-0 z-(--z-gridSticky)';
const HEAD_ROW = 'sticky top-0';

export function ScoreGrid({
  game,
  room,
  seats,
  shownSheets,
  armed,
  frozen,
  hidePreview = false,
  inked,
  celebratingSlot,
  pinMine,
  docked,
  onActivate,
}: ScoreGridProps): JSX.Element {
  const tip = useSlotTip();
  const upper = upperOf(game.slots);
  const lower = lowerOf(game.slots);
  const writable = new Set(game.writable);

  const columns = seats.map((seat) => {
    const sheet = shownSheetOf(shownSheets, seat);
    const player = game.players[seat];
    return {
      seat,
      sheet,
      // Ce qui est déjà posé, y compris les zéros : une case barrée est jouée.
      filled: game.slots.filter((slot) => sheet[slot] !== undefined).length,
      mine: seat === game.seat,
      identity: seatOf(seat),
      name: nameAtSeat(room, seat),
      totals: totalsOfSheet(sheet, game.slots, game.options, player?.extraYams ?? 0),
    };
  });

  const renderRow = (slot: Slot) => {
    const copy = SLOT_COPY[slot];
    const celebrated = celebratingSlot === slot;
    return (
      <tr key={slot} className="row-slot">
        <th
          scope="row"
          className={`${NAME_COL} border-b py-0 pr-2 pl-3 text-left text-[13px] font-semibold whitespace-nowrap${
            celebrated ? ' row-celebre' : ''
          }`}
          style={{
            borderColor: 'var(--rule)',
            background: 'var(--paper-other)',
            color: 'var(--ink-hi)',
            width: NAME_WIDTH,
            minWidth: NAME_WIDTH,
          }}
        >
          {/*
            Le nom est un bouton, pas un simple texte : l'explication doit
            s'ouvrir au clavier autant qu'à la souris. C'est la seule aide de
            l'écran, et la réserver à ceux qui ont une souris reviendrait à la
            retirer à ceux qui en ont le plus besoin.
          */}
          <button
            type="button"
            className="slot-name"
            onClick={tip.coarse ? (event) => tip.toggle(slot, event.currentTarget) : undefined}
            onMouseEnter={tip.coarse ? undefined : (event) => tip.open(slot, event.currentTarget)}
            onMouseLeave={tip.coarse ? undefined : tip.close}
            onFocus={tip.coarse ? undefined : (event) => tip.open(slot, event.currentTarget)}
            onBlur={tip.coarse ? undefined : tip.close}
            aria-expanded={tip.coarse ? tip.tip?.slot === slot : undefined}
            aria-describedby={tip.tip?.slot === slot ? 'slot-tip' : undefined}
          >
            {copy.label}
            <span className="slot-help" aria-hidden="true">?</span>
          </button>
        </th>
        {columns.map((column) => (
          <ScoreCell
            key={column.seat}
            slot={slot}
            value={column.sheet[slot]}
            // L'aperçu se lit dans la colonne de celui qui a la main, jamais
            // dans la mienne : ce sont ses dés et ses cases libres.
            preview={column.seat === game.previewSeat && !hidePreview ? game.preview[slot] : undefined}
            mine={column.mine}
            writable={column.mine && game.myTurn && writable.has(slot)}
            armed={column.mine && armed === slot}
            frozen={frozen}
            pinned={pinMine && column.mine}
            strong={game.rollsLeft === 0}
            inkKey={
              inked !== null && inked.seat === column.seat && inked.slot === slot ? inked.id : null
            }
            identity={column.identity}
            onActivate={onActivate}
          />
        ))}
      </tr>
    );
  };

  const renderSum = (
    label: string,
    pick: (totals: ColumnTotals) => number,
    tone: 'discret' | 'fort',
    detail?: string,
  ) => (
    <tr key={label} className="sum-row">
      <th
        scope="row"
        className={`${NAME_COL} py-1.5 pr-2 pl-3 text-left whitespace-nowrap`}
        style={{
          background: 'var(--paper-other)',
          borderTop: tone === 'fort' ? '2px solid var(--rule-strong)' : '1px solid var(--rule-firm)',
          borderBottom: '1px solid var(--rule)',
          width: NAME_WIDTH,
          minWidth: NAME_WIDTH,
        }}
      >
        <span
          className={
            tone === 'fort' ? 'font-serif-carnet text-[13px] font-bold' : 'text-[11px] font-bold'
          }
          style={{ color: tone === 'fort' ? 'var(--ink-hi)' : 'var(--ink-mid)' }}
        >
          {label}
        </span>
        {detail !== undefined && (
          <span className="ml-1.5 text-[10px]" style={{ color: 'var(--ink-lo)' }}>
            {` ${detail}`}
          </span>
        )}
      </th>
      {columns.map((column) => (
        <td
          key={column.seat}
          className={`text-center${pinMine && column.mine ? ' sticky left-[7.5rem] right-0 z-(--z-gridSticky)' : ''}`}
          style={{
            background: column.mine ? 'var(--paper-mine)' : 'var(--paper-other)',
            boxShadow: pinMine && column.mine ? PIN_SHADOW : undefined,
            borderTop:
              tone === 'fort' ? '2px solid var(--rule-strong)' : '1px solid var(--rule-firm)',
            borderBottom: '1px solid var(--rule)',
          }}
        >
          <span
            /* Le chiffre reste en Outfit : le serif du carnet est un caractère
               de titre, sans chasse tabulaire garantie, et les totaux d'une
               grille doivent s'aligner d'une colonne à l'autre et ne pas
               frémir sous le compteur qui roule. Le serif signe le mot
               « Total » ; l'arithmétique garde ses chiffres tabulaires. */
            className={tone === 'fort' ? 'tnum text-base font-bold' : 'tnum text-xs font-bold'}
            style={{ color: tone === 'fort' ? column.identity.shade : 'var(--ink-mid)' }}
          >
            {tone === 'fort' ? <RollingTotal value={pick(column.totals)} /> : pick(column.totals)}
          </span>
        </td>
      ))}
    </tr>
  );

  return (
    /*
      La grille défile sous ses en-têtes collants, ce qui garde le nom de case
      et ma colonne sous les yeux.

      Amarrée — c'est-à-dire partout sauf sur les écrans à la fois étroits et
      bas — elle ne se borne plus elle-même : elle prend exactement la place que
      la colonne lui laisse, et c'est la table qui porte le défilement. Elle
      était bornée par `min(78vh, 46rem)`, une hauteur écrite d'avance qui
      coupait la première ligne sur un écran où tout tenait.
    */
    <div className={docked ? '' : 'overflow-x-auto'}>
      {/*
        Colonnes de largeur fixe : `table-layout: fixed` et un `colgroup` où
        chaque joueur a la même part. En disposition automatique, la colonne de
        celui qui joue s'élargissait (116 → 270 px à quatre) et toute la grille
        sautait à chaque passage de main (audit de la table, § 2.2).
      */}
      <table
        className="score-table w-full table-fixed border-collapse text-sm"
        style={{ minWidth: `calc(${NAME_WIDTH} + ${String(columns.length)} * 3.25rem)` }}
      >
        <colgroup>
          <col style={{ width: NAME_WIDTH }} />
          {columns.map((column) => (
            <col key={column.seat} />
          ))}
        </colgroup>
        <caption className="sr-only">
          Grille de score : les treize cases en lignes, les joueurs en colonnes, dans
          l’ordre des sièges. Les cases vides de votre colonne portent ce que la main
          courante y rapporterait.
        </caption>

        <thead>
          <tr>
            <th
              scope="col"
              className={`${HEAD_ROW} ${NAME_COL} z-(--z-gridCorner) border-b py-2 pr-2 pl-3 text-left text-[11px] font-bold tracking-[0.1em] uppercase`}
              style={{
                borderColor: 'var(--rule-firm)',
                background: 'var(--paper-other)',
                color: 'var(--ink-lo)',
                width: NAME_WIDTH,
                minWidth: NAME_WIDTH,
              }}
            >
              Case
            </th>
            {columns.map((column) => {
              const active = column.seat === game.current && !game.over;
              return (
                <th
                  key={column.seat}
                  scope="col"
                  className={`${HEAD_ROW} border-b px-1 py-1.5${pinMine && column.mine ? ' sticky left-[7.5rem] right-0 z-(--z-gridCorner)' : ' z-(--z-gridHead)'}`}
                  style={{
                    borderColor: 'var(--rule-firm)',
                    background: column.mine ? 'var(--paper-mine)' : 'var(--paper-other)',
                    boxShadow: [
                      active ? `inset 0 -3px 0 ${column.identity.color}` : null,
                      pinMine && column.mine ? PIN_SHADOW : null,
                    ]
                      .filter((rule) => rule !== null)
                      .join(', '),
                  }}
                >
                  <span className="col-head flex min-w-0 flex-col items-center gap-0.5">
                    <span
                      className={`motif motif-${column.identity.motif} grid size-6 place-items-center rounded-full text-[10px] font-bold`}
                      style={{
                        background: column.identity.color,
                        color: column.identity.ink,
                        outline: column.mine ? '2px solid var(--ink-hi)' : undefined,
                        outlineOffset: '1px',
                      }}
                    >
                      <span className="relative z-(--z-mark)">{column.identity.mark}</span>
                    </span>
                    <span
                      className="max-w-full truncate text-[11px] font-bold"
                      style={{ color: column.identity.shade }}
                    >
                      {column.name}
                    </span>
                    {/*
                      La grille fantôme se nomme, et une seule fois : sous la
                      colonne de celui qui a la main. Les chiffres pâles qui la
                      remplissent n'étaient expliqués nulle part — on les
                      prenait pour des scores, ou pour un conseil. C'est ni
                      l'un ni l'autre : c'est ce que cette main-là donnerait.
                    */}
                    {/* La ligne est réservée dans toutes les colonnes : sans
                        quoi l'en-tête gagnait une ligne chez celui qui joue, et
                        toute la grille descendait d'un cran à chaque tour. */}
                    <span
                      className="max-w-full truncate text-center text-[10px] leading-tight"
                      style={{
                        color: 'var(--ink-lo)',
                        visibility:
                          column.seat === game.previewSeat && !game.over ? 'visible' : 'hidden',
                      }}
                      aria-hidden={column.seat === game.previewSeat && !game.over ? undefined : true}
                    >
                      ce que sa main donnerait
                    </span>
                    {/*
                      L'avancement de la colonne, en clair. Compter les cases
                      pleines à l'œil sur treize lignes est le genre de calcul
                      qu'on refait dix fois par partie sans jamais en être sûr.
                    */}
                    <span className="col-progress" title={`${String(column.filled)} cases remplies sur ${String(game.slots.length)}`}>
                      <span className="col-progress-bar" aria-hidden="true">
                        <span
                          className="col-progress-fill"
                          style={{
                            width: `${String((column.filled / Math.max(1, game.slots.length)) * 100)}%`,
                            background: column.identity.color,
                          }}
                        />
                      </span>
                      <span className="tnum col-progress-text">
                        {column.filled}
                        <span aria-hidden="true">/</span>
                        <span className="sr-only"> sur </span>
                        {game.slots.length}
                      </span>
                    </span>
                    {column.mine && <span className="sr-only">votre colonne</span>}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {upper.map(renderRow)}
          {renderSum('Partie haute', (totals) => totals.upper, 'discret')}
          {game.options.bonusSuperieur &&
            renderSum('Bonus', (totals) => totals.bonus, 'discret', '63 → +35')}
          {lower.map(renderRow)}
          {game.options.yamsJoker &&
            renderSum('Yams en plus', (totals) => totals.extra, 'discret', '+100 chacun')}
          {renderSum('Total', (totals) => totals.total, 'fort')}
        </tbody>
      </table>

      {/* La bulle vit hors du tableau : posée dedans, le défilement horizontal
          la rognerait au premier bord venu. */}
      <SlotTipLayer tip={tip.tip} options={game.options} />
    </div>
  );
}
