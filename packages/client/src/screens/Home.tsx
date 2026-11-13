/**
 * Accueil : le meuble à tiroirs de la quincaillerie.
 *
 * On entre dans l'atelier par la boutique : un meuble de quincaillier en bois,
 * plein de petits tiroirs étiquetés, devant le panneau perforé où pendent les
 * outils. Deux tiroirs sont tirés : celui où l'on écrit son nom (et d'où l'on
 * ouvre une table), celui où l'on écrit le code d'une table à rejoindre. Les
 * autres sont de la quincaillerie — on peut les entrouvrir, il n'y a que des
 * vis dedans —, sauf « Règles du Yams » et « Réglages », qui ouvrent le carnet.
 *
 * Aucune variante ne se règle ici : elles vivent au salon, sur le bon de
 * réglage, là où les autres joueurs peuvent les lire.
 */

import { BoutonSon, LienArcade } from '@tombp/arcade';
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';

import { DEFAULT_OPTIONS } from '@yamstom/engine';

import { Carnet } from '../atelier/Carnet.js';
import { Signature } from '../components/Signature.js';
import { createTable, joinTable } from '../lib/actions.js';
import { ARCADE_ID, loadName, MAX_NAME_LENGTH } from '../lib/identity.js';
import { CODE_LENGTH } from '../lib/router.js';

export function Home({ initialCode }: { initialCode: string }) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [carnet, setCarnet] = useState<null | 'reglages' | 'regles'>(null);
  const nom = useRef<HTMLInputElement | null>(null);
  const champCode = useRef<HTMLInputElement | null>(null);

  // Un lien d'invitation ouvert dans un onglet déjà sur l'accueil ne recharge
  // pas la page : seul le `#` change. Le tiroir du code se remplit alors.
  useEffect(() => {
    if (initialCode === '') return;
    setCode(initialCode);
  }, [initialCode]);

  const trimmed = name.trim();
  const codeOk = code.trim().length === CODE_LENGTH;

  const ouvrir = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (trimmed.length === 0) {
      nom.current?.focus();
      return;
    }
    setBusy(true);
    await createTable(trimmed, DEFAULT_OPTIONS);
    setBusy(false);
  };

  const rejoindre = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (trimmed.length === 0) {
      nom.current?.focus();
      return;
    }
    if (!codeOk) {
      champCode.current?.focus();
      return;
    }
    setBusy(true);
    await joinTable(code, trimmed);
    setBusy(false);
  };

  return (
    <div data-testid="tapis-accueil" className="quincaillerie">
      <div className="quinc-mur" aria-hidden="true">
        <Outils />
      </div>
      <div className="quinc-lumiere" aria-hidden="true" />

      <div className="quinc-coin">
        <LienArcade id={ARCADE_ID} />
        <BoutonSon />
      </div>

      <main className="meuble">
        <header className="meuble__fronton">
          <h1 className="meuble__nom">Yamstom</h1>
        </header>
        <p className="meuble__sous">Quincaillerie de dés, de 2 à 6 joueurs</p>

        <div className="tiroirs">
          <Tiroir etiquette="Dés en buis" contenu="buis" />
          <Tiroir etiquette="Gobelets cuir" contenu="vide" />
          <Tiroir etiquette="Vis 4 × 30" contenu="vis" />

          <form className="tiroir tiroir--ouvert tiroir--nom" onSubmit={(e) => void ouvrir(e)}>
            <label className="etiquette etiquette--champ" htmlFor="pseudo">
              <span>Votre nom</span>
              <input
                id="pseudo"
                ref={nom}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoFocus={initialCode === ''}
                placeholder="Jean-Mi"
                autoComplete="nickname"
              />
            </label>
            <button type="submit" className="tiroir-bouton" disabled={busy}>
              Ouvrir la table
            </button>
            <p className="tiroir-note">Vous serez l’hôte : variantes, robots, lancement.</p>
          </form>

          <form
            className={`tiroir tiroir--ouvert tiroir--code${initialCode !== '' ? ' tiroir--invite' : ''}`}
            onSubmit={(e) => void rejoindre(e)}
          >
            <label className="etiquette etiquette--champ" htmlFor="code">
              <span>Code de la table</span>
              <input
                id="code"
                ref={champCode}
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, CODE_LENGTH))}
                placeholder="ABCD"
                autoComplete="off"
                spellCheck={false}
                autoFocus={initialCode !== ''}
                className="etiquette__code"
              />
            </label>
            <button type="submit" className="tiroir-bouton tiroir-bouton--bleu" disabled={busy}>
              Rejoindre la table
            </button>
          </form>

          <div className="tiroir tiroir--bouton">
            <button type="button" className="etiquette etiquette--bouton" onClick={() => setCarnet('regles')}>
              Règles du Yams
            </button>
            <i className="poignee" aria-hidden="true" />
          </div>

          <div className="tiroir tiroir--bouton">
            <button type="button" className="etiquette etiquette--bouton" onClick={() => setCarnet('reglages')}>
              Réglages
            </button>
            <i className="poignee" aria-hidden="true" />
          </div>
          <Tiroir etiquette="Crayons HB" contenu="crayons" />
          <Tiroir etiquette="Divers" contenu="vide" />
        </div>
        <Signature className="meuble__signature" />
      </main>

      {carnet !== null && <Carnet onClose={() => setCarnet(null)} onglet={carnet} />}
    </div>
  );
}

/**
 * Un tiroir de quincaillerie : il s'entrouvre quand on le tire, et montre ce
 * qu'il contient. Rien d'autre — c'est la personnalité du meuble, pas un menu.
 */
function Tiroir({ etiquette, contenu }: { etiquette: string; contenu: 'buis' | 'vis' | 'crayons' | 'vide' }): JSX.Element {
  const [ouvert, setOuvert] = useState(false);
  return (
    <div className={`tiroir tiroir--deco${ouvert ? ' tiroir--tire' : ''}`}>
      <button
        type="button"
        className="tiroir__facade"
        aria-expanded={ouvert}
        aria-label={`Tiroir « ${etiquette} »`}
        onClick={() => setOuvert((o) => !o)}
      >
        <span className="etiquette" aria-hidden="true">
          {etiquette}
        </span>
        <i className="poignee" aria-hidden="true" />
      </button>
      <span className={`tiroir__fond tiroir__fond--${contenu}`} aria-hidden="true" />
    </div>
  );
}

/** Le panneau perforé et ses outils, dessinés à la main. */
function Outils(): JSX.Element {
  return (
    <svg className="quinc-outils" viewBox="0 0 1920 780" preserveAspectRatio="xMidYMin slice">
      {/* Équerre de menuisier */}
      <g transform="translate(120 120) rotate(-8)">
        <path d="M0 0 h26 v300 h160 v26 h-186z" fill="#c9ced3" stroke="#6b7178" strokeWidth="3" />
        <path d="M0 0 h26 v300" fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth="2" />
        {Array.from({ length: 14 }, (_, i) => (
          <line key={i} x1="0" x2={i % 2 ? 8 : 14} y1={20 + i * 20} y2={20 + i * 20} stroke="#4a4f55" strokeWidth="2" />
        ))}
      </g>
      {/* Scie égoïne */}
      <g transform="translate(1660 90) rotate(12)">
        <path d="M0 40 L260 0 L270 70 L10 90z" fill="#b9bfc5" stroke="#5c6167" strokeWidth="3" />
        <path d="M10 90 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -10" fill="none" stroke="#5c6167" strokeWidth="2" />
        <path d="M-90 30 q-20 40 20 60 h90 l-20 -80z" fill="#8a4f24" stroke="#4e2a10" strokeWidth="3" />
        <ellipse cx="-50" cy="58" rx="22" ry="14" fill="#2a1a0e" />
      </g>
      {/* Marteau */}
      <g transform="translate(1560 360) rotate(-20)">
        <rect x="0" y="0" width="24" height="230" rx="8" fill="#c48a4a" stroke="#6e4826" strokeWidth="3" />
        <path d="M-40 -30 h100 v34 h-100z" fill="#4a4f55" stroke="#2a2d31" strokeWidth="3" />
        <path d="M60 -30 q30 0 40 -20 l-6 40 q-10 14 -34 14z" fill="#4a4f55" stroke="#2a2d31" strokeWidth="3" />
      </g>
      {/* Mètre pliant */}
      <g transform="translate(250 520) rotate(4)">
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`rotate(${i % 2 ? 8 : -8} ${i * 64} 0) translate(${i * 64} 0)`}>
            <rect width="66" height="20" fill="#e9b824" stroke="#a37a0f" strokeWidth="2" />
            {[10, 20, 30, 40, 50].map((x) => (
              <line key={x} x1={x} x2={x} y1="0" y2={x === 30 ? 10 : 6} stroke="#3a2a0c" strokeWidth="1.5" />
            ))}
          </g>
        ))}
      </g>
    </svg>
  );
}
