import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig({
  plugins: [
    react(),
    // What pdf.js loads at run time; see services/pdfRenderer.ts.
    viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((name) => ({
        src: `node_modules/pdfjs-dist/${name}/*`,
        dest: `pdfjs/${name}`,
        rename: { stripBase: true },
      })),
    }),
  ],
  base: '/nostr-slide-view/',
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  server: {
    port: 3000,
  },
});
