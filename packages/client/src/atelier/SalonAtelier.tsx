/**
 * Le salon, sur l'établi même de la partie.
 *
 * Même table, au même endroit : le marbre, le casier, la planchette, la lampe
 * et le boîtier ne bougent pas quand la partie commence. Seul ce qui est posé
 * dessus change :
 *
 * - sur la fiche de marque, les joueurs s'inscrivent à mesure qu'ils arrivent ;
 * - sur la fonte, le bon de réglage porte les règles de la maison ;
 * - les cinq dés en buis attendent dans le casier ;
 * - le boîtier jaune lance la partie.
 */

import { LienArcade } from '@tombp/arcade';
import { useCallback, useState, type JSX } from 'react';

import { OPTION_GROUPS, seatOf } from '../anim/tokens.js';
import { addBot, leaveTable, startGame } from '../lib/actions.js';
import { ARCADE_ID } from '../lib/identity.js';
import { useQualite } from '../lib/qualite/index.js';
import type { PlayerInfo, RoomView } from '@yamstom/engine';
import { FreeSeats, SeatRow, TurnClockPicker, VariantToggle } from '../screens/Lobby.js';
import { Carnet } from './Carnet.js';
import { DesAtelier } from './DesAtelier.js';
import { Etabli, useCadre } from './Etabli.js';
import { Plaque } from './TableAtelier.js';

export interface SalonAtelierProps {
  room: RoomView;
  isHost: boolean;
  playerId: string | null;
  canStart: boolean;
  count: number;
  taken: readonly PlayerInfo[];
  free: readonly number[];
  cells: number;
  resume: string;
  onCopy: () => void;
}

const EN_ATTENTE = [6, 5, 4, 3, 2];
const RANGES = [true, true, true, true, true];
const RIEN = [false, false, false, false, false];

export function SalonAtelier(props: SalonAtelierProps): JSX.Element {
  const { room, isHost, canStart, count } = props;
  const cadre = useCadre();
  const { palier } = useQualite();
  const [sansGl, setSansGl] = useState(false);
  const [carnet, setCarnet] = useState(false);
  const onEchec = useCallback(() => setSansGl(true), []);
  const noop = useCallback(() => undefined, []);

  return (
    <Etabli className="etabli--salon" cadre={cadre}>
      <Plaque code={room.code} onMenu={() => setCarnet(true)}>
        <button type="button" className="atelier-bouton-plaque" onClick={props.onCopy}>
          Inviter
        </button>
        <button type="button" className="atelier-bouton-plaque" onClick={() => void leaveTable()}>
          Quitter
        </button>
      </Plaque>
      <div className="atelier-arcade">
        <LienArcade id={ARCADE_ID} />
      </div>

      {/* Les dés attendent dans le casier. Décor seulement : rien à toucher. */}
      {!sansGl && palier !== 'bas' && (
        <div className="atelier-piste" aria-hidden="true">
          <DesAtelier
            valeurs={EN_ATTENTE}
            gardes={RANGES}
            rejoues={RIEN}
            rollId={0}
            envol={RIEN}
            interactif={false}
            lueurs={RIEN}
            yams={null}
            palier={palier === 'haut' ? 'haut' : 'moyen'}
            echelle={cadre.echelle}
            decor
            onToggle={noop}
            onSettled={noop}
            onEchec={onEchec}
          />
        </div>
      )}

      {/* Le bon de réglage, posé sur la fonte. */}
      <section className="atelier-bon" aria-label="Les règles de la maison">
        <header className="atelier-bon__tete">
          <p className="atelier-bon__titre">Bon de réglage</p>
          <p className="atelier-bon__qui">{isHost ? 'vous décidez' : 'réglé par l’hôte'}</p>
        </header>
        <p className="atelier-bon__resume">{props.resume}</p>
        <div className="atelier-bon__corps">
          {OPTION_GROUPS.map((group) => (
            <fieldset key={group.id} className="atelier-bon__groupe">
              <legend>
                <span className="atelier-bon__groupe-titre">{group.title}</span>{' '}
                <span className="atelier-bon__groupe-lead">{group.lead}</span>
              </legend>
              <div className="atelier-bon__options">
                {group.options.map((copy) => (
                  <VariantToggle
                    key={copy.id}
                    id={copy.id}
                    label={copy.label}
                    hint={copy.hint}
                    options={room.options}
                    editable={isHost}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <TurnClockPicker options={room.options} editable={isHost} />
          {!isHost && (
            <p className="atelier-bon__note">Seul l’hôte peut modifier ce bon. Il se fige au lancement de la partie.</p>
          )}
        </div>
      </section>

      {/* La fiche de marque : on s'y inscrit en arrivant. */}
      <section className="atelier-planchette" aria-label="À la table">
        <div className="atelier-fiche atelier-fiche--salon">
          <div className="atelier-fiche__imprime" aria-hidden="true">
            <p className="atelier-fiche__titre">Fiche de marque</p>
            <p className="atelier-fiche__numero">n° {room.code}</p>
            <p className="atelier-fiche__regle">
              {props.cells} cases, donc {props.cells} tours. De {room.minPlayers} à {room.maxPlayers} joueurs ; les sièges
              fixent l’ordre de jeu.
            </p>
          </div>
          <p className="atelier-fiche__tour">
            {count} joueur{count > 1 ? 's' : ''} sur {room.maxPlayers}
          </p>
          <ul className="atelier-inscrits">
            {props.taken.map((player) => (
              <SeatRow
                key={player.seat}
                seat={player.seat}
                player={player}
                isMe={player.id === props.playerId}
                isHost={isHost}
              />
            ))}
            {props.free.length > 0 && <FreeSeats seats={props.free} />}
          </ul>
          {isHost && count < room.maxPlayers && (
            <button type="button" className="atelier-bouton-papier atelier-robot" onClick={() => void addBot(count)}>
              + Robot
            </button>
          )}
        </div>
        <span className="atelier-pince" aria-hidden="true">
          <i />
        </span>
      </section>

      <p className="atelier-consigne">
        Un joueur qui part en cours de route est remplacé par un robot : la partie des autres continue.
      </p>

      <div className="atelier-boitier-zone">
        <button
          type="button"
          className="atelier-boitier"
          disabled={!isHost || !canStart}
          onClick={() => void startGame()}
          style={{ ['--siege' as string]: seatOf(0).color }}
        >
          <span className="atelier-boitier__champignon" aria-hidden="true" />
          <span className="atelier-boitier__plaque">
            <span className="atelier-boitier__libelle">
              {isHost ? (canStart ? 'Lancer la partie' : 'Il manque du monde') : canStart ? 'L’hôte va lancer' : 'On attend'}
            </span>
            <span className="atelier-boitier__sous">
              {canStart ? `${String(count)} joueurs à la table` : `au moins ${String(room.minPlayers)} joueurs`}
            </span>
          </span>
        </button>
      </div>

      {carnet && <Carnet onClose={() => setCarnet(false)} />}
    </Etabli>
  );
}
