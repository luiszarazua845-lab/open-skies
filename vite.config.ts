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
  build: { outDir: path.resolve(import.meta.dirname, 'dist/public'), emptyOutDir: true },
});
