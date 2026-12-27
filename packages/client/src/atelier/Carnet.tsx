/**
 * Le carnet de l'atelier : le menu, la pause et l'aide en un seul objet.
 *
 * Un carnet à spirale tiré de la poche du tablier et posé sur l'établi, avec
 * ses onglets de carton : « Réglages » (le rendu et les chiffres sur les
 * dés), « Règles » (le Yams en une page), et la sortie. Même papier, même
 * encre, même crayon que la fiche de marque.
 *
 * La partie ne s'arrête pas pendant qu'on le lit — un Yams en ligne n'a pas de
 * pause, les autres jouent — mais la table reste visible derrière, et Échap le
 * referme.
 */

import { useEffect, useRef, useState, type JSX } from 'react';

import { DiceNumeralsToggle } from '../screens/Lobby.js';
import { NOMS, qualite, useQualite, type Choix } from '../lib/qualite/index.js';

export interface CarnetProps {
  onClose: () => void;
  /** En partie : la sortie demande confirmation et laisse un robot finir. */
  enPartie?: boolean;
  onQuitter?: () => void;
  /** La page ouverte d'abord. */
  onglet?: 'reglages' | 'regles';
}

const ONGLETS = [
  { id: 'reglages', label: 'Réglages' },
  { id: 'regles', label: 'Règles' },
] as const;

export function Carnet({ onClose, enPartie = false, onQuitter, onglet: premier = 'reglages' }: CarnetProps): JSX.Element {
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number]['id']>(premier);
  const [sortie, setSortie] = useState(false);
  const fermer = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    fermer.current?.focus({ preventScroll: true });
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [onClose]);

  return (
    <div className="carnet-voile" role="dialog" aria-modal="true" aria-label="Le carnet de l’atelier">
      <button type="button" className="carnet-voile__fond" aria-label="Refermer le carnet" onClick={onClose} tabIndex={-1} />
      <div className="carnet">
        <div className="carnet__spirale" aria-hidden="true" />
        <div className="carnet__onglets" role="tablist" aria-label="Pages du carnet">
          {ONGLETS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={onglet === o.id}
              className="carnet__onglet"
              onClick={() => setOnglet(o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="carnet__page">
          <header className="carnet__tete">
            <p className="carnet__titre">{onglet === 'reglages' ? 'Réglages' : 'Le Yams en une page'}</p>
            <button ref={fermer} type="button" className="carnet__fermer" onClick={onClose}>
              Reprendre
            </button>
          </header>

          {onglet === 'reglages' ? (
            <div className="carnet__contenu">
              <RenduChoix />
              <div className="carnet__bloc">
                <p className="carnet__legende">Votre écran</p>
                <DiceNumeralsToggle />
              </div>
              {enPartie && onQuitter && (
                <div className="carnet__bloc">
                  <p className="carnet__legende">Partir</p>
                  {sortie ? (
                    <p className="carnet__sortie">
                      Un robot finira votre grille.{' '}
                      <button type="button" className="carnet__bouton carnet__bouton--rouge" onClick={onQuitter}>
                        Oui, partir
                      </button>{' '}
                      <button type="button" className="carnet__bouton" onClick={() => setSortie(false)}>
                        Rester
                      </button>
                    </p>
                  ) : (
                    <button type="button" className="carnet__bouton" onClick={() => setSortie(true)}>
                      Quitter la partie
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <Regles />
          )}
        </div>
      </div>
    </div>
  );
}

/** Le rendu de la table : automatique, ou imposé. Le choix vaut tout de suite et se retient. */
export function RenduChoix(): JSX.Element {
  const { choix, palier, mouvement } = useQualite();
  const options: { id: Choix; label: string; detail: string }[] = [
    { id: 'auto', label: `Auto (${NOMS[palier]})`, detail: 'mesuré sur votre machine' },
    { id: 'bas', label: NOMS.bas, detail: 'dés en relief CSS, établi cuit à mi-résolution' },
    { id: 'moyen', label: NOMS.moyen, detail: 'dés en buis 3D, ombres douces de la lampe' },
    { id: 'haut', label: NOMS.haut, detail: 'dés suréchantillonnés, sciure dans le faisceau' },
  ];
  return (
    <fieldset className="carnet__bloc carnet__rendu">
      <legend className="carnet__legende">Rendu</legend>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className="carnet__case"
          aria-pressed={choix === o.id}
          onClick={() => qualite().choisir(o.id)}
        >
          <span className="carnet__coche" aria-hidden="true" />
          <span className="carnet__case-texte">
            <span className="carnet__case-nom">{o.label}</span>
            <span className="carnet__case-detail">{o.detail}</span>
          </span>
        </button>
      ))}
      {mouvement === 'reduit' && (
        <p className="carnet__note">Mouvement réduit demandé par votre système : les dés se posent sans rouler.</p>
      )}
    </fieldset>
  );
}

export function Regles(): JSX.Element {
  return (
    <div className="carnet__contenu carnet__regles">
      <p>
        <b>Cinq dés, trois lancers.</b> À chaque tour, on lance les cinq dés, puis on peut relancer deux fois
        ceux qu’on veut. Touchez un dé pour le ranger dans le casier : il ne roulera plus.
      </p>
      <p>
        <b>Une case par tour.</b> Après le dernier lancer (ou avant), on inscrit sa main dans une case libre de
        sa colonne. Si rien ne va, on barre une case : zéro, et deux clics pour être sûr.
      </p>
      <p>
        <b>En haut</b>, les as aux six : la somme des dés de cette face. 63 points ou plus en haut donnent une
        prime de 35.
      </p>
      <p>
        <b>En bas</b> : brelan et carré (somme des dés), full (25), petite suite de quatre (30), grande suite
        de cinq (40), Yams, cinq dés pareils (50), et la chance (somme).
      </p>
      <p>
        <b>Treize tours</b>, et le plus gros total gagne. Les chiffres pâles hachurés dans une colonne disent ce
        que la main en cours y rapporterait : un calcul, pas un conseil.
      </p>
    </div>
  );
}
