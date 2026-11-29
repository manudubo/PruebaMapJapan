import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * The cache-key rule for `frontend/public/` (docs/practices/ui-layout-review.md, rule 8).
 *
 * Files in `public/` are copied to `dist/` under the SAME name, with no content hash. The name is the cache key for the
 * browser (1-day HTTP cache), the CDN and the service worker precache, so replacing a file's content under the same name
 * leaves a mix of old and new pictures on screen (the landing hero differed by window width: a photo had replaced a
 * screenshot under the same filename). A changed file must get a new name; `public-assets.lock.json` records the sha256 of
 * every file so a test can tell.
 *
 * Excluded on purpose, each with its reason:
 *  - `sw.js`: the browser always revalidates the worker script; `swVersionPlugin` stamps it at build time.
 *  - `manifest.json`: revalidated by the browser on install and update checks; edited for product reasons.
 *  - `silent-check-sso.html`: a document for the Keycloak iframe, never an image or font cached by name.
 * Everything else (images, icons, the logo, any future font or PDF) is locked, whether or not a file references it today.
 */
export const PUBLIC_LOCK_EXCLUDE: readonly string[] = ['sw.js', 'manifest.json', 'silent-check-sso.html'];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

/** `{ "icons/icon-192.png": "<sha256>", ... }` for every locked file under `publicDir`, sorted by path. */
export function hashPublicAssets(publicDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const file of walk(publicDir).sort()) {
    const rel = relative(publicDir, file).split(sep).join('/');
    if (PUBLIC_LOCK_EXCLUDE.includes(rel)) continue;
    out[rel] = createHash('sha256').update(readFileSync(file)).digest('hex');
  }
  return out;
}
