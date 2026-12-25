import { defineConfig } from 'vite';

// GitHub Pages serves a project repo at /<repo>/; change this if the repo is not named squish-lab.
export default defineConfig({
  base: process.env.NODE_ENV === 'production' ? '/squish-lab/' : '/',
  server: {
    port: 8080,
  },
  build: {
    outDir: 'dist',
  },
});
