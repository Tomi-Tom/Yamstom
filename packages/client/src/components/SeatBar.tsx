/**
 * Qui est à table, qui a la main, et combien de temps il lui reste.
 *
 * La minuterie est **par décision, pas par tour** : le serveur la réarme après
 * chaque lancer, si bien qu'un joueur qui réfléchit à sa garde ne dépense pas le
 * temps de son inscription. Elle n'est pas non plus punitive — à l'expiration le
 * tour est joué, pas perdu (R151, R153).
 *
 * Sous trois secondes, elle cesse d'être une décoration et devient une
 * information de jeu : on annonce la case que le moteur remplirait d'office.
 * `bestSlotFor` est déterministe et public ; la cacher jusqu'à l'expiration
 * ferait découvrir au joueur une case remplie sans qu'il comprenne laquelle ni
 * pourquoi. On ne l'annonce qu'à celui dont c'est le tour, et qu'à la toute fin :
 * l'afficher plus tôt reviendrait à désigner un coup, ce que cet écran s'interdit.
 *
 * Les six sièges portent trois clés d'identité ensemble — teinte, initiale,
 * motif. Une couleur seule est un siège invisible pour une partie des joueurs.
 */

import { useEffect, useRef, type JSX } from 'react';

import type { GameView, RoomView, Sheet, Slot } from '@yamstom/engine';

import { seatOf, SLOT_COPY } from '../anim/tokens.js';
import { formatCountdown, URGENT_MS } from '../lib/clock.js';
import { nameAtSeat, playerAtSeat, shownSheetOf } from '../lib/store.js';
import { totalsOfSheet } from './ScoreGrid.js';

export interface SeatBarProps {
  room: RoomView;
  game: GameView;
  shownSheets: readonly Sheet[];
  /** Millisecondes restantes au siège actif, ou `null` s'il n'a pas de minuterie. */
  remaining: number | null;
  /** Part écoulée de la minuterie, entre 0 et 1. */
  ratio: number;
  /** La case du tour d'office, déjà filtrée par la table : `null` la plupart du temps. */
  forcedSlot: Slot | null;
}

export function SeatBar({
  room,
  game,
  shownSheets,
  remaining,
  ratio,
  forcedSlot,
}: SeatBarProps): JSX.Element {
  const urgent = remaining !== null && remaining <= URGENT_MS;

  /**
   * La bande suit la main.
   *
   * À six joueurs sur un téléphone, les six cartes ne tiennent pas : la bande
   * défile. Sans cela, le siège actif — celui qui porte la minuterie, donc le
   * seul qu'on ait besoin de voir — sortait de l'écran dès le troisième joueur,
   * et rien n'indiquait qu'il fallait faire glisser la bande pour le retrouver.
   */
  const activeRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [game.current, game.over]);

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {game.players.map((player) => {
          const seat = player.seat;
          const identity = seatOf(seat);
          const info = playerAtSeat(room, seat);
          const active = seat === game.current && !game.over;
          const mine = seat === game.seat;
          const totals = totalsOfSheet(
            shownSheetOf(shownSheets, seat),
            game.slots,
            game.options,
            player.extraYams,
          );

          return (
            <li
              key={seat}
              ref={active ? activeRef : undefined}
              className="card relative flex shrink-0 items-center gap-2 overflow-hidden px-2.5 py-1.5"
              style={{
                background: active ? identity.wash : 'rgb(255 253 247 / 0.6)',
                boxShadow: active
                  ? `inset 0 0 0 2px ${identity.color}`
                  : 'inset 0 0 0 1px var(--rule)',
                opacity: active || mine ? 1 : 0.82,
              }}
            >
              <span
                className={`motif motif-${identity.motif} grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold`}
                style={{ background: identity.color, color: identity.ink }}
              >
                <span className="relative z-10">{identity.mark}</span>
              </span>

              <span className="flex flex-col leading-tight">
                <span className="flex items-center gap-1">
                  <span
                    className="max-w-[7rem] truncate text-xs font-bold"
                    style={{ color: identity.shade }}
                  >
                    {nameAtSeat(room, seat)}
                  </span>
                  {mine && (
                    <span className="text-[10px]" style={{ color: 'var(--ink-lo)' }}>
                      (vous)
                    </span>
                  )}
                  {info?.isBot === true && <Tag>Robot</Tag>}
                  {info?.standIn === true && <Tag>Remplacé</Tag>}
                  {info !== undefined && !info.connected && !info.isBot && <Tag>Absent</Tag>}
                </span>
                <span className="tnum text-[11px] font-bold" style={{ color: 'var(--ink-mid)' }}>
                  {totals.total} pt{totals.total > 1 ? 's' : ''}
                </span>
              </span>

              {/* La minuterie du seul siège qui a quelque chose à décider. */}
              {active && remaining !== null && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-1"
                  style={{ background: 'rgb(60 44 20 / 0.1)' }}
                >
                  <span
                    className="block h-full"
                    style={{
                      width: `${String(Math.round((1 - ratio) * 100))}%`,
                      background: urgent ? 'var(--crayon)' : identity.color,
                      transition: 'width 240ms linear',
                    }}
                  />
                </span>
              )}

              {active && remaining !== null && remaining <= 10_000 && (
                <span
                  className="tnum ml-1 shrink-0 text-xs font-bold"
                  style={{ color: urgent ? 'var(--crayon)' : 'var(--ink-mid)' }}
                >
                  {formatCountdown(remaining)}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <p className="flex flex-wrap items-baseline gap-x-2 text-[11px]" style={{ color: 'var(--ink-lo)' }}>
        <span className="tnum font-bold">
          Tour {game.turn} sur {game.turns}
        </span>
        {remaining === null && !game.over && <span>le robot joue, pas de minuterie</span>}
        {forcedSlot !== null && (
          <span className="font-bold" style={{ color: 'var(--crayon)' }}>
            Sans réponse, le tour sera inscrit d’office en {SLOT_COPY[forcedSlot].label.toLowerCase()}.
          </span>
        )}
      </p>
    </div>
  );
}

function Tag({ children }: { children: string }): JSX.Element {
  return (
    <span
      className="rounded px-1 py-px text-[9px] font-bold tracking-[0.06em] uppercase"
      style={{ color: 'var(--ink-lo)', border: '1px solid var(--rule)' }}
    >
      {children}
    </span>
  );
}
