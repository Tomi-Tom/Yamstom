import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import { configVitestRendu } from '@tombp/arcade/test';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(
  // Le socle de test de rendu de la collection : jsdom, les doublures de
  // `matchMedia` et d'`AudioContext`, le nettoyage entre deux tests. Les tests
  // purs (`lib/*.test.ts`) tournent dans le même environnement : jsdom ne leur
  // coûte rien de mesurable, et un seul environnement vaut mieux que deux
  // règles de nommage.
  configVitestRendu({
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@yamstom/engine': resolve('../engine/src/index.ts'),
        '@': resolve('./src'),
      },
    },
    server: {
      // Écoute sur toutes les interfaces : en développement, on veut pouvoir
      // ouvrir la table depuis un téléphone du même réseau.
      host: true,
      port: 5176,
      proxy: {
        // Le salon local (`npm run dev`, port 3006) : le client vise l'origine
        // de la page en développement, Vite fait le reste.
        '/ws': {
          target: 'ws://localhost:3006',
          ws: true,
        },
      },
    },
  }),
);
