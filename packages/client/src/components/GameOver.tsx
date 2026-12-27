/**
 * La fin de partie.
 *
 * Elle ne recouvre rien. Au Yams, le classement final ne se comprend qu'en
 * regardant les grilles : c'est là qu'on voit le Yams raté, le bonus décroché de
 * deux points, la chance sacrifiée au troisième tour. Un panneau plein écran qui
 * annonce un vainqueur et masque les treize lignes qui l'expliquent supprime la
 * seule conversation qui suit une partie. Le classement prend donc la place de
 * la scène de dés — qui n'a plus rien à montrer — et la grille reste dessous.
 *
 * La revanche est réservée à l'hôte, parce que le serveur en décide ainsi : un
 * bouton offert à tous expirerait au bout de huit secondes chez les autres.
 * Elle ramène la table au salon, où les variantes redeviennent modifiables.
 */

import { LienArcade } from '@tombp/arcade';
import { motion } from 'motion/react';
import { useState, type JSX } from 'react';

import { UPPER_BONUS_THRESHOLD, type GameView, type RoomView, type Sheet } from '@yamstom/engine';

import { seatOf, SPRING } from '../anim/tokens.js';
import { leaveTable, rematch } from '../lib/actions.js';
import {
  ARCADE_ID,
  loadRecord,
  loadSerie,
  saveRecord,
  saveSerie,
  type Serie,
} from '../lib/identity.js';
import { nameAtSeat, shownSheetOf, upperPace } from '../lib/store.js';
import { enumerate, totalsOfSheet, type ColumnTotals } from '../lib/table.js';

export interface GameOverProps {
  game: GameView;
  room: RoomView;
  shownSheets: readonly Sheet[];
  isHost: boolean;
}

/** Le classement final, tel qu'il est écrit à l'écran. */
export function classer(game: GameView, room: RoomView, shownSheets: readonly Sheet[]) {
  const winners = new Set(game.winners);

  return game.players
    .map((player) => {
      const sheet = shownSheetOf(shownSheets, player.seat);
      return {
        seat: player.seat,
        identity: seatOf(player.seat),
        name: nameAtSeat(room, player.seat),
        sheet,
        totals: totalsOfSheet(sheet, game.slots, game.options, player.extraYams),
        pace: upperPace(sheet),
        won: winners.has(player.seat),
      };
    })
    .sort((a, b) => b.totals.total - a.totals.total || a.seat - b.seat);
}

export function GameOver({ game, room, shownSheets, isHost }: GameOverProps): JSX.Element {
  const ranking = classer(game, room, shownSheets);

  /*
    La raison de revenir, calculée une fois par partie.

    Elle lit et écrit deux mémoires locales — le meilleur total vu sur cette
    machine, et la suite de victoires sur cette table. Calculée une seule fois,
    au montage : elle consulte un record qu'elle met à jour, et la recalculer
    changerait la phrase sous les yeux du lecteur. L'empreinte de la partie fait
    le reste — un remontage ne compte pas deux fois la même victoire.
  */
  const [raison] = useState(() => raisonDeRevenir(ranking, room.code));

  const shared = game.winners.length > 1;
  const names = game.winners.map((seat) => nameAtSeat(room, seat));
  const headline = shared
    ? `Victoire partagée : ${enumerate(names)}`
    : `${names[0] ?? '—'} l’emporte`;

  return (
    <motion.section
      initial={{ y: 14, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={SPRING.panel}
      aria-label="Fin de partie"
      className="card flex flex-col gap-3 p-4"
      style={{ boxShadow: 'inset 0 0 0 2px var(--or), var(--lift-2)' }}
    >
      <header className="flex flex-col gap-1.5">
        {/* Le retour à l'arcade en haut à gauche de l'écran de fin, comme dans
            les dix autres jeux : la partie finie, c'est le moment où l'on
            cherche la sortie, et il faut la trouver au même endroit partout. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <LienArcade id={ARCADE_ID} />
          <span
            className="text-[11px] font-bold tracking-[0.14em] uppercase"
            // L'or sur papier ne fait que 3,6:1 à onze pixels : l'encre moyenne
            // garde le ton du carnet et passe les 4,5:1.
            style={{ color: 'var(--ink-mid)' }}
          >
            Grille pleine · {game.turns} tours
          </span>
        </div>
        <h2 className="font-serif-carnet text-lg leading-tight font-bold">{headline}</h2>
      </header>

      <ol className="flex flex-col gap-1">
        {ranking.map((entry, rank) => (
          <li
            key={entry.seat}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5"
            style={{
              background: entry.won ? 'rgb(169 129 47 / 0.12)' : 'color-mix(in srgb, var(--paper-mine) 65%, transparent)',
              boxShadow: entry.won
                ? 'inset 0 0 0 1px rgb(169 129 47 / 0.5)'
                : 'inset 0 0 0 1px var(--rule)',
            }}
          >
            <span className="tnum w-4 text-xs font-bold" style={{ color: 'var(--ink-lo)' }}>
              {rank + 1}
            </span>
            <span
              className={`motif motif-${entry.identity.motif} grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold`}
              style={{ background: entry.identity.color, color: entry.identity.ink }}
            >
              <span className="relative z-(--z-mark)">{entry.identity.mark}</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm font-bold" style={{ color: entry.identity.shade }}>
                {entry.name}
              </span>
              <span className="tnum text-[10px]" style={{ color: 'var(--ink-lo)' }}>
                haut {entry.totals.upper}
                {entry.totals.bonus > 0 ? ` +${entry.totals.bonus}` : ''} · bas{' '}
                {entry.totals.lower}
                {entry.totals.extra > 0 ? ` · yams +${entry.totals.extra}` : ''}
              </span>
            </span>
            <span className="flex flex-col items-end">
              <span className="tnum text-base font-bold" style={{ color: entry.identity.shade }}>
                {entry.totals.total}
              </span>
              {/* Le total du vainqueur se ferme comme sur une feuille : deux
                  traits, tirés l'un après l'autre, jamais tout à fait droits. */}
              {entry.won && (
                <svg
                  className="total-souligne"
                  viewBox="0 0 60 8"
                  width="44"
                  height="6"
                  aria-hidden="true"
                >
                  <path
                    d="M1 2 C 20 0.5, 40 3, 59 1.5"
                    fill="none"
                    stroke="var(--or-lampe)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M1 6 C 20 4.5, 40 7, 59 5.5"
                    fill="none"
                    stroke="var(--or-lampe)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </span>
          </li>
        ))}
      </ol>

      {/* Sous le classement, une phrase de plus : ce que cette partie a eu de
          particulier, ou ce qui se joue à la prochaine. */}
      <p data-testid="anecdote-partie" className="text-xs" style={{ color: 'var(--ink-lo)' }}>
        {raison}
      </p>

      {game.options.departageEgalites && shared && (
        <p className="text-[11px]" style={{ color: 'var(--ink-lo)' }}>
          Le départage n’a pas suffi à séparer ces grilles.
        </p>
      )}

      {/*
        Les deux sorties de la table, au même endroit ; la troisième — l'arcade
        — est en tête de carte.

        Le retour à l'arcade flottait au bas de l'écran, à mi-hauteur du dernier
        bord : sur un téléphone il tombait **par-dessus « Revanche »**, et sur un
        écran de bureau par-dessus la ligne des totaux — c'est-à-dire sur les
        deux seules choses qu'on regarde à ce moment-là. Un lien qui quitte le
        site n'a rien à faire en travers du bouton qui relance la partie.
      */}
      <div className="flex flex-wrap items-stretch gap-2">
        {isHost ? (
          <button
            type="button"
            onClick={() => void rematch()}
            className="btn-ink flex-1 px-4 py-3 text-sm font-bold"
          >
            Revanche
          </button>
        ) : (
          <p className="flex-1 py-3 text-center text-sm" style={{ color: 'var(--ink-mid)' }}>
            L’hôte peut relancer une partie.
          </p>
        )}
        <button
          type="button"
          onClick={() => void leaveTable()}
          className="btn-quiet px-4 py-3 text-sm font-semibold"
        >
          Quitter
        </button>
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* Une raison de revenir                                               */
/* ------------------------------------------------------------------ */

interface Entree {
  name: string;
  sheet: Sheet;
  totals: ColumnTotals;
  won: boolean;
}

/**
 * Ce que cette partie a eu de particulier, en une phrase.
 *
 * Tout vient de ce que le moteur sait déjà : un Yams posé, un bonus manqué de
 * peu, un record de machine battu, une série qui court. Rien n'est inventé et
 * rien n'est demandé au serveur — les tables ne survivent pas à leur partie.
 */
export function raisonDeRevenir(ranking: readonly Entree[], code: string): string {
  const meilleur = ranking[0];
  if (meilleur === undefined) return 'Revanche ?';

  // L'empreinte : les totaux dans l'ordre. Deux parties successives sur la même
  // table ne la partagent pas, et un remontage du composant, si.
  const empreinte = ranking.map((entree) => String(entree.totals.total)).join('-');

  const record = loadRecord();
  if (meilleur.totals.total > record) {
    saveRecord(meilleur.totals.total);
    if (record > 0) {
      return `${String(meilleur.totals.total)} points : le meilleur total vu sur cet écran, devant ${String(record)}.`;
    }
  }

  const serie = compterSerie(code, meilleur.name, empreinte);
  if (serie >= 2) {
    return `${meilleur.name} gagne ${String(serie)} fois de suite sur cette table.`;
  }

  const yams = ranking.find((entree) => (entree.sheet.yams ?? 0) > 0 || entree.totals.extra > 0);
  if (yams !== undefined) return `Un Yams dans la partie, signé ${yams.name}.`;

  const deuxPoints = ranking
    .filter((entree) => entree.totals.bonus === 0)
    .sort((a, b) => a.totals.upper - b.totals.upper)
    .at(-1);
  if (deuxPoints !== undefined && deuxPoints.totals.upper >= UPPER_BONUS_THRESHOLD - 8) {
    const manque = UPPER_BONUS_THRESHOLD - deuxPoints.totals.upper;
    return `Bonus manqué de ${String(manque)} point${manque > 1 ? 's' : ''} par ${deuxPoints.name}.`;
  }

  const ecart = meilleur.totals.total - (ranking[1]?.totals.total ?? meilleur.totals.total);
  if (ranking.length > 1 && ecart <= 10) {
    return `${String(ecart)} point${ecart > 1 ? 's' : ''} d'écart : la revanche se joue là.`;
  }
  return 'Revanche ?';
}

/** La suite de victoires du même nom sur cette table, mise à jour au passage. */
function compterSerie(code: string, gagnant: string, empreinte: string): number {
  const precedente: Serie | null = loadSerie(code);
  if (precedente !== null && precedente.empreinte === empreinte) return precedente.suite;

  const suite = precedente !== null && precedente.nom === gagnant ? precedente.suite + 1 : 1;
  saveSerie(code, { nom: gagnant, suite, empreinte });
  return suite;
}
