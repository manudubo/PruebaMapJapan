// Phone shell: the theme choice is a labelled <select> (System / Light / Dark) in the footer and the profile card,
// not a glyph-only button in the top bar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_SWITCH_ACCOUNT_ID, THEME_SWITCH_ID, mountThemeSwitch } from '@/modules/themeSwitch';
import { getThemePreference, initTheme } from '@/modules/theme';

function stubSystemScheme(dark: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('dark') ? dark : !dark,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML =
    '<meta name="theme-color" content="#f5f5f7" media="(prefers-color-scheme: light)">' +
    '<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">';
  document.body.innerHTML = '<footer class="site-footer"><a href="privacy.html">Privacy</a></footer>';
  stubSystemScheme(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
});

const metas = (): string[] => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => m.content);

describe('mountThemeSwitch', () => {
  it('adds a labelled select with System, Light and Dark to the footer', () => {
    const select = mountThemeSwitch(document)!;
    expect(select.id).toBe(THEME_SWITCH_ID);
    expect(document.querySelector(`label[for="${THEME_SWITCH_ID}"]`)?.textContent).toBe('Theme');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ['system', 'System'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]);
    expect(select.value).toBe('system');
  });

  it('is idempotent', () => {
    mountThemeSwitch(document);
    expect(mountThemeSwitch(document)).toBeNull();
    expect(document.querySelectorAll(`#${THEME_SWITCH_ID}`)).toHaveLength(1);
  });

  it('also mounts in a [data-theme-slot] with its own id', () => {
    document.body.insertAdjacentHTML('afterbegin', '<div data-theme-slot></div>');
    mountThemeSwitch(document);
    expect(document.querySelector(`[data-theme-slot] #${THEME_SWITCH_ACCOUNT_ID}`)).not.toBeNull();
  });

  it('Dark is applied, saved and colours both theme-color metas', () => {
    initTheme();
    const select = mountThemeSwitch(document)!;
    select.value = 'dark';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(metas()).toEqual(['#000000', '#000000']);
  });

  it('System forgets the saved choice and follows the OS again', () => {
    localStorage.setItem('theme', 'dark');
    stubSystemScheme(false);
    initTheme();
    expect(getThemePreference()).toBe('dark');
    const select = mountThemeSwitch(document)!;
    expect(select.value).toBe('dark');
    select.value = 'system';
    select.dispatchEvent(new Event('change'));
    expect(localStorage.getItem('theme')).toBeNull();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(metas()).toEqual(['#f5f5f7', '#000000']); // each meta back on its own scheme
  });

  it('shows what the wide-screen navbar toggle chose', () => {
    const select = mountThemeSwitch(document)!;
    localStorage.setItem('theme', 'light');
    window.dispatchEvent(new CustomEvent('theme-changed'));
    expect(select.value).toBe('light');
  });
});
