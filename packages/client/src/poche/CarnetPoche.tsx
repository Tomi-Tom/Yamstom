/** Le carnet au téléphone : la table entière, les règles, les réglages. Un seul volet, trois pages. */

import { BoutonSon } from '@tombp/arcade';
import { useState, type CSSProperties, type JSX, type ReactNode } from 'react';

import type { GameView, RoomView, Sheet, Slot } from '@yamstom/engine';

import { lowerOf, seatOf, SLOT_COPY, upperOf } from '../anim/tokens.js';
import { Regles } from '../atelier/Carnet.js';
import { AmbianceToggle } from '../components/AmbianceToggle.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { leaveTable } from '../lib/actions.js';
import { nameAtSeat, shownSheetOf, useStore } from '../lib/store.js';
import { totalsOfSheet } from '../lib/table.js';
import { DiceNumeralsToggle } from '../screens/Lobby.js';
import { Volet } from './Volet.js';

/**
 * Le son, l'ambiance, la lumière, les chiffres : ce qui ne concerne que cet écran.
 * Le choix du rendu n'y est pas : il règle la scène 3D, que le téléphone n'affiche pas.
 */
export function Reglages(): JSX.Element {
  return (
    <div className="yp-reglages">
      <div className="yp-reglages-rang">
        <BoutonSon />
        <AmbianceToggle />
        <ThemeToggle />
      </div>
      <DiceNumeralsToggle />
    </div>
  );
}

export function PageDesRegles(): JSX.Element {
  return (
    <>
      <p>
        <b>La main sur les dés.</b> Touchez un dé pour le ranger dans le casier, ou balayez-en plusieurs. Restez appuyé : tous
        les dés de la même face y vont. Poussez vers le haut pour lancer, ou pressez le gros bouton.
      </p>
      <Regles />
    </>
  );
}

type Page = 'fiches' | 'regles' | 'reglages';

const PAGES: readonly { id: Page; label: string }[] = [
  { id: 'fiches', label: 'Les fiches' },
  { id: 'regles', label: 'Règles' },
  { id: 'reglages', label: 'Réglages' },
];

export function CarnetPoche({
  room,
  game,
  shownSheets,
  houseRules,
  onFermer,
}: {
  room: RoomView;
  game: GameView;
  shownSheets: readonly Sheet[];
  houseRules: readonly string[];
  onFermer: (suite?: () => void) => void;
}): JSX.Element {
  const local = useStore((s) => s.local);
  const [page, setPage] = useState<Page>('fiches');
  const [sortie, setSortie] = useState(false);
  const partir = () => onFermer(() => void leaveTable());

  let corps: ReactNode;
  if (page === 'regles') corps = <PageDesRegles />;
  else if (page === 'reglages') corps = <Reglages />;
  else {
    corps = (
      <>
        <Toutes room={room} game={game} shownSheets={shownSheets} />
        {houseRules.length > 0 && <p>Règles de la maison : {houseRules.join(' · ')}.</p>}
      </>
    );
  }

  return (
    <Volet titre={local ? 'Le carnet' : `Table ${room.code}`} onFermer={() => onFermer()}>
      <div className="yp-pages" role="tablist" aria-label="Pages du carnet">
        {PAGES.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={page === p.id} onClick={() => setPage(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {corps}
      <div className="yp-sortie">
        {game.over ? null : sortie ? (
          <>
            <p>{local ? 'La partie vous attendra sur ce téléphone.' : 'Un robot finira votre grille.'}</p>
            <button type="button" className="yp-bouton yp-bouton--rouge" onClick={partir}>
              Oui, partir
            </button>
            <button type="button" className="yp-bouton" onClick={() => setSortie(false)}>
              Rester
            </button>
          </>
        ) : (
          <button type="button" className="yp-bouton yp-bouton--papier" onClick={() => setSortie(true)}>
            Quitter la partie
          </button>
        )}
      </div>
    </Volet>
  );
}

/** Toutes les fiches côte à côte, à lire : pour jouer, il y a la fiche de l'écran. */
function Toutes({ room, game, shownSheets }: { room: RoomView; game: GameView; shownSheets: readonly Sheet[] }): JSX.Element {
  const joueurs = game.players.map((p) => {
    const sheet = shownSheetOf(shownSheets, p.seat);
    return {
      seat: p.seat,
      sheet,
      totaux: totalsOfSheet(sheet, game.slots, game.options, p.extraYams),
      style: { '--siege': seatOf(p.seat).color, '--siege-mot': seatOf(p.seat).shade } as CSSProperties,
    };
  });
  const cases = (slots: readonly Slot[]) =>
    slots.map((slot) => (
      <tr key={slot}>
        <th scope="row">{SLOT_COPY[slot].label}</th>
        {joueurs.map((j) => (
          <td key={j.seat} style={j.style}>
            {j.sheet[slot] ?? <span className="sr-only">libre</span>}
          </td>
        ))}
      </tr>
    ));
  const somme = (titre: string, lire: (t: (typeof joueurs)[number]['totaux']) => number, genre = 'partie') => (
    <tr data-somme={genre}>
      <th scope="row">{titre}</th>
      {joueurs.map((j) => (
        <td key={j.seat} style={j.style}>
          {lire(j.totaux)}
        </td>
      ))}
    </tr>
  );
  return (
    <table className="yp-toutes">
      <thead>
        <tr>
          <th scope="col">Case</th>
          {joueurs.map((j) => (
            <th key={j.seat} scope="col" style={j.style}>
              {nameAtSeat(room, j.seat)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cases(upperOf(game.slots))}
        {game.options.bonusSuperieur && somme('Prime', (t) => t.bonus)}
        {cases(lowerOf(game.slots))}
        {game.options.yamsJoker && somme('Yams en plus', (t) => t.extra)}
        {somme('Total', (t) => t.total, 'total')}
      </tbody>
    </table>
  );
}
