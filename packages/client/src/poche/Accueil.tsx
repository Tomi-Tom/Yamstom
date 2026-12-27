/**
 * L'accueil au téléphone : le meuble de la quincaillerie, tenu d'une main.
 *
 * Le fronton en haut, l'étiquette à son nom, et les tiroirs sous le pouce :
 * chacun son téléphone, un seul pour tous, un code reçu. Règles et réglages sont
 * dans les petits tiroirs du bas.
 */

import { LienArcade, BoutonSon } from '@tombp/arcade';
import { useEffect, useRef, useState, type JSX } from 'react';

import { DEFAULT_OPTIONS } from '@yamstom/engine';

import { Signature } from '../components/Signature.js';
import { createTable, joinTable } from '../lib/actions.js';
import { ARCADE_ID, loadName, MAX_NAME_LENGTH, saveName } from '../lib/identity.js';
import { CODE_LENGTH, goIci } from '../lib/router.js';
import { useStore } from '../lib/store.js';
import { partieGardee } from '../local/memoire.js';
import { PageDesRegles, Reglages } from './CarnetPoche.js';
import { useTiroir, vibrer } from './telephone.js';
import { Volet } from './Volet.js';
import './poche.css';

/** Les lettres que le salon tire pour ses codes. */
const LETTRES = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function Accueil({ initialCode }: { initialCode: string }): JSX.Element {
  const [name, setName] = useState(loadName);
  const [busy, setBusy] = useState(false);
  const [reclame, setReclame] = useState(false);
  const [gardee] = useState(partieGardee);
  const champ = useRef<HTMLInputElement>(null);
  const tiroir = useTiroir<'code' | 'regles' | 'reglages'>();
  const horsLigne = useHorsLigne();
  const nom = name.trim();

  /** Sans nom sur l'étiquette, on ne grise rien : on montre l'étiquette. */
  const avecNom = (faire: () => Promise<unknown>) => {
    if (busy) return;
    if (nom === '') {
      setReclame(true);
      champ.current?.focus();
      return;
    }
    vibrer(12);
    setBusy(true);
    void faire().finally(() => setBusy(false));
  };

  return (
    <main className="yp yp-accueil">
      <header className="yp-fronton">
        <div>
          <LienArcade id={ARCADE_ID} />
          <BoutonSon />
        </div>
        <h1>Yamstom</h1>
        <p>Quincaillerie de dés, de 2 à 6 joueurs</p>
      </header>

      <span className="yp-vitrine" aria-hidden="true">
        <span>
          {[1, 2, 3, 4, 5].map((face) => (
            <i key={face} data-face={face} />
          ))}
        </span>
      </span>

      <label className="yp-nom" data-reclame={reclame && nom === '' ? 'oui' : 'non'}>
        <span>{reclame && nom === '' ? 'Écrivez votre nom ici, d’abord' : 'Votre nom'}</span>
        <input
          ref={champ}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Jean-Mi"
          autoComplete="nickname"
          autoCapitalize="words"
          enterKeyHint="done"
          spellCheck={false}
        />
      </label>

      <nav className="yp-tiroirs" aria-label="Jouer">
        {initialCode !== '' && (
          <button type="button" className="yp-tiroir yp-tiroir--invite" disabled={busy} onClick={() => avecNom(() => joinTable(initialCode, nom))}>
            <b>Rejoindre la table {initialCode}</b>
            <small>on vous y attend</small>
          </button>
        )}
        <button type="button" className="yp-tiroir yp-tiroir--vert" disabled={busy} onClick={() => avecNom(() => createTable(nom, DEFAULT_OPTIONS))}>
          <b>Chacun le sien</b>
          <small>ouvrir une table</small>
        </button>
        <button
          type="button"
          className="yp-tiroir yp-tiroir--jaune"
          onClick={() => {
            if (nom !== '') saveName(nom);
            vibrer(12);
            goIci();
          }}
        >
          <b>Un seul téléphone</b>
          <small>{gardee === null ? 'on se le passe' : 'reprendre la partie'}</small>
        </button>
        <button type="button" className="yp-tiroir yp-tiroir--petit" onClick={() => tiroir.ouvrir('code')}>
          <b>J’ai un code</b>
        </button>
        <button type="button" className="yp-tiroir yp-tiroir--petit" onClick={() => tiroir.ouvrir('regles')}>
          <b>Règles</b>
        </button>
        <button type="button" className="yp-tiroir yp-tiroir--petit" onClick={() => tiroir.ouvrir('reglages')}>
          <b>Réglages</b>
        </button>
      </nav>

      {horsLigne && (
        <p className="yp-hors-ligne" role="status">
          Pas de réseau : jouez sur ce téléphone.
        </p>
      )}

      {tiroir.ouvert === 'code' && (
        <Volet titre="Code de la table" onFermer={() => tiroir.fermer()}>
          <Casse onCode={(code) => tiroir.fermer(() => avecNom(() => joinTable(code, nom)))} />
        </Volet>
      )}
      {tiroir.ouvert === 'regles' && (
        <Volet titre="Le Yams en une page" onFermer={() => tiroir.fermer()}>
          <PageDesRegles />
        </Volet>
      )}
      {tiroir.ouvert === 'reglages' && (
        <Volet titre="Réglages" onFermer={() => tiroir.fermer()}>
          <Reglages />
          <Signature className="yp-signature" />
        </Volet>
      )}
    </main>
  );
}

/** Le casier à lettres : celles des tables, et elles seules, sans ouvrir le clavier. */
function Casse({ onCode }: { onCode: (code: string) => void }): JSX.Element {
  const [code, setCode] = useState('');
  const prendre = (lettre: string) => {
    if (code.length >= CODE_LENGTH) return;
    const suite = code + lettre;
    vibrer(8);
    setCode(suite);
    if (suite.length === CODE_LENGTH) setTimeout(() => onCode(suite), 260);
  };
  return (
    <div className="yp-casse">
      <p role="status" aria-label={code === '' ? 'Aucune lettre' : `Code : ${code.split('').join(' ')}`}>
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <span key={i}>{code[i] ?? ''}</span>
        ))}
        <button type="button" onClick={() => setCode(code.slice(0, -1))} disabled={code === ''} aria-label="Effacer la dernière lettre">
          ⌫
        </button>
      </p>
      <div>
        {LETTRES.split('').map((lettre) => (
          <button key={lettre} type="button" onClick={() => prendre(lettre)}>
            {lettre}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Vrai quand le salon ne répond vraiment pas : l'ouverture normale prend un instant. */
function useHorsLigne(): boolean {
  const connected = useStore((s) => s.connected);
  const [patience, setPatience] = useState(false);
  useEffect(() => {
    if (connected) {
      setPatience(false);
      return;
    }
    const id = setTimeout(() => setPatience(true), 2500);
    return () => clearTimeout(id);
  }, [connected]);
  return !connected && patience;
}
