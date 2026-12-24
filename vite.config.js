import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { serviceWorker } from './web/swBuild.js';

// The website lives in web/ and is built into dist/, which Express serves.
export default defineConfig({
  root: 'web',
  plugins: [react(), serviceWorker()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0, // inline files would be refused by our security rules
  },
  // While developing, Vite serves the pages and passes these on to our server.
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
