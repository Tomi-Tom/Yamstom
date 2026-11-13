import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@tombp/arcade/arcade.css';

import { applyZTokens } from './anim/tokens.js';
import { App } from './App.js';
import { qualite } from './lib/qualite/index.js';
import { armerPremierGeste } from './audio/bruitages.js';
import { brancherSons } from './audio/declencheurs.js';
import { useStore } from './lib/store.js';
import './styles.css';
import './atelier/atelier.css';

// Les calques de l'écran : une seule table (`Z`), publiée en variables CSS.
applyZTokens();

/*
 * Le palier de rendu (Économie, Équilibré, Splendide) : estimé tout de suite,
 * mesuré une seconde et demie plus tard, surveillé ensuite. Un changement
 * décidé par l'automatique attend que la table soit calme : aucun dé en l'air,
 * aucune fête de Yams en cours.
 */
qualite({
  estCalme: () => {
    const state = useStore.getState();
    return state.settledRollId >= state.rollId && document.documentElement.dataset.fete === undefined;
  },
}).demarrer();
// Les sons : rien n'est chargé avant le premier geste (l'accueil ne coûte aucun
// octet audio), et ils suivent ensuite le magasin, au rythme de l'écran.
armerPremierGeste();
brancherSons(useStore);

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Point de montage introuvable : #root');
}

createRoot(container).render(
  <StrictMode>
    {/* `reducedMotion="user"` neutralise les animations de transformation pour
        qui a demandé moins de mouvement au niveau du système. La file, elle,
        raccourcit les temps de pose sans supprimer d'étape : les deux réglages
        se complètent, et aucun des deux ne retire une information. */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
