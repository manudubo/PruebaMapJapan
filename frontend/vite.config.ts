import { defineConfig } from 'vite';
import { resolve } from 'path';
import { swVersionPlugin } from './build/swVersionPlugin';
import { cspPlugin } from './build/cspPlugin';
import { signupGatePlugin } from './build/signupGatePlugin';
import { mobileMetaPlugin } from './build/mobileMetaPlugin';
import { speculationRulesPlugin } from './build/speculationRules';
import { BUILD_TARGET } from './build/buildTarget';
import { resolveBase } from './build/basePath';

export default defineConfig({
  // GitHub Pages path by default; VITE_BASE=/ for the self-hosted frontend (build/basePath.ts).
  base: resolveBase(process.env),
  plugins: [mobileMetaPlugin(), speculationRulesPlugin(), cspPlugin(), signupGatePlugin(), swVersionPlugin()],

  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  
  build: {
    // Explicit browser floor (build/buildTarget.ts, package.json browserslist): esbuild lowers syntax to it
    // and the CSS target follows, instead of the implicit 'esnext' that lowered nothing.
    target: [...BUILD_TARGET],
    cssTarget: [...BUILD_TARGET],
    outDir: 'dist',
    sourcemap: false,
    // Oxc (Vite 8 default): about 1.3% less gzip than esbuild on this app, and no extra devDependency.
    minify: 'oxc',
    rolldownOptions: {
      input: {
        // Existing static city pages — kept for full backwards compatibility
        main: resolve(__dirname, 'index.html'),
        tokyo: resolve(__dirname, 'tokyo.html'),
        nagoya: resolve(__dirname, 'nagoya.html'),
        takayama: resolve(__dirname, 'takayama.html'),
        kyoto: resolve(__dirname, 'kyoto.html'),
        osaka: resolve(__dirname, 'osaka.html'),
        naoshima: resolve(__dirname, 'naoshima.html'),
        hakone: resolve(__dirname, 'hakone.html'),
        tokyo2: resolve(__dirname, 'tokyo2.html'),
        // New dynamic pages
        dashboard: resolve(__dirname, 'dashboard.html'),
        trip: resolve(__dirname, 'trip.html'),
        profile: resolve(__dirname, 'profile.html'),
        recover: resolve(__dirname, 'recover.html'),
        privacy: resolve(__dirname, 'privacy.html'),
        'account-deleted': resolve(__dirname, 'account-deleted.html'),
        'trip-edit': resolve(__dirname, 'trip-edit.html'),
      },
      output: {
        // Vite 8 (Rolldown) dropped the object form of manualChunks (the build throws): codeSplitting
        // keeps Leaflet in its own chunk, as before.
        codeSplitting: {
          groups: [{ name: 'leaflet', test: /node_modules[\\/]leaflet[\\/]/ }],
        },
      },
    },
  },
  
  server: {
    port: 5173,
  },

  preview: {
    port: 5173,
  },
});
