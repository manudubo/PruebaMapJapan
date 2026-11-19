import type { Plugin } from 'vite';
import { resolve } from 'path';
import { createHash } from 'crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';

/**
 * Pages whose startup assets (and the lazy map chunks their entry script can import) are precached at install.
 * The HTML of every page, account and trip pages included, is listed in sw.js; the JS/CSS of dashboard, profile,
 * trip and trip-edit is cached at runtime on first use to keep the install small (budget in sw-precache-budget).
 */
export const PRECACHE_PAGES = ['index', 'tokyo', 'nagoya', 'takayama', 'kyoto', 'osaka', 'naoshima', 'hakone', 'tokyo2'] as const;

/**
 * Latin subset, regular weight only; latin-ext and the other weights (600 is 24 KB more) are cached at runtime
 * the first time a page asks for them. Including 600 as well puts the install over the 200 KB budget.
 */
const PRECACHE_FONT = /(^|\/)inter-latin-400-[^/]*\.woff2$/;
/** Lazy chunks small and critical enough to precache: keycloak-js (sign in / sign out / session check). */
const PRECACHE_LAZY = /(^|\/)keycloak-[^/]*\.js$/;

/** `./assets/x.js` paths referenced by <script src>, modulepreload and stylesheet links of one HTML file. */
export function htmlAssetRefs(html: string): string[] {
  const refs: string[] = [];
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
    if (/<link\b/i.test(tag) && !/rel=["'](?:modulepreload|stylesheet)["']/i.test(tag)) continue;
    const url = /(?:src|href)=["']([^"']+)["']/i.exec(tag)?.[1];
    const m = url ? /(?:^|\/)(assets\/[^"'?#]+)/.exec(url) : null;
    if (m) refs.push(`./${m[1]}`);
  }
  return refs;
}

/** `assets/x.js` paths (relative to the output dir) of the module scripts of one HTML file. */
function moduleScripts(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    const m = /src=["'][^"']*?(assets\/[^"'?#]+)["']/i.exec(tag);
    if (m) out.push(m[1]!);
  }
  return out;
}

/** Every file under dist/assets, as `./assets/...` paths, sorted. */
function emittedAssets(outDir: string): string[] {
  const out: string[] = [];
  const collect = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) collect(resolve(dir, entry.name), `${rel}${entry.name}/`);
      else out.push(`./${rel}${entry.name}`);
    }
  };
  const assetsDir = resolve(outDir, 'assets');
  if (existsSync(assetsDir)) collect(assetsDir, 'assets/');
  return out;
}

export function precacheAssets(outDir: string): string[] {
  const emitted = new Set(emittedAssets(outDir));
  const wanted = new Set<string>();
  for (const page of PRECACHE_PAGES) {
    const file = resolve(outDir, `${page}.html`);
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8');
    for (const ref of htmlAssetRefs(html)) if (emitted.has(ref)) wanted.add(ref);
    // The entry script lazily imports the city map (Leaflet and friends) through Vite's dependency
    // list; a city page opened offline for the first time needs those chunks too.
    for (const entry of moduleScripts(html)) {
      const entryFile = resolve(outDir, entry);
      if (!existsSync(entryFile)) continue;
      for (const m of readFileSync(entryFile, 'utf8').matchAll(/assets\/[A-Za-z0-9_.-]+\.(?:js|css)/g)) {
        if (emitted.has(`./${m[0]}`)) wanted.add(`./${m[0]}`);
      }
    }
  }
  // The keycloak-js chunk is imported lazily by the session code, so no HTML or entry names it, yet Sign
  // in must work on a tab that stays open across a deploy (the old chunk is gone from the server).
  for (const ref of emitted) if (PRECACHE_FONT.test(ref) || PRECACHE_LAZY.test(ref)) wanted.add(ref);
  return [...wanted].sort();
}

/**
 * Pages whose whole file closure is cached when the person taps "Save for the trip" (WP-10), and only then.
 * The trip page only: the editor would add 109 KB gzip (measured, docs/design/mobile-ux-v2/WP-10-save-for-the-trip.md)
 * and cannot work offline before WP-11's change queue; WP-11 adds 'trip-edit' here.
 */
export const SAVE_PAGES = ['trip'] as const;

/**
 * Every file the given pages can load, entry script and stylesheet first and then, transitively, the chunks they name:
 * `assets/x.js` paths (Vite's dependency list of an entry or lazy chunk) and the `./x.js` of static imports. Minus
 * `already`, what the install precaches. Sorted, as `./assets/...` like BUILD_ASSETS. It is a superset on purpose: a
 * lazy chunk a saved trip never asks for costs a few KB, a missing one breaks an offline start.
 */
export function saveAssets(outDir: string, already: Iterable<string>, pages: readonly string[] = SAVE_PAGES): string[] {
  const emitted = new Set(emittedAssets(outDir));
  const have = new Set(already);
  const seen = new Set<string>();
  const visit = (ref: string): void => {
    if (seen.has(ref) || !emitted.has(ref)) return;
    seen.add(ref);
    if (!ref.endsWith('.js')) return;
    const source = readFileSync(resolve(outDir, ref), 'utf8');
    for (const m of source.matchAll(/assets\/[A-Za-z0-9_.-]+\.(?:js|css)/g)) visit(`./${m[0]}`);
    for (const m of source.matchAll(/["'`]\.\/([A-Za-z0-9_.-]+\.(?:js|css))["'`]/g)) visit(`./assets/${m[1]}`);
  };
  for (const page of pages) {
    const file = resolve(outDir, `${page}.html`);
    if (!existsSync(file)) continue;
    for (const ref of htmlAssetRefs(readFileSync(file, 'utf8'))) visit(ref);
  }
  return [...seen].filter((ref) => !have.has(ref)).sort();
}

// SEC-16: derive the service-worker cache name from the build output so every
// deploy gets a fresh cache (public/sw.js is copied verbatim by Vite).
export function swVersionPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'sw-version',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const hash = createHash('sha256');
      const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          const p = resolve(dir, entry.name);
          if (entry.isDirectory()) walk(p);
          else if (entry.name !== 'sw.js') hash.update(entry.name).update(readFileSync(p));
        }
      };
      walk(outDir);
      // Precache list, first level only: the startup JS/CSS that the public and account pages
      // reference from their HTML, plus the latin 400 font. Lazy chunks, the trip views,
      // latin-ext fonts and the other weights are cached by the worker at runtime (P3).
      const assets = precacheAssets(outDir);
      // The trip page's own files, cached only on request ("Save for the trip"): see SAVE_PAGES.
      const toSave = saveAssets(outDir, assets);
      const swPath = resolve(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8');
      writeFileSync(
        swPath,
        sw
          .replace('[] /* __BUILD_ASSETS__ */', JSON.stringify(assets))
          .replace('[] /* __SAVE_ASSETS__ */', JSON.stringify(toSave))
          .replace(/__BUILD_VERSION__/g, hash.digest('hex').slice(0, 12)),
      );
    },
  };
}
