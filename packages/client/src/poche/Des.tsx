/** Les cinq dés sur la fonte, le casier où l'on range ceux qu'on garde, et la main par-dessus. */

import { useEffect, useRef, useState, type JSX, type PointerEvent } from 'react';

import { DICE_COUNT } from '@yamstom/engine';

import { Die } from '../components/Die.js';
import { COMBO_STAMP, type useDes } from '../components/DiceScene.js';
import { balayes, colonne, lireGeste, POUSSEE, soulevement, type Mode } from './gestes.js';
import { vibrer } from './telephone.js';

const POSITIONS = Array.from({ length: DICE_COUNT }, (_, i) => i);
const APPUI_LONG_MS = 420;
const CLE_GESTE = 'yamstom.poche.geste';

const gesteConnu = (): boolean => {
  try {
    return localStorage.getItem(CLE_GESTE) !== null;
  } catch {
    return false;
  }
};

export interface DesProps {
  d: ReturnType<typeof useDes>;
  monTour: boolean;
  /** Pousser les dés les lance (relance, ou premier lancer). `null` : rien à lancer. */
  lancer: (() => void) | null;
  /** Le doigt est allé assez loin : lâcher lance. */
  onArme: (arme: boolean) => void;
}

export function Des({ d, monTour, lancer, onArme }: DesProps): JSX.Element {
  const tapis = useRef<HTMLDivElement>(null);
  const geste = useRef<{ x: number; y: number; mode: Mode; garder: boolean; col: number; arme: boolean; long: ReturnType<typeof setTimeout> } | null>(null);
  const faux = useRef(0);
  const [connu, setConnu] = useState(gesteConnu);

  const lever = (px: number) => tapis.current?.style.setProperty('--leve', `${String(px)}px`);

  // Le dernier dé se pose : un petit choc dans la main de qui a lancé.
  useEffect(() => {
    if (d.settled && d.rollId > 0 && monTour && d.started) vibrer(14);
  }, [d.settled, d.rollId]);

  useEffect(() => () => clearTimeout(geste.current?.long), []);

  const colonneDe = (x: number) => {
    const r = tapis.current?.querySelector('.dice-table')?.getBoundingClientRect();
    return r === undefined ? 0 : colonne(x, r.left, r.width);
  };

  const poser = (event: PointerEvent) => {
    if (!event.isPrimary || (!d.guardOpen && lancer === null)) return;
    const col = colonneDe(event.clientX);
    // Un doigt posé longtemps sur un dé prend tous les dés de la même face.
    const face = d.shownDice[col];
    const surDe = (event.target as Element).closest('.die-btn') !== null;
    geste.current = {
      x: event.clientX,
      y: event.clientY,
      mode: 'toucher',
      garder: d.shownKeep[col] !== true,
      col,
      arme: false,
      long: setTimeout(() => {
        if (geste.current?.mode !== 'toucher' || !d.guardOpen || !surDe || face === undefined) return;
        faux.current = performance.now() + 1500;
        geste.current = null;
        vibrer([18, 30, 18]);
        d.onToggleFace(face);
      }, APPUI_LONG_MS),
    };
  };

  const bouger = (event: PointerEvent) => {
    const g = geste.current;
    if (g === null) return;
    const dy = event.clientY - g.y;
    if (g.mode === 'toucher') {
      g.mode = lireGeste(event.clientX - g.x, dy);
      if (g.mode === 'toucher') return;
      clearTimeout(g.long);
      if (g.mode === 'poussee' ? lancer === null : !d.guardOpen) {
        geste.current = null;
        return;
      }
      if (g.mode === 'balayage' && (d.shownKeep[g.col] === true) !== g.garder) d.toggleDie(g.col);
    }
    if (g.mode === 'balayage') {
      const vers = colonneDe(event.clientX);
      if (vers === g.col) return;
      for (const i of balayes(g.col, vers, d.shownKeep, g.garder)) if (i !== g.col) d.toggleDie(i);
      g.col = vers;
      return;
    }
    lever(-soulevement(dy));
    const arme = -dy >= POUSSEE;
    if (arme !== g.arme) {
      g.arme = arme;
      if (arme) vibrer(10);
      onArme(arme);
    }
  };

  const finir = (event: PointerEvent) => {
    const g = geste.current;
    geste.current = null;
    if (g === null) return;
    clearTimeout(g.long);
    if (g.mode === 'toucher') return;
    faux.current = performance.now() + 400;
    lever(0);
    if (g.arme) onArme(false);
    if (event.type === 'pointerup' && g.mode === 'poussee' && g.arme && lancer !== null) {
      vibrer([10, 24, 18]);
      try {
        localStorage.setItem(CLE_GESTE, '1');
      } catch {
        // Stockage refusé : la consigne reviendra.
      }
      setConnu(true);
      lancer();
    }
  };

  const tampon = d.combo === null ? undefined : COMBO_STAMP[d.combo];
  const vide = !d.shownKeep.some(Boolean);

  return (
    <div
      ref={tapis}
      className="yp-des"
      data-ouvert={d.guardOpen || lancer !== null ? 'oui' : 'non'}
      data-testid="tapis-des"
      data-roll-id={d.rollId}
      role="group"
      aria-label="Les dés : touchez un dé pour le ranger dans le casier"
      onPointerDown={poser}
      onPointerMove={bouger}
      onPointerUp={finir}
      onPointerCancel={finir}
      onContextMenu={(event) => event.preventDefault()}
      // Le clic que le navigateur ajoute après un geste ne rejoue pas le dé.
      onClickCapture={(event) => event.detail !== 0 && performance.now() < faux.current && event.stopPropagation()}
    >
      <span className="yp-casier" aria-hidden="true">
        {POSITIONS.map((i) => (
          <i key={i} />
        ))}
        {vide && d.guardOpen && <em>{connu ? 'Touchez ou balayez pour garder' : 'Balayez : garder. Poussez en haut : lancer.'}</em>}
      </span>
      <div className={`dice-table${d.combo === null ? '' : ` is-festive combo-${d.combo}`}`}>
        {POSITIONS.map((i) => (
          <Die
            key={i}
            index={i}
            value={d.shownDice[i] ?? null}
            kept={d.shownKeep[i] === true}
            interactive={d.guardOpen}
            spinning={(monTour ? d.spinning : d.staging) && d.shownKeep[i] !== true}
            rollId={d.rollId}
            rolled={d.shownKept[i] !== true}
            numerals={d.numerals}
            keepInk={d.identity.color}
            onToggle={d.toggleDie}
            onSettled={d.onSettled}
            glowing={d.glowing?.[i] === true}
          />
        ))}
      </div>
      {tampon !== undefined && (
        <span key={d.rollId} className="yp-tampon" aria-hidden="true">
          {tampon}
        </span>
      )}
    </div>
  );
}
