import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initTheme, toggleTheme } from '@/modules/theme';

/**
 * The build injects two theme-color metas, one per prefers-color-scheme. A manual theme must colour
 * BOTH (a light page on a dark OS used to keep a black browser bar because only the first meta was
 * updated); with no manual choice each meta keeps the colour of its own scheme.
 */

const LIGHT = '#f5f5f7';
const DARK = '#000000';

function stubSystemScheme(dark: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('dark') ? dark : !dark,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function colours(): string[] {
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => m.content);
}

describe('theme-color metas follow the chosen theme', () => {
  beforeEach(() => {
    document.head.innerHTML =
      `<meta name="theme-color" content="${LIGHT}" media="(prefers-color-scheme: light)">` +
      `<meta name="theme-color" content="${DARK}" media="(prefers-color-scheme: dark)">`;
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.head.innerHTML = '';
    document.documentElement.removeAttribute('data-theme');
  });

  it('keeps each meta on its own scheme colour when the user has not chosen', () => {
    stubSystemScheme(true);
    initTheme();
    expect(colours()).toEqual([LIGHT, DARK]);
  });

  it('a manual light theme on a dark OS colours both metas light', () => {
    stubSystemScheme(true);
    initTheme(); // follows the OS: dark
    toggleTheme(); // manual light
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(colours()).toEqual([LIGHT, LIGHT]);
  });

  it('a manual dark theme on a light OS colours both metas dark', () => {
    stubSystemScheme(false);
    initTheme(); // light
    toggleTheme(); // manual dark
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(colours()).toEqual([DARK, DARK]);
  });
});
