import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOCALE_CLAIM_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  applyLocaleClaim,
  intlLocale,
  locale,
  parseLocale,
  resolveLocale,
  setLocale,
  syncHtmlLang,
} from '@/i18n/locale';
import { authLocale } from '@/auth/authMessages';
import { initI18n } from '@/i18n';

function browserSpeaks(...languages: string[]): void {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.lang = 'en';
});

describe('parseLocale', () => {
  it.each([
    ['es', 'es'],
    ['es-AR', 'es'],
    ['ES_ar', 'es'],
    [' en-GB ', 'en'],
  ])('%s is %s', (tag, expected) => expect(parseLocale(tag)).toBe(expected));

  it.each(['fr', 'ja-JP', '', 'e', undefined, null, 42])('%s is unsupported', (tag) => expect(parseLocale(tag)).toBeNull());
});

describe('resolveLocale: Spanish switched off', () => {
  it('stays English whatever the saved choice, the claim or the browser say', () => {
    expect(resolveLocale({ saved: 'es', claim: 'es', languages: ['es-ES'], spanishEnabled: false })).toBe('en');
  });
});

describe('resolveLocale: saved choice, then the claim, then the browser, then English', () => {
  it('prefers the saved choice over everything', () => {
    expect(resolveLocale({ saved: 'en', claim: 'es', languages: ['es-ES'] })).toBe('en');
    expect(resolveLocale({ saved: 'es', claim: 'en', languages: ['en-US'] })).toBe('es');
  });

  it('then the claim', () => {
    expect(resolveLocale({ claim: 'es', languages: ['en-US'] })).toBe('es');
    expect(resolveLocale({ claim: 'en', languages: ['es-ES'] })).toBe('en');
  });

  it('ignores a saved value or a claim that is not supported', () => {
    expect(resolveLocale({ saved: 'fr', claim: 'de', languages: ['es-MX'] })).toBe('es');
  });

  it('then the first supported browser language', () => {
    expect(resolveLocale({ languages: ['fr-FR', 'es-AR', 'en'] })).toBe('es');
    expect(resolveLocale({ languages: ['pt-BR', 'en-GB'] })).toBe('en');
  });

  it('is English when nothing is known or supported', () => {
    expect(resolveLocale({})).toBe('en');
    expect(resolveLocale({ languages: ['fr', 'ja'] })).toBe('en');
  });
});

describe('locale() in the browser', () => {
  it('is English in the test environment by default', () => {
    expect(locale()).toBe('en');
  });

  it('follows navigator.languages', () => {
    browserSpeaks('es-AR', 'en');
    expect(locale()).toBe('es');
  });

  it('a saved choice wins over the browser and survives as a stored value', () => {
    browserSpeaks('es-ES');
    setLocale('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(locale()).toBe('en');
    setLocale(null);
    expect(locale()).toBe('es');
  });

  it('the claim is stored for the next load and does not beat a saved choice', () => {
    applyLocaleClaim('es-AR');
    expect(window.localStorage.getItem(LOCALE_CLAIM_STORAGE_KEY)).toBe('es');
    expect(locale()).toBe('es');
    setLocale('en');
    expect(locale()).toBe('en');
  });

  it('a missing or unsupported claim forgets the old one', () => {
    applyLocaleClaim('es');
    applyLocaleClaim(undefined);
    expect(window.localStorage.getItem(LOCALE_CLAIM_STORAGE_KEY)).toBeNull();
    applyLocaleClaim('es');
    applyLocaleClaim('fr');
    expect(locale()).toBe('en');
  });

  it('works when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    browserSpeaks('es-ES');
    expect(() => setLocale('en')).not.toThrow();
    expect(() => applyLocaleClaim('en')).not.toThrow();
    expect(locale()).toBe('es');
  });

  it('authLocale follows the same rule, and an explicit language list only the browser rule', () => {
    applyLocaleClaim('es');
    expect(authLocale()).toBe('es');
    expect(authLocale(['en-US'])).toBe('en');
    expect(authLocale(['fr', 'es-CL'])).toBe('es');
  });
});

describe('html lang and Intl tags', () => {
  it('syncHtmlLang writes the active language (or the one given)', () => {
    browserSpeaks('es-ES');
    syncHtmlLang();
    expect(document.documentElement.lang).toBe('es');
    syncHtmlLang('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('initI18n keeps <html lang> in sync', () => {
    browserSpeaks('es');
    initI18n();
    expect(document.documentElement.lang).toBe('es');
  });

  it('English dates stay day-first, Spanish uses es-ES', () => {
    expect(intlLocale('en')).toBe('en-GB');
    expect(intlLocale('es')).toBe('es-ES');
  });
});

describe('the build switch', () => {
  const load = async (value: string | undefined) => {
    vi.resetModules();
    if (value === undefined) vi.stubEnv('VITE_SPANISH_UI', '');
    else vi.stubEnv('VITE_SPANISH_UI', value);
    return (await import('@/i18n/locale')).SPANISH_ENABLED;
  };
  afterEach(() => vi.unstubAllEnvs());

  it('is on when the variable is unset or anything but "false"', async () => {
    expect(await load(undefined)).toBe(true);
    expect(await load('true')).toBe(true);
  });

  it('VITE_SPANISH_UI=false turns Spanish off at build time', async () => {
    expect(await load('false')).toBe(false);
  });
});
