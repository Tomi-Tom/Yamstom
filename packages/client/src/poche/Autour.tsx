/**
 * Autour d'un seul téléphone : qui joue, quelles règles, et c'est parti.
 * Les prénoms restent sur l'appareil d'une fois sur l'autre.
 */

import { useState, type CSSProperties, type JSX } from 'react';

import { OPTION_LIST, seatOf } from '../anim/tokens.js';
import { goHome } from '../lib/router.js';
import { commencerIci } from '../local/index.js';
import { garderTablee, tableeGardee } from '../local/memoire.js';
import { nommer, PLACES_MAX, robotLibre, type PlaceLocale } from '../local/table.js';
import { DEFAULT_OPTIONS } from '@yamstom/engine';
import { Bon } from './Bon.js';
import { Fond } from './Fond.js';
import { vibrer } from './telephone.js';
import './poche.css';

export function Autour(): JSX.Element {
  const [{ places, options }, setTablee] = useState(tableeGardee);
  const poser = (suite: PlaceLocale[]) => setTablee({ places: suite, options });
  const personnes = places.filter((place) => !place.robot).length;
  const ecarts = OPTION_LIST.filter((o) => options[o.id] !== DEFAULT_OPTIONS[o.id]).map((o) => (options[o.id] ? o.label : `sans ${o.label.toLowerCase()}`));

  return (
    <main className="yp yp-salon">
      <Fond />
      <header className="yp-tete">
        <button type="button" className="yp-bouton yp-bouton--papier" onClick={goHome}>
          Retour
        </button>
        <h1>Un seul téléphone</h1>
      </header>

      <ul className="yp-inscrits">
        {places.map((place, rang) => {
          const id = seatOf(rang);
          return (
            <li key={rang} style={{ '--siege': id.color, '--siege-mot': id.shade } as CSSProperties}>
              <i aria-hidden="true">{id.mark}</i>
              {place.robot ? (
                <span>
                  {place.nom}
                  <small>robot</small>
                </span>
              ) : (
                <input
                  value={place.nom}
                  maxLength={12}
                  placeholder={`Joueur ${String(rang + 1)}`}
                  aria-label={`Prénom du joueur ${String(rang + 1)}`}
                  autoCapitalize="words"
                  autoComplete="off"
                  enterKeyHint="next"
                  spellCheck={false}
                  onChange={(event) => poser(places.map((p, i) => (i === rang ? { ...p, nom: event.target.value } : p)))}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    const champs = [...document.querySelectorAll<HTMLInputElement>('.yp-inscrits input')];
                    const suivant = champs[champs.indexOf(event.currentTarget) + 1];
                    if (suivant === undefined) event.currentTarget.blur();
                    else suivant.focus();
                  }}
                />
              )}
              {places.length > 2 && (
                <button
                  type="button"
                  onClick={() => poser(places.filter((_, i) => i !== rang))}
                  aria-label={`Retirer ${place.nom === '' ? `le joueur ${String(rang + 1)}` : place.nom}`}
                >
                  Retirer
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {places.length < PLACES_MAX && (
        <div className="yp-ajouts">
          <button type="button" className="yp-bouton yp-bouton--papier" onClick={() => poser([...places, { nom: '', robot: false }])}>
            Quelqu’un en plus
          </button>
          <button type="button" className="yp-bouton yp-bouton--papier" onClick={() => poser([...places, { nom: robotLibre(places), robot: true }])}>
            Un robot en plus
          </button>
        </div>
      )}

      <Bon
        options={options}
        resume={ecarts.length > 0 ? ecarts.join(' · ') : 'réglages par défaut'}
        editable
        minuterie={false}
        onChange={(patch) => setTablee({ places, options: { ...options, ...patch } })}
      />

      <footer className="yp-pied">
        <button
          type="button"
          className="yp-depart"
          disabled={personnes === 0}
          onClick={() => {
            vibrer(16);
            garderTablee({ places, options });
            commencerIci(nommer(places), options);
          }}
        >
          {personnes === 0 ? 'Il faut quelqu’un' : 'Lancer la partie'}
        </button>
      </footer>
    </main>
  );
}
