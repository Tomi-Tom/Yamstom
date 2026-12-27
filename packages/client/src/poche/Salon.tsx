/** Le salon au téléphone : la plaque et son code, la feuille d'inscription, le bon, le départ sous le pouce. */

import { LienArcade } from '@tombp/arcade';
import { useState, type CSSProperties, type JSX } from 'react';

import type { RoomView } from '@yamstom/engine';

import { seatOf } from '../anim/tokens.js';
import { addBot, leaveTable, removeBot, startGame, updateOptions } from '../lib/actions.js';
import { ARCADE_ID } from '../lib/identity.js';
import { invitationLink } from '../lib/router.js';
import { useStore } from '../lib/store.js';
import { Bon } from './Bon.js';
import { Fond } from './Fond.js';
import { vibrer } from './telephone.js';
import './poche.css';

export function Salon({
  room,
  isHost,
  playerId,
  canStart,
  resume,
  onCopy,
}: {
  room: RoomView;
  isHost: boolean;
  playerId: string | null;
  canStart: boolean;
  resume: string;
  onCopy: () => Promise<void>;
}): JSX.Element {
  const connected = useStore((s) => s.connected);
  const [part, setPart] = useState(false);
  const assis = [...room.players].sort((a, b) => a.seat - b.seat);
  const libres = room.maxPlayers - assis.length;

  /** Le partage du téléphone d'abord ; sinon, le lien se copie. */
  const inviter = async () => {
    vibrer(10);
    if (typeof navigator.share !== 'function') return onCopy();
    try {
      await navigator.share({ title: 'Yamstom', text: `Un Yams, table ${room.code}`, url: invitationLink(room.code, location.origin) });
    } catch (erreur) {
      if (!(erreur instanceof DOMException && erreur.name === 'AbortError')) await onCopy();
    }
  };

  return (
    <main className="yp yp-salon">
      <Fond />
      <header className="yp-tete">
        <button type="button" className="yp-bouton yp-bouton--papier" onClick={() => void leaveTable()}>
          Quitter
        </button>
        {connected ? (
          <LienArcade id={ARCADE_ID} />
        ) : (
          <p className="yp-coupure" role="status">
            Liaison perdue, on réessaie…
          </p>
        )}
      </header>

      <button type="button" className="yp-plaque" onClick={() => void inviter()} aria-label={`Inviter : code ${room.code.split('').join(' ')}`}>
        <span className="yp-plaque-code">{room.code}</span>
        <span>
          <b>Inviter</b>
          <small>envoyez le lien, ou dictez le code</small>
        </span>
      </button>

      <ul className="yp-inscrits">
        {assis.map((joueur) => {
          const id = seatOf(joueur.seat);
          const mots = [joueur.id === playerId ? 'vous' : '', joueur.isHost ? 'hôte' : '', joueur.isBot ? 'robot' : '', !joueur.connected && !joueur.isBot ? 'absent' : ''].filter((m) => m !== '');
          return (
            <li key={joueur.seat} style={{ '--siege': id.color, '--siege-mot': id.shade } as CSSProperties}>
              <i aria-hidden="true">{id.mark}</i>
              <span>
                {joueur.name}
                {mots.length > 0 && <small>{mots.join(', ')}</small>}
              </span>
              {joueur.isBot && isHost && (
                <button type="button" onClick={() => void removeBot(joueur.seat)} aria-label={`Retirer le robot ${joueur.name}`}>
                  Retirer
                </button>
              )}
            </li>
          );
        })}
        {libres > 0 && (
          <li data-libre="oui">
            <span>
              {libres} place{libres > 1 ? 's' : ''} libre{libres > 1 ? 's' : ''}
            </span>
            {isHost && (
              <button type="button" onClick={() => void addBot(assis.length)}>
                + Robot
              </button>
            )}
          </li>
        )}
      </ul>

      <Bon options={room.options} resume={resume} editable={isHost} onChange={(patch) => void updateOptions(patch)} />

      <footer className="yp-pied">
        {isHost ? (
          <button
            type="button"
            className="yp-depart"
            disabled={!canStart || part || !connected}
            onClick={() => {
              vibrer(16);
              setPart(true);
              void startGame().finally(() => setPart(false));
            }}
          >
            {canStart ? 'Lancer la partie' : 'Il manque du monde'}
          </button>
        ) : (
          <p className="yp-attente">{canStart ? 'Tout est prêt : l’hôte lance la partie.' : 'On attend les joueurs.'}</p>
        )}
      </footer>
    </main>
  );
}
