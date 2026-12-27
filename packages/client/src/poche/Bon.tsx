/** Le bon de réglage : la règle de la table en une ligne, et le détail dans un volet. */

import type { JSX } from 'react';

import type { RoomOptions } from '@yamstom/engine';

import { OPTION_GROUPS } from '../anim/tokens.js';
import { TurnClockPicker, VariantToggle } from '../screens/Lobby.js';
import { useTiroir } from './telephone.js';
import { Volet } from './Volet.js';

export function Bon({
  options,
  resume,
  editable,
  minuterie = true,
  onChange,
}: {
  options: RoomOptions;
  resume: string;
  editable: boolean;
  /** Autour d'un seul téléphone, personne ne court après le temps. */
  minuterie?: boolean;
  onChange: (patch: Partial<RoomOptions>) => void;
}): JSX.Element {
  const tiroir = useTiroir<'bon'>();
  return (
    <>
      <button type="button" className="yp-bon" onClick={() => tiroir.ouvrir('bon')}>
        <span>
          <b>Règles de la maison</b>
          <small>{resume}</small>
        </span>
        <u>{editable ? 'Régler' : 'Lire'}</u>
      </button>
      {tiroir.ouvert === 'bon' && (
        <Volet titre="Bon de réglage" onFermer={() => tiroir.fermer()}>
          {!editable && <p>Réglé par l’hôte. Tout se fige au lancement de la partie.</p>}
          {OPTION_GROUPS.map((groupe) => (
            <fieldset key={groupe.id} className="yp-groupe">
              <legend>{groupe.title}</legend>
              {groupe.options.map((o) => (
                <VariantToggle key={o.id} id={o.id} label={o.label} hint={o.hint} options={options} editable={editable} onChange={onChange} />
              ))}
            </fieldset>
          ))}
          {minuterie && <TurnClockPicker options={options} editable={editable} />}
        </Volet>
      )}
    </>
  );
}
