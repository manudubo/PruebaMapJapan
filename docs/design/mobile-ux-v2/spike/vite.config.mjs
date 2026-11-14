import { defineConfig } from 'vite';
import path from 'node:path';
const cand = process.env.CAND;
const plugins = [];
if (cand === 'preact') plugins.push((await import('@preact/preset-vite')).default());
if (cand === 'svelte') plugins.push((await import('@sveltejs/vite-plugin-svelte')).svelte());
if (cand === 'solid') plugins.push((await import('vite-plugin-solid')).default());
export default defineConfig({
  root: path.resolve(cand),
  base: './',
  plugins,
  build: { outDir: path.resolve('dist', cand), emptyOutDir: true, modulePreload: { polyfill: false } },
  server: { fs: { allow: ['..', '.'] } },
});
