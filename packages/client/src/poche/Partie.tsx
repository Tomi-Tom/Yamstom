/**
 * La partie au téléphone : l'établi vu d'au-dessus, à portée d'un pouce.
 *
 * De haut en bas : les fiches de la table, en onglets ; celle qu'on lit, entière ;
 * le crayon de qui joue ; les dés sur la fonte et le casier ; le boîtier jaune.
 * Rien ne défile et rien ne change de place d'un tour à l'autre. La logique est
 * celle de `Table.tsx` et de `useDes` : ici, seulement les objets.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type JSX } from 'react';

import type { GameView, RoomView, Sheet, Slot } from '@yamstom/engine';

import { seatOf } from '../anim/tokens.js';
import { useDes } from '../components/DiceScene.js';
import { manualFirstRoll, resumeSeat } from '../lib/actions.js';
import { formatCountdown, URGENT_MS } from '../lib/clock.js';
import { nameAtSeat, playerAtSeat, shownSheetOf, useStore } from '../lib/store.js';
import { slotPhrase, totalsOfSheet } from '../lib/table.js';
import { CarnetPoche } from './CarnetPoche.js';
import { Des } from './Des.js';
import { Fiche } from './Fiche.js';
import { Fin } from './Fin.js';
import { Fond } from './Fond.js';
import { useEcranAllume, useTiroir, vibrer } from './telephone.js';
import './poche.css';

/** Le temps de voir son score s'écrire avant que la fiche ne tourne. */
const ENCRE_MS = 1000;

export interface PartieProps {
  room: RoomView;
  game: GameView;
  shownSheets: readonly Sheet[];
  armed: Slot | null;
  syncing: boolean;
  diceSettled: boolean;
  inked: { seat: number; slot: Slot; id: number } | null;
  celebratingSlot: Slot | null;
  remaining: number | null;
  ratio: number;
  forced: Slot | null;
  standIn: boolean;
  isHost: boolean;
  houseRules: readonly string[];
  onActivate: (slot: Slot) => void;
}

export function Partie(props: PartieProps): JSX.Element {
  const { room, game, shownSheets, syncing } = props;
  const local = useStore((s) => s.local);
  const connected = useStore((s) => s.connected) || local;
  const d = useDes(game);
  const tiroir = useTiroir<'carnet'>();
  const [arme, setArme] = useState(false);
  const [lue, setLue] = useState<number | null>(null);
  const actif = d.shownSeat;

  useEcranAllume(!game.over);
  // La main passe : la fiche de qui joue revient devant.
  useEffect(() => setLue(null), [actif]);

  const monTour = game.myTurn && actif === game.seat && !game.over;
  useEffect(() => {
    if (monTour) vibrer([16, 60, 16]);
  }, [monTour, actif]);

  const premier = monTour && !syncing && game.rolls === 0 && (local || d.firstRollStuck);
  const lancer = useCallback(() => {
    if (premier) void manualFirstRoll();
    else d.launch();
  }, [premier, d.launch]);
  const peutLancer = connected && !props.standIn && (premier || d.canRoll);

  // On vient d'inscrire : la fiche reste le temps de voir l'encre, puis passe à la suivante.
  const encre = props.inked;
  const [retenue, setRetenue] = useState<number | null>(null);
  const attente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (encre === null) return;
    clearTimeout(attente.current);
    setRetenue(encre.seat);
    attente.current = setTimeout(() => setRetenue(null), ENCRE_MS);
  }, [encre?.id]);
  useEffect(() => () => clearTimeout(attente.current), []);

  const siege = lue ?? retenue ?? actif;
  const nomDe = (seat: number) => nameAtSeat(room, seat);
  const nomActif = nomDe(actif);
  const identite = seatOf(actif);
  const quatrieme = d.mulliganOffer && game.rollsLeft === 0;
  const fini = monTour && game.rolls > 0 && game.rollsLeft === 0 && !quatrieme;

  /** Un seul téléphone : la personne vient d'inscrire, la main n'est pas encore passée. */
  const noteIci = local && !monTour && playerAtSeat(room, actif)?.isBot !== true;

  const mot = !connected
    ? 'Liaison perdue, on réessaie…'
    : props.armed !== null
      ? `0 point pour ${slotPhrase(props.armed)}. Encore ?`
      : monTour
        ? local
          ? `À toi, ${nomActif} !`
          : 'À vous !'
        : noteIci
          ? `${nomActif}, c’est noté`
          : `${nomActif} joue`;

  const [libelle, sous] = props.standIn
    ? ['Je reprends', 'un robot joue pour vous']
    : arme
      ? ['Lâchez !', 'redescendez pour annuler']
      : !monTour
        ? noteIci
        ? ['Au suivant', 'passez le téléphone']
        : [playerAtSeat(room, actif)?.isBot === true ? 'Le robot joue' : 'Pas votre tour', 'touchez un nom pour lire sa fiche']
        : game.rolls === 0
          ? premier
            ? ['Lancer les dés', 'touchez, ou poussez vers le haut']
            : ['Les dés partent…', 'premier lancer']
          : fini
            ? ['Choisissez une case', 'plus de lancer']
            : d.reroll === 0
              ? ['Tout est gardé', 'inscrivez, ou relâchez un dé']
              : [
                  `${quatrieme ? 'Quatrième lancer' : 'Relancer'} : ${String(d.reroll)} dé${d.reroll > 1 ? 's' : ''}`,
                  quatrieme ? 'un seul par partie' : `encore ${String(game.rollsLeft)} lancer${game.rollsLeft > 1 ? 's' : ''}`,
                ];

  const urgent = props.remaining !== null && props.remaining > 0 && props.remaining <= URGENT_MS;

  return (
    <main
      className="yp yp-partie"
      data-tour={monTour ? 'moi' : 'autre'}
      style={{ '--encre': identite.color, '--encre-mot': identite.ink } as CSSProperties}
    >
      <Fond />
      <header className="yp-onglets" style={{ '--n': game.players.length } as CSSProperties}>
        <button type="button" className="yp-menu" onClick={() => tiroir.ouvrir('carnet')} aria-label="Ouvrir le carnet : règles, réglages, sortie">
          <i />
          <i />
          <i />
        </button>
        {game.players.map((joueur) => {
          const id = seatOf(joueur.seat);
          const qui = playerAtSeat(room, joueur.seat);
          const sheet = shownSheetOf(shownSheets, joueur.seat);
          const total = totalsOfSheet(sheet, game.slots, game.options, joueur.extraYams).total;
          const joue = joueur.seat === actif && !game.over;
          const absent = qui !== undefined && !qui.isBot && !qui.connected;
          return (
            <button
              key={joueur.seat}
              type="button"
              className="yp-onglet"
              data-lu={joueur.seat === siege ? 'oui' : 'non'}
              data-joue={joue ? 'oui' : 'non'}
              aria-pressed={joueur.seat === siege}
              aria-label={`Fiche de ${nomDe(joueur.seat)}, ${String(total)} points${joue ? ', c’est son tour' : ''}${absent ? ', absent' : ''}`}
              style={{ '--siege': id.color, '--siege-mot': id.shade } as CSSProperties}
              onClick={() => setLue(joueur.seat === actif ? null : joueur.seat)}
            >
              <span>{absent ? '… ' : ''}{nomDe(joueur.seat)}</span>
              <b>{total}</b>
            </button>
          );
        })}
      </header>

      {game.over ? (
        <Fin game={game} room={room} shownSheets={shownSheets} isHost={props.isHost} onFiches={() => tiroir.ouvrir('carnet')} />
      ) : (
        <>
          <Fiche
            game={game}
            siege={siege}
            nom={nomDe(siege)}
            sheet={shownSheetOf(shownSheets, siege)}
            ouverte={monTour && siege === game.seat && !syncing && props.diceSettled && connected && game.rolls > 0}
            lisible={props.diceSettled && d.shownDice.length > 0}
            forte={fini && props.diceSettled}
            armed={props.armed}
            forced={props.forced}
            inked={props.inked}
            celebratingSlot={props.celebratingSlot}
            onActivate={props.onActivate}
          />
          <div className="yp-crayon-rang" data-alerte={!connected || props.armed !== null ? 'oui' : 'non'}>
            <p key={`${String(actif)}-${String(monTour)}`} className="yp-crayon" style={{ '--use': props.remaining === null ? 0 : props.ratio } as CSSProperties}>
              <span role={connected ? undefined : 'status'}>{mot}</span>
            </p>
            {props.remaining !== null && connected && (
              <span className="yp-temps" data-urgent={urgent ? 'oui' : 'non'}>
                {formatCountdown(props.remaining)}
              </span>
            )}
          </div>
          <Des d={d} monTour={monTour} lancer={peutLancer ? lancer : null} onArme={setArme} />
          <div ref={d.barRef} tabIndex={-1} className="yp-commande">
            <button
              type="button"
              className="yp-boitier"
              disabled={!connected || (!props.standIn && !peutLancer)}
              data-arme={arme ? 'oui' : 'non'}
              onClick={() => {
                vibrer([10, 24, 18]);
                if (props.standIn) void resumeSeat();
                else lancer();
              }}
            >
              <span className="yp-champignon" aria-hidden="true" />
              <span className="yp-boitier-plaque">
                <b>{libelle}</b>
                <small>{sous}</small>
              </span>
              <span className="yp-voyants" aria-hidden="true">
                {[0, 1, 2].map((k) => (
                  <i key={k} className={k < Math.min(3, d.shownRolls) ? 'grille' : ''} />
                ))}
              </span>
            </button>
          </div>
        </>
      )}

      {tiroir.ouvert === 'carnet' && (
        <CarnetPoche room={room} game={game} shownSheets={shownSheets} houseRules={props.houseRules} onFermer={tiroir.fermer} />
      )}
    </main>
  );
}
