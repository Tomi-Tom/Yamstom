import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@yamstom/engine': resolve('../engine/src/index.ts'),
      '@': resolve('./src'),
    },
  },
  test: {
    // Les tests purs (lib/*.test.ts) restent en `node`, plus rapides ; seuls
    // les tests de rendu déclarent leur besoin de DOM, par nom de fichier.
    environment: 'node',
    environmentMatchGlobs: [['src/**/*.render.test.tsx', 'jsdom']],
    setupFiles: ['./src/test/setup.ts'],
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
});
