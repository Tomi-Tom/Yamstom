/**
 * La fiche de marque d'un joueur, entière, sans rien à faire défiler : la partie
 * haute à gauche, la basse à droite.
 *
 * Le doigt **vise** : la case touchée se nomme au-dessus de lui, glisser corrige,
 * lâcher inscrit, sortir de la fiche annule. Une case à zéro demande deux fois.
 */

import { useEffect, useRef, useState, type JSX, type PointerEvent } from 'react';

import { FACE_OF, isUpperSlot, UPPER_BONUS_POINTS, type GameView, type Sheet, type Slot } from '@yamstom/engine';

import { lowerOf, seatOf, SLOT_COPY, slotRule, upperOf } from '../anim/tokens.js';
import { formatPace, upperPace } from '../lib/store.js';
import { cellTone, gaugeRatio, slotPhrase } from '../lib/table.js';
import { vibrer } from './telephone.js';

const POINTS: Record<number, readonly number[]> = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

export interface FicheProps {
  game: GameView;
  siege: number;
  nom: string;
  sheet: Sheet;
  /** On peut inscrire maintenant : c'est mon tour, et les dés sont posés. */
  ouverte: boolean;
  /** Les dés sont posés : l'aperçu se lit. */
  lisible: boolean;
  /** Plus de lancer : il ne reste que la fiche. */
  forte: boolean;
  armed: Slot | null;
  forced: Slot | null;
  inked: { seat: number; slot: Slot; id: number } | null;
  celebratingSlot: Slot | null;
  onActivate: (slot: Slot) => void;
}

export function Fiche(props: FicheProps): JSX.Element {
  const { game, siege, nom, sheet, ouverte } = props;
  const [visee, setVisee] = useState<Slot | null>(null);
  const cadre = useRef<HTMLElement>(null);
  const suivi = useRef(false);
  const faux = useRef(0);
  const hautes = upperOf(game.slots);
  const basses = lowerOf(game.slots);
  const pace = upperPace(sheet);
  const acquis = game.players[siege]?.upperBonus === true && pace.total >= pace.threshold;

  useEffect(() => {
    if (ouverte) return;
    suivi.current = false;
    setVisee(null);
  }, [ouverte]);

  const sous = (event: PointerEvent): Slot | null => {
    const el = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-case]');
    if (el === null || el === undefined || !cadre.current?.contains(el) || el.dataset.ouverte !== 'oui') return null;
    return el.dataset.case as Slot;
  };
  const viser = (slot: Slot | null) => {
    if (slot === visee) return;
    if (slot !== null) vibrer(6);
    setVisee(slot);
  };

  const vise = visee === null ? null : (game.preview[visee] ?? 0);

  return (
    <section
      ref={cadre}
      key={siege}
      className="yp-fiche"
      aria-label={`La fiche de ${nom}`}
      data-ouverte={ouverte ? 'oui' : 'non'}
      data-forte={props.forte ? 'oui' : 'non'}
      onPointerDown={(event) => {
        if (!event.isPrimary || !ouverte) return;
        suivi.current = true;
        viser(sous(event));
      }}
      onPointerMove={(event) => suivi.current && viser(sous(event))}
      onPointerUp={(event) => {
        if (!suivi.current) return;
        suivi.current = false;
        faux.current = performance.now() + 500;
        const slot = sous(event);
        setVisee(null);
        if (slot === null) return;
        vibrer((game.preview[slot] ?? 0) === 0 ? 8 : 20);
        props.onActivate(slot);
      }}
      onPointerCancel={() => {
        suivi.current = false;
        setVisee(null);
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="yp-colonne">
        {hautes.map((slot) => (
          <Case key={slot} slot={slot} {...props} visee={visee === slot} faux={faux} />
        ))}
        <p className="yp-prime" data-acquise={acquis ? 'oui' : 'non'}>
          <span className="yp-prime-jauge" aria-hidden="true" style={{ scale: `${String(gaugeRatio(pace))} 1` }} />
          {game.options.bonusSuperieur ? (
            <>
              <b>{acquis ? `Prime +${String(UPPER_BONUS_POINTS)}` : `${String(pace.total)} sur ${String(pace.threshold)}`}</b>
              <small>{acquis ? 'acquise' : pace.filled === 0 ? `prime de ${String(UPPER_BONUS_POINTS)}` : pace.pace === 0 ? 'au rythme' : formatPace(pace).replace(', le bonus s’éloigne', ' de retard').replace('-', '')}</small>
            </>
          ) : (
            <b>En haut : {pace.total}</b>
          )}
        </p>
      </div>
      <div className="yp-colonne">
        {basses.map((slot) => (
          <Case key={slot} slot={slot} {...props} visee={visee === slot} faux={faux} />
        ))}
      </div>
      {visee !== null && (
        <p className="yp-visee" aria-hidden="true">
          <b>
            {vise === 0 ? 'Barrer ' : ''}
            {SLOT_COPY[visee].label}
            <span>{vise}</span>
          </b>
          <small>{slotRule(visee, game.options)}</small>
        </p>
      )}
    </section>
  );
}

function Case({
  slot,
  game,
  siege,
  sheet,
  ouverte,
  lisible,
  armed,
  forced,
  inked,
  celebratingSlot,
  visee,
  faux,
  onActivate,
}: FicheProps & { slot: Slot; visee: boolean; faux: { current: number } }): JSX.Element {
  const value = sheet[slot];
  const preview = lisible && siege === game.previewSeat && value === undefined ? game.preview[slot] : undefined;
  const tone = cellTone(value, preview);
  const live = ouverte && value === undefined && game.writable.includes(slot);
  const arme = armed === slot;
  const encre = inked !== null && inked.seat === siege && inked.slot === slot ? inked.id : null;
  const nom = slotPhrase(slot);

  const dedans = (
    <>
      <span className="yp-case-nom">
        {isUpperSlot(slot) && (
          <span className="face-mini" aria-hidden="true">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => (
              <span key={c} className={POINTS[FACE_OF[slot]]?.includes(c) === true ? '' : 'is-empty'} />
            ))}
          </span>
        )}
        {arme ? 'Barrer ?' : SLOT_COPY[slot].label}
      </span>
      <span key={encre ?? 'pose'} className={`yp-valeur${encre === null ? '' : ' ink-write'}`} data-ton={tone}>
        {arme ? 'Encore' : (value ?? preview ?? '')}
      </span>
    </>
  );
  const commun = {
    'data-case': slot,
    'data-ouverte': live ? 'oui' : 'non',
    'data-ton': tone,
    'data-visee': visee ? 'oui' : 'non',
    'data-office': forced === slot ? 'oui' : undefined,
    'data-fete': celebratingSlot === slot && encre !== null ? 'oui' : undefined,
    style: { ['--encre' as string]: seatOf(siege).shade },
    className: 'yp-case',
  };

  if (!live) {
    return (
      <p {...commun} aria-label={`${SLOT_COPY[slot].label} : ${value === undefined ? 'libre' : value === 0 ? 'barrée' : `${String(value)} points`}`}>
        {dedans}
      </p>
    );
  }
  return (
    <button
      {...commun}
      type="button"
      data-armed={arme ? 'true' : undefined}
      aria-label={arme ? `Confirmer : barrer ${nom}, 0 point` : tone === 'barrer' ? `Barrer ${nom}, 0 point` : `Inscrire ${String(preview ?? 0)} dans ${nom}`}
      // Le doigt a déjà inscrit au lâcher ; le clavier et les aides techniques passent ici.
      onClick={(event) => {
        if (event.detail !== 0 && performance.now() < faux.current) return;
        onActivate(slot);
      }}
    >
      {dedans}
    </button>
  );
}
