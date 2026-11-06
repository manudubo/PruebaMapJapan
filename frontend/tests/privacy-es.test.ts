// privacy.html in both languages: every marked text has a message in its area, English is the page as written,
// Spanish speaks voseo and no key is left on screen.
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { en } from '@/i18n/catalog/en/privacy';
import { applyI18n } from '@/i18n';
import { setLocale } from '@/i18n/locale';

const html = readFileSync(join(__dirname, '..', 'privacy.html'), 'utf8');
const body = (): HTMLElement => {
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');
  return document.body;
};
const keys = (): string[] => [
  ...[...document.querySelectorAll('[data-i18n]')].map((el) => el.getAttribute('data-i18n')!),
  // data-i18n-attr="aria-label:privacy.toc;title:k2"
  ...[...document.querySelectorAll('[data-i18n-attr]')].flatMap((el) => el.getAttribute('data-i18n-attr')!.split(';').map((pair) => pair.split(':')[1]!)),
];

afterEach(() => {
  document.body.innerHTML = '';
  setLocale('en');
});

describe('privacy page text', () => {
  it('uses only keys that exist, and every privacy key is used', () => {
    body();
    const used = new Set(keys().filter((k) => k.startsWith('privacy.')));
    for (const k of used) expect(Object.keys(en), k).toContain(k);
    // title and description live in <head> and are read by the build, not by the body
    for (const k of Object.keys(en)) {
      if (k === 'privacy.title' || k === 'privacy.metaDescription') continue;
      expect(used.has(k), k).toBe(true);
    }
  });

  it('English: the markup text equals the catalog (applyI18n leaves the page as written)', () => {
    setLocale('en');
    const root = body();
    applyI18n(root);
    for (const el of root.querySelectorAll('[data-i18n^="privacy."]')) {
      const key = el.getAttribute('data-i18n') as keyof typeof en;
      expect(el.textContent, key).toBe(en[key]);
    }
    expect(root.querySelector('h1')?.textContent).toBe('Privacy');
  });

  it('Spanish: translated, no key shown, voseo, the IP example kept', () => {
    setLocale('es');
    const root = body();
    applyI18n(root);
    expect(root.querySelector('h1')?.textContent).toBe('Privacidad');
    expect(root.textContent).not.toMatch(/privacy\.[a-z]/i);
    expect(root.querySelector('code')?.textContent).toBe('198.51.100.0');
    expect(root.textContent).toContain('Eliminar mi cuenta');
    expect(root.textContent).toContain('iniciás sesión');
    expect(root.querySelector('.site-footer a')?.textContent ?? 'Privacidad').toBe('Privacidad');
  });
});
