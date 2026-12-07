import type { Plugin } from 'vite';

/** Pages that always run the session check (never the anonymous demo pages: they load no keycloak-js). */
export const AUTH_PAGES = ['dashboard.html', 'trip.html', 'trip-edit.html', 'profile.html', 'recover.html'];

/**
 * Hint the browser to download the keycloak-js chunk with the page's other modules. It is reached
 * through a dynamic import, which Vite does not preload, so it used to start only after the whole
 * static module graph had evaluated (~1.2 s on production) and the silent check waited for it.
 */
export function authPreloadPlugin(): Plugin {
  let base = '/';
  return {
    name: 'auth-preload',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const page = ctx.filename.split(/[\\/]/).pop() ?? '';
        if (!AUTH_PAGES.includes(page) || !ctx.bundle) return undefined;
        const lib = Object.values(ctx.bundle).find((c) => c.type === 'chunk' && /^assets\/keycloak-[\w-]+\.js$/.test(c.fileName));
        if (!lib) return undefined;
        return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `${base}${lib.fileName}` }, injectTo: 'head' }];
      },
    },
  };
}
