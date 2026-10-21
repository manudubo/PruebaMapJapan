/**
 * Deployment defaults shared with Terraform (terraform/keycloak reads the
 * same JSON file), so the GitHub Pages origin is written down exactly once.
 * A typo here once shipped as the wrong account name and would have made both
 * CORS and the Keycloak redirect URIs reject the real site.
 */
import defaults from '../../../config/deploy-defaults.json';

/** The deployed frontend origin (scheme://host, no path, no trailing slash). */
export const PAGES_ORIGIN: string = defaults.pagesOrigin;

/** Path the app is served under on Pages (vite.config.ts `base`). */
export const APP_BASE_PATH: string = defaults.appBasePath;

/** "/" or a path that starts and ends with "/" (letters, digits, . _ ~ - per segment). */
export function isAppBasePath(value: string): boolean {
  return /^\/(?:[A-Za-z0-9._~-]+\/)*$/.test(value) && !value.split('/').some((s) => s === '.' || s === '..');
}

/**
 * The path the frontend is served under, for links in e-mails: APP_BASE_PATH when set and valid
 * (the self-hosted frontend is at "/"), else the GitHub Pages path. A bad value falls back
 * rather than producing a link to nowhere; the Node server refuses to boot with one
 * (node/config.ts), so the fallback only guards other runtimes.
 */
export function appBasePath(env: { APP_BASE_PATH?: string | undefined }): string {
  const raw = env.APP_BASE_PATH?.trim();
  return raw && isAppBasePath(raw) ? raw : APP_BASE_PATH;
}
