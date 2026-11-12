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

import { motion } from 'motion/react';
import { useEffect, useRef, type JSX } from 'react';

import type { GameView, RoomView, Sheet, Slot } from '@yamstom/engine';

import { seatOf, SLOT_COPY, SPRING } from '../anim/tokens.js';
import { formatCountdown, URGENT_MS } from '../lib/clock.js';
import { nameAtSeat, playerAtSeat, shownSheetOf } from '../lib/store.js';
import { totalsOfSheet, turnClockPhrase, turnClockReason } from '../lib/table.js';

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

  // Reflète exactement la condition de gel côté serveur (rooms.ts:588) :
  // un humain manque et n'a pas encore été remplacé par un robot.
  const frozen = room.players.some(
    (entry) => entry.disconnectedUntil !== null && !entry.standIn,
  );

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
      <ul className="seat-strip flex gap-2 overflow-x-auto pb-1">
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
              className={`seat-card${active ? ' seat-card--active' : ''}${mine ? ' seat-card--mine' : ''}`}
              style={{
                ['--seat-color' as string]: identity.color,
                ['--seat-wash' as string]: identity.wash,
              }}
            >
              {/*
                La suspension : un halo unique qui **glisse** d'un siège à
                l'autre au passage de main, au lieu de s'allumer ici et de
                s'éteindre là. C'est le même objet — `layoutId` le dit à Motion
                — et c'est ce qui fait qu'on suit la main du regard sans qu'un
                voile vienne couper l'écran pour l'annoncer.
              */}
              {active && (
                <motion.span
                  layoutId="seat-halo"
                  className="seat-halo pointer-events-none absolute inset-0 rounded-xl"
                  style={{
                    boxShadow: `0 0 0 2px ${identity.color}, 0 0 24px -4px ${identity.color}`,
                  }}
                  transition={SPRING.panel}
                  aria-hidden="true"
                />
              )}
              <span
                className={`motif motif-${identity.motif} seat-mark grid shrink-0 place-items-center rounded-full font-bold`}
                style={{ background: identity.color, color: identity.ink }}
              >
                <span className="relative z-(--z-mark)">{identity.mark}</span>
              </span>

              <span className="flex min-w-0 flex-col leading-tight">
                <span className="flex items-center gap-1">
                  <span
                    className="seat-name min-w-0 max-w-[7rem] truncate font-bold"
                    style={{ color: identity.shade }}
                  >
                    {nameAtSeat(room, seat)}
                  </span>
                  {mine && (
                    <span className="seat-vous text-[10px]" style={{ color: 'var(--ink-lo)' }}>
                      (vous)
                    </span>
                  )}
                  {info?.isBot === true && <Tag className="seat-tag-robot">Robot</Tag>}
                  {info?.standIn === true && <Tag>Remplacé</Tag>}
                  {seat === game.first && game.turn === 1 && !game.over && <Tag className="seat-tag-robot">Ouvre</Tag>}
                  {info !== undefined && !info.connected && !info.isBot && <Tag>Absent</Tag>}
                </span>
                <span className="tnum seat-score" style={{ color: 'var(--ink-mid)' }}>
                  {totals.total}
                  <span className="seat-unit"> pt{totals.total > 1 ? 's' : ''}</span>
                </span>
              </span>

              {/*
                La minuterie, affichée dès qu'elle court et non plus dans les
                dix dernières secondes. Un compte à rebours qui n'apparaît qu'à
                la fin surprend au lieu d'avertir : on découvre qu'on était
                chronométré au moment où il est trop tard pour en tenir compte.
              */}
              {active && remaining !== null && (
                <span className={`seat-clock${urgent ? ' seat-clock--urgent' : ''}`}>
                  <span className="tnum seat-clock-value">{formatCountdown(remaining)}</span>
                </span>
              )}

              {active && remaining !== null && (
                <span aria-hidden="true" className="seat-gauge">
                  <span
                    className="seat-gauge-fill"
                    style={{
                      width: `${String(Math.round((1 - ratio) * 100))}%`,
                      background: urgent ? 'var(--crayon)' : identity.color,
                    }}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {/* Cette ligne est posée à même le tapis, hors de toute feuille : son
          encre est celle du tapis, pas celle du papier. */}
      <p
        className="flex flex-wrap items-baseline gap-x-2 text-[11px]"
        style={{ color: 'var(--ink-sur-tapis)' }}
      >
        <span className="tnum font-bold">
          Tour {game.turn} sur {game.turns}
        </span>
        {/*
          Trois raisons de n'avoir aucun compte à rebours, et il faut les
          distinguer : un robot qui joue — il n'a pas besoin qu'on le presse —
          une table gelée qui attend qu'un humain revienne, ou une table qui a
          choisi de ne jamais presser personne. Confondre « gelée » et
          « robot » fait croire qu'un remplaçant tient la place alors que la
          partie attend simplement une reconnexion.
        */}
        {remaining === null && !game.over && (
          <span>
            {turnClockPhrase(
              turnClockReason(playerAtSeat(room, game.current), frozen, game.options.tempsParTour),
            )}
          </span>
        )}
        {forcedSlot !== null && (
          <span className="font-bold" style={{ color: 'var(--or-lampe)' }}>
            Sans réponse, le tour sera inscrit d’office en {SLOT_COPY[forcedSlot].label.toLowerCase()}.
          </span>
        )}
      </p>
    </div>
  );
}

function Tag({ children, className = '' }: { children: string; className?: string }): JSX.Element {
  return (
    <span
      className={`rounded px-1 py-px text-[9px] font-bold tracking-[0.06em] uppercase ${className}`}
      style={{ color: 'var(--ink-lo)', border: '1px solid var(--rule)' }}
    >
      {children}
    </span>
  );
}
