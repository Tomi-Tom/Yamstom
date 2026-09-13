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
    test: {
      server: {
        deps: {
          // Le `dist/` du paquet importe ses voisins sans extension
          // (`./fiches`) : Vite les résout, Node non. Externalisé, le paquet
          // tombe donc sur `Cannot find module` en test ; passé par Vite, il
          // se charge comme dans le navigateur.
          inline: ['@tombp/arcade'],
        },
      },
    },
    server: {
      // Écoute sur toutes les interfaces : en développement, on veut pouvoir
      // ouvrir la table depuis un téléphone du même réseau.
      host: true,
      port: 5176,
      proxy: {
        '/socket.io': {
          target: 'http://localhost:3004',
          ws: true,
        },
      },
    },
  }),
);
