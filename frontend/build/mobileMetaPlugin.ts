import type { Plugin } from 'vite';

// Mobile shell metas injected into every HTML entry at build time (mobile modernisation, package B).
//
// One place instead of editing every page, so a new page gets the same shell for free. Only static
// <meta> tags are produced: no script is added, so the CSP built by cspPlugin.ts is untouched.
//
// What is injected, and why:
//  - viewport: keeps `width=device-width, initial-scale=1` and never blocks zoom; adds
//    `viewport-fit=cover` (content may use the notch area; main.css supplies the --jp-safe-* padding,
//    so this branch must be integrated AFTER the CSS foundation package) and
//    `interactive-widget=resizes-content` (Chrome 108+ shrinks the layout viewport when the virtual
//    keyboard opens, like iOS already does; other browsers ignore the token).
//  - theme-color x2 with `media`, matching --jp-bg in light (#f5f5f7) and dark (#000000), so the browser
//    bar follows the OS scheme without JS. They replace the single page-level theme-color.
//  - color-scheme: "light dark" so form controls, scrollbars and the canvas behind the page match the
//    scheme before the stylesheet loads (main.css sets the per-theme value afterwards).
//  - apple-mobile-web-app-*: iOS home-screen title and status bar; `mobile-web-app-capable` is the
//    standard name Chrome now prefers over the apple- one.

/** Must stay equal to --jp-bg in src/styles/main.css (light, dark) and to manifest.json. */
export const THEME_COLOR_LIGHT = '#f5f5f7';
export const THEME_COLOR_DARK = '#000000';
export const APP_TITLE = 'Japan 2026';

const VIEWPORT_RE = /<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>/i;
const THEME_COLOR_RE = /[ \t]*<meta\b[^>]*\bname\s*=\s*["']theme-color["'][^>]*>[ \t]*\r?\n?/gi;

/** Tokens a viewport content string may NOT keep: they lock pinch-zoom (WCAG 1.4.4). */
const ZOOM_LOCKS = new Set(['user-scalable', 'maximum-scale']);

/** Rewrite a viewport `content` value: required tokens, no zoom lock, injected tokens once. */
export function mobileViewportContent(existing: string | undefined): string {
  const tokens = new Map<string, string>();
  for (const part of (existing ?? '').split(/[,;]/)) {
    const [rawKey, ...rest] = part.split('=');
    const key = rawKey?.trim().toLowerCase();
    if (!key || ZOOM_LOCKS.has(key)) continue;
    tokens.set(key, rest.join('=').trim());
  }
  tokens.set('width', 'device-width');
  tokens.set('initial-scale', '1');
  tokens.set('viewport-fit', 'cover');
  tokens.set('interactive-widget', 'resizes-content');
  const order = ['width', 'initial-scale', 'viewport-fit', 'interactive-widget'];
  const rest = [...tokens.keys()].filter((k) => !order.includes(k));
  return [...order, ...rest].map((k) => `${k}=${tokens.get(k)}`).join(', ');
}

function attr(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined);
}

function hasMeta(html: string, name: string): boolean {
  return new RegExp(`<meta\\b[^>]*\\bname\\s*=\\s*["']${name}["']`, 'i').test(html);
}

/** The metas of the shell, one per line, indented like the pages. */
function shellMetas(html: string): string[] {
  const lines: string[] = [
    `<meta name="theme-color" content="${THEME_COLOR_LIGHT}" media="(prefers-color-scheme: light)">`,
    `<meta name="theme-color" content="${THEME_COLOR_DARK}" media="(prefers-color-scheme: dark)">`,
  ];
  const optional: Array<[string, string]> = [
    ['color-scheme', 'light dark'],
    ['mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-title', APP_TITLE],
    ['apple-mobile-web-app-status-bar-style', 'default'],
  ];
  // A page that already declares one of them keeps its own value (no duplicates).
  for (const [name, content] of optional) {
    if (!hasMeta(html, name)) lines.push(`<meta name="${name}" content="${content}">`);
  }
  return lines;
}

/** Pure transform used by the plugin and by the tests. */
export function injectMobileMeta(html: string): string {
  const withoutTheme = html.replace(THEME_COLOR_RE, '');
  const metas = shellMetas(withoutTheme);
  const existing = VIEWPORT_RE.exec(withoutTheme)?.[0];
  const viewport = `<meta name="viewport" content="${mobileViewportContent(existing ? attr(existing, 'content') : undefined)}">`;
  if (existing) {
    return withoutTheme.replace(VIEWPORT_RE, () => [viewport, ...metas].join('\n  '));
  }
  // No viewport at all (should not happen): add the block right after <head>.
  return withoutTheme.replace(/<head\b[^>]*>/i, (head) => `${head}\n  ${[viewport, ...metas].join('\n  ')}`);
}

export function mobileMetaPlugin(): Plugin {
  return {
    name: 'mobile-meta',
    transformIndexHtml: {
      // Pre: runs on the source HTML, before Vite bundles it and before cspPlugin hashes the result.
      order: 'pre',
      handler: (html) => injectMobileMeta(html),
    },
  };
}
