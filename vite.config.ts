import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(import.meta.dirname, 'client'),
  // Relative URLs so the same build runs inside the native apps and from any web sub-path.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'client/src') } },
  build: {
    outDir: process.env.WEB_OUT ?? path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
    // `npm run build:web` makes one script and stylesheet with fixed names, so a web host keeps a handful
    // of files that each new release overwrites (the default build splits Babylon's shaders into ~150 chunks).
    rollupOptions: process.env.WEB_SINGLE
      ? { output: { inlineDynamicImports: true, entryFileNames: 'assets/open-skies.js', assetFileNames: 'assets/open-skies[extname]' } }
      : undefined,
    chunkSizeWarningLimit: 6000,
  },
});
