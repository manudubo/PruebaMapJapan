import { defineConfig } from 'vitest/config';
const cand = process.env.CAND;
const plugins = [];
if (cand === 'preact') plugins.push((await import('@preact/preset-vite')).default());
if (cand === 'svelte') plugins.push((await import('@sveltejs/vite-plugin-svelte')).svelte());
if (cand === 'solid') plugins.push((await import('vite-plugin-solid')).default());
export default defineConfig({
  plugins,
  resolve: { conditions: cand === 'svelte' ? ['browser'] : undefined },
  test: { environment: 'jsdom', include: ['tests/smoke.test.js'], css: false },
  server: { fs: { allow: ['..', '.'] } },
});
