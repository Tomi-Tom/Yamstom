/**
 * La table de jeu, habillée en Atelier (16:9).
 *
 * Même partie, mêmes règles, même logique que la disposition souple
 * (`Table.tsx` décide de tout : armement, inscription, minuterie, fin) ; seuls
 * les objets changent. Chaque objet du HUD est un objet de l'atelier qui sert
 * vraiment :
 *
 * - le **marbre de traçage** en fonte est la piste des dés en buis ;
 * - le **casier à vis** range les dés gardés, chacun dans sa colonne (R23) ;
 * - le **boîtier jaune** et son coup-de-poing vert relancent ;
 * - la **fiche de marque** imprimée, pincée sur sa planchette, est la grille ;
 *   le **crayon de charpentier** de la couleur du joueur dort sous sa colonne ;
 * - la **plaque** en haut à gauche porte le code de la table et le menu.
 */

import { BoutonSon } from '@tombp/arcade';
import { memo, useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react';

import { DICE_COUNT, type GameView, type RoomView, type Sheet, type Slot } from '@yamstom/engine';

import { seatOf } from '../anim/tokens.js';
import { AmbianceToggle } from '../components/AmbianceToggle.js';
import { Die } from '../components/Die.js';
import { COMBO_STAMP, useDes } from '../components/DiceScene.js';
import { GameOver } from '../components/GameOver.js';
import { ScoreGrid } from '../components/ScoreGrid.js';
import { SeatBar } from '../components/SeatBar.js';
import { leaveTable, manualFirstRoll, resumeSeat } from '../lib/actions.js';
import { useQualite } from '../lib/qualite/index.js';
import { nameAtSeat, useStore } from '../lib/store.js';
import { Carnet } from './Carnet.js';
import { DesAtelier } from './DesAtelier.js';
import { Etabli, type Cadre } from './Etabli.js';

const POSITIONS = Array.from({ length: DICE_COUNT }, (_, i) => i);

export interface TableAtelierProps {
  room: RoomView;
  game: GameView;
  cadre: Cadre;
  shownSheets: readonly Sheet[];
  armed: Slot | null;
  armedNotice: string | null;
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
  /** Le jet dont on fête le Yams, pour que les dés s'alignent. */
  yams: number | null;
  onActivate: (slot: Slot) => void;
}

export function TableAtelier(props: TableAtelierProps): JSX.Element {
  const { room, game, cadre, shownSheets } = props;
  const [carnet, setCarnet] = useState(false);

  return (
    <Etabli className="etabli--table" cadre={cadre}>
      <Plaque code={room.code} onMenu={() => setCarnet(true)} />

      <div className="atelier-sieges">
        <SeatBar
          room={room}
          game={game}
          shownSheets={shownSheets}
          remaining={props.remaining}
          ratio={props.ratio}
          forcedSlot={props.forced}
        />
      </div>

      {game.over ? (
        <section className="atelier-fin" aria-label="Fin de partie, le bon de livraison">
          <GameOver game={game} room={room} shownSheets={shownSheets} isHost={props.isHost} />
        </section>
      ) : null}
      {game.over ? (
        // Le boîtier reste à sa place, éteint : c'est la même table jusqu'au bout.
        <div className="atelier-boitier-zone">
          <button type="button" className="atelier-boitier" disabled>
            <span className="atelier-boitier__champignon" aria-hidden="true" />
            <span className="atelier-boitier__plaque">
              <span className="atelier-boitier__libelle">Partie terminée</span>
              <span className="atelier-boitier__sous">la revanche est sur le bon</span>
            </span>
          </button>
        </div>
      ) : (
        <Piste {...props} />
      )}

      <Fiche {...props} />

      {props.standIn && !game.over && (
        <div role="status" className="atelier-etiquette atelier-etiquette--robot">
          <p>Un robot joue pour vous.</p>
          <button type="button" className="atelier-bouton-papier" onClick={() => void resumeSeat()}>
            Je reprends
          </button>
        </div>
      )}

      {carnet && <Carnet onClose={() => setCarnet(false)} enPartie onQuitter={() => void leaveTable()} />}
    </Etabli>
  );
}

/* ------------------------------------------------------------------ */
/* La plaque : le code, le son, le menu                                */
/* ------------------------------------------------------------------ */

export function Plaque({ code, onMenu, children }: { code: string; onMenu: () => void; children?: ReactNode }): JSX.Element {
  return (
    <header className="atelier-plaque">
      <span className="atelier-plaque__vis" aria-hidden="true" />
      <span className="atelier-plaque__vis atelier-plaque__vis--d" aria-hidden="true" />
      <p className="atelier-plaque__titre">
        <span className="atelier-plaque__marque">Yamstom</span>
        <span className="atelier-plaque__code">
          <span className="sr-only">Code de la table </span>
          {code}
        </span>
      </p>
      <div className="atelier-plaque__boutons">
        <BoutonSon />
        <AmbianceToggle className="atelier-bouton-plaque" />
        <button type="button" className="atelier-bouton-plaque" onClick={onMenu}>
          Menu
        </button>
        {children}
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* La piste : les dés, le casier, le boîtier                           */
/* ------------------------------------------------------------------ */

function PisteBase(props: TableAtelierProps): JSX.Element {
  const { game, room, armedNotice } = props;
  const d = useDes(game);
  const settledId = useStore((s) => s.settledRollId);
  const { palier } = useQualite();
  const [sansGl, setSansGl] = useState(false);
  const gl = !sansGl && palier !== 'bas' && !d.numerals;
  const onEchec = useCallback(() => setSansGl(true), []);

  const envol = POSITIONS.map((i) => (game.myTurn ? d.spinning : d.staging) && d.shownKeep[i] !== true);
  const rejoues = POSITIONS.map((i) => d.shownKept[i] !== true);
  const lueurs = POSITIONS.map((i) => d.glowing?.[i] === true);
  const tampon = d.combo !== null ? COMBO_STAMP[d.combo] : undefined;

  const restants = game.rollsLeft;
  const quatrieme = d.mulliganOffer && game.rollsLeft === 0;
  const nomActif = nameAtSeat(room, game.current);

  let libelle: string;
  let sous: string;
  let actif = false;
  let action: () => void = d.launch;
  if (!game.myTurn) {
    libelle = game.rolls === 0 ? `${nomActif} prend les dés` : `${nomActif} joue`;
    sous = 'attendez votre tour';
  } else if (game.rolls === 0) {
    if (d.firstRollStuck) {
      libelle = 'Lancer les dés';
      sous = 'le lancer automatique n’est pas parti';
      actif = true;
      action = () => void manualFirstRoll();
    } else {
      libelle = 'Les dés partent…';
      sous = 'premier lancer';
    }
  } else if (restants > 0 || quatrieme) {
    libelle = quatrieme
      ? `Quatrième lancer · ${String(d.reroll)} dé${d.reroll > 1 ? 's' : ''}`
      : d.reroll === 0
        ? 'Gardez moins de 5 dés'
        : d.reroll === DICE_COUNT
          ? 'Relancer les 5 dés'
          : `Relancer ${String(d.reroll)} dé${d.reroll > 1 ? 's' : ''}`;
    sous = quatrieme ? 'un seul par partie' : `${String(restants)} lancer${restants > 1 ? 's' : ''} restant${restants > 1 ? 's' : ''}`;
    actif = d.canRoll;
  } else {
    libelle = 'Choisissez une case';
    sous = 'plus de lancer';
  }

  const consigne =
    armedNotice ??
    (!game.myTurn
      ? game.rolls > 0
        ? 'Ce que sa main donnerait s’écrit en pâle dans sa colonne.'
        : ''
      : game.rolls > 0 && (restants > 0 || quatrieme)
        ? 'Touchez un dé pour le ranger dans le casier · touches 1 à 6 pour une face entière'
        : '');

  return (
    <>
      <div
        className="atelier-piste"
        data-testid="tapis-des"
        data-roll-id={d.rollId}
        data-settled={settledId}
        data-rendu={gl ? 'gl' : 'css'}
        role="group"
        aria-label="Les dés : touchez un dé pour le ranger dans le casier"
      >
        {gl ? (
          <DesAtelier
            valeurs={POSITIONS.map((i) => d.shownDice[i] ?? null)}
            gardes={d.shownKeep}
            rejoues={rejoues}
            rollId={d.rollId}
            envol={envol}
            interactif={d.guardOpen}
            lueurs={lueurs}
            // Le Yams se joue en grand au centre de l’écran (`FeteYams`) : les dés de la fonte restent posés.
            yams={null}
            palier={palier === 'haut' ? 'haut' : 'moyen'}
            echelle={props.cadre.echelle}
            onToggle={d.toggleDie}
            onSettled={d.onSettled}
            onEchec={onEchec}
          />
        ) : (
          <div className={`dice-table atelier-des-css${d.combo === null ? '' : ` is-festive combo-${d.combo}`}`}>
            {POSITIONS.map((index) => (
              <Die
                key={index}
                index={index}
                value={d.shownDice[index] ?? null}
                kept={d.shownKeep[index] === true}
                interactive={d.guardOpen}
                spinning={envol[index] === true}
                rollId={d.rollId}
                rolled={rejoues[index] === true}
                numerals={d.numerals}
                keepInk={d.identity.shade}
                onToggle={d.toggleDie}
                onSettled={d.onSettled}
                glowing={lueurs[index] === true}
              />
            ))}
          </div>
        )}
        {tampon !== undefined && (
          <span key={d.rollId} className="atelier-tampon" aria-hidden="true">
            {tampon}
          </span>
        )}
      </div>

      <p className="atelier-consigne" aria-live="off">
        {consigne}
      </p>

      <div ref={d.barRef} tabIndex={-1} className="atelier-boitier-zone">
        <button
          type="button"
          className="atelier-boitier"
          disabled={!actif}
          onClick={action}
          data-tour={game.myTurn ? 'moi' : 'autre'}
        >
          <span className="atelier-boitier__champignon" aria-hidden="true" />
          <span className="atelier-boitier__plaque">
            <span className="atelier-boitier__libelle">{libelle}</span>
            <span className="atelier-boitier__sous">{sous}</span>
          </span>
          <span className="atelier-boitier__voyants" aria-hidden="true">
            {[0, 1, 2].map((k) => (
              <i key={k} className={k < Math.min(3, game.rolls) ? 'grille' : ''} />
            ))}
          </span>
        </button>
      </div>
    </>
  );
}

/**
 * La minuterie fait redessiner la table quatre fois par seconde : la piste et
 * la fiche n'en dépendent pas, et ne se redessinent que si ce qu'elles
 * montrent change.
 */
function memesObjets(a: TableAtelierProps, b: TableAtelierProps): boolean {
  return (
    a.game === b.game &&
    a.room === b.room &&
    a.shownSheets === b.shownSheets &&
    a.armed === b.armed &&
    a.armedNotice === b.armedNotice &&
    a.syncing === b.syncing &&
    a.diceSettled === b.diceSettled &&
    (a.inked?.id ?? null) === (b.inked?.id ?? null) &&
    a.celebratingSlot === b.celebratingSlot &&
    a.houseRules.join() === b.houseRules.join() &&
    a.yams === b.yams &&
    a.onActivate === b.onActivate &&
    a.cadre.echelle === b.cadre.echelle
  );
}

const Piste = memo(PisteBase, memesObjets);

/* ------------------------------------------------------------------ */
/* La planchette et sa fiche de marque                                 */
/* ------------------------------------------------------------------ */

function FicheBase(props: TableAtelierProps): JSX.Element {
  const { game, room, shownSheets } = props;
  const boite = useRef<HTMLDivElement | null>(null);
  const [crayon, setCrayon] = useState<number | null>(null);
  const seats = game.players.map((p) => p.seat);
  const actif = game.over ? null : game.current;
  const identite = seatOf(actif ?? game.seat);
  const nom = actif === null ? '' : actif === game.seat ? 'vous' : nameAtSeat(room, actif);

  /*
    La grille entière, toujours : la hauteur des lignes suit la place que la
    fiche lui laisse (mesurée sans la mise à l'échelle de la scène, en
    `offsetHeight`). Le crayon se glisse sous la colonne de celui qui joue.
  */
  useLayoutEffect(() => {
    const b = boite.current;
    if (b === null) return;
    const table = b.querySelector('table');
    const rows = b.querySelectorAll<HTMLElement>('tr.row-slot');
    if (table === null || rows.length === 0) return;
    const ligne = rows[0]!.offsetHeight;
    const fixe = table.offsetHeight - ligne * rows.length;
    const libre = b.clientHeight - fixe - 2;
    const h = Math.max(30, Math.min(48, Math.floor(libre / rows.length)));
    if (Math.abs(h - 1 - ligne) > 0) b.style.setProperty('--row', `${String(h - 1)}px`);
    const ths = table.querySelectorAll<HTMLElement>('thead th');
    const index = actif === null ? -1 : seats.indexOf(actif);
    const th = index >= 0 ? ths[index + 1] : undefined;
    setCrayon(th === undefined ? null : th.offsetLeft + th.offsetWidth / 2);
  }, [actif, seats.length, game.slots.length, game.options, game.over]);

  const style = { '--encre': identite.color, '--crayon-x': crayon === null ? '50%' : `${String(crayon)}px` } as CSSProperties;

  return (
    <section className="atelier-planchette" aria-label="La fiche de marque" style={style}>
      <div className="atelier-fiche">
        <div className="atelier-fiche__imprime" aria-hidden="true">
          <p className="atelier-fiche__titre">Fiche de marque</p>
          <p className="atelier-fiche__numero">n° {room.code}</p>
          <p className="atelier-fiche__regle">
            Yams, 5 dés, 3 jets par tour. Inscrire au crayon, une case par tour.
            {props.houseRules.length > 0 ? ` Règles de la maison : ${props.houseRules.join(' · ')}.` : ''}
          </p>
        </div>
        <p className="atelier-fiche__tour" style={{ color: identite.shade }}>
          {game.over
            ? 'Partie terminée'
            : actif === game.seat
              ? game.rolls === 0
                ? 'À vous de lancer'
                : game.rollsLeft > 0
                  ? 'À vous de jouer'
                  : 'À vous d’inscrire'
              : `Au tour de ${nom}`}
        </p>
        <div ref={boite} className="atelier-fiche__grille">
          <ScoreGrid
            game={game}
            room={room}
            seats={seats}
            shownSheets={shownSheets}
            armed={props.armed}
            frozen={props.syncing}
            hidePreview={!props.diceSettled}
            inked={props.inked}
            celebratingSlot={props.celebratingSlot}
            pinMine={false}
            docked
            onActivate={props.onActivate}
          />
        </div>
      </div>
      <span className="atelier-pince" aria-hidden="true">
        <i />
      </span>
      {actif !== null && <Crayon />}
    </section>
  );
}

const Fiche = memo(FicheBase, memesObjets);

function Crayon(): JSX.Element {
  return (
    <span className="atelier-crayon" aria-hidden="true">
      <svg viewBox="0 0 300 30" width="300" height="30">
        <rect x="40" y="3" width="250" height="24" rx="3" fill="var(--encre)" />
        <rect x="40" y="3" width="250" height="8" fill="#fff" opacity=".18" />
        <path d="M40 3 L6 11 L6 19 L40 27z" fill="#e9c58f" />
        <path d="M6 11 L0 13 L0 17 L6 19z" fill="#3a3a3a" />
        <text x="160" y="21" fontFamily="Archivo Narrow Variable, Archivo Narrow, sans-serif" fontWeight="700" fontSize="13" fill="#fff" opacity=".8" textAnchor="middle">
          CHARPENTIER HB
        </text>
      </svg>
    </span>
  );
}

