import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

import '@testing-library/jest-dom/vitest';

// `test.globals` reste à `false` (les tests purs n'en ont pas besoin) : sans
// cet appel explicite, le nettoyage automatique de testing-library ne
// s'enregistre pas, et le DOM d'un test de rendu reste monté pour le suivant.
afterEach(() => {
  cleanup();
});
