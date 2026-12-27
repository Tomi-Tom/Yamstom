/** La fin au téléphone : le bon de livraison, et ce qu'on fait ensuite sous le pouce. */

import { LienArcade } from '@tombp/arcade';
import { useState, type CSSProperties, type JSX } from 'react';

import type { GameView, RoomView, Sheet } from '@yamstom/engine';

import { classer, raisonDeRevenir } from '../components/GameOver.js';
import { leaveTable, rejouerIci, rematch } from '../lib/actions.js';
import { ARCADE_ID } from '../lib/identity.js';
import { nameAtSeat, useStore } from '../lib/store.js';
import { enumerate } from '../lib/table.js';
import { fermerIci } from '../local/index.js';
import { vibrer } from './telephone.js';

export function Fin({
  game,
  room,
  shownSheets,
  isHost,
  onFiches,
}: {
  game: GameView;
  room: RoomView;
  shownSheets: readonly Sheet[];
  isHost: boolean;
  onFiches: () => void;
}): JSX.Element {
  const local = useStore((s) => s.local);
  const rang = classer(game, room, shownSheets);
  // Calculée une fois : elle lit un record qu'elle met à jour.
  const [raison] = useState(() => raisonDeRevenir(rang, room.code));
  const noms = game.winners.map((seat) => nameAtSeat(room, seat));

  return (
    <section className="yp-fin" aria-label="Fin de partie, le bon de livraison">
      <header>
        <LienArcade id={ARCADE_ID} />
        <span>Bon de livraison</span>
      </header>
      <h2>{noms.length > 1 ? `Victoire partagée : ${enumerate(noms)}` : `${noms[0] ?? '—'} l’emporte`}</h2>
      <ol>
        {rang.map((ligne, i) => (
          <li key={ligne.seat} data-gagne={ligne.won ? 'oui' : 'non'} style={{ '--siege': ligne.identity.color, '--siege-mot': ligne.identity.shade } as CSSProperties}>
            <span className="yp-fin-rang">{i + 1}</span>
            <span className="yp-fin-nom">
              {ligne.name}
              <small>
                haut {ligne.totals.upper}
                {ligne.totals.bonus > 0 ? ` + ${String(ligne.totals.bonus)}` : ''}, bas {ligne.totals.lower}
                {ligne.totals.extra > 0 ? `, yams + ${String(ligne.totals.extra)}` : ''}
              </small>
            </span>
            <b>{ligne.totals.total}</b>
          </li>
        ))}
      </ol>
      {/* « Revanche ? » se dit déjà sur le bouton. */}
      {raison !== 'Revanche ?' && <p data-testid="anecdote-partie">{raison}</p>}
      <footer>
        {local || isHost ? (
          <button
            type="button"
            className="yp-depart"
            onClick={() => {
              vibrer(16);
              void (local ? rejouerIci() : rematch());
            }}
          >
            Revanche
          </button>
        ) : (
          <p>L’hôte peut relancer une partie.</p>
        )}
        <div>
          <button type="button" className="yp-bouton yp-bouton--papier" onClick={onFiches}>
            Les fiches
          </button>
          {local && (
            <button type="button" className="yp-bouton yp-bouton--papier" onClick={fermerIci}>
              Joueurs
            </button>
          )}
          <button type="button" className="yp-bouton yp-bouton--papier" onClick={() => void leaveTable()}>
            Quitter
          </button>
        </div>
      </footer>
    </section>
  );
}
