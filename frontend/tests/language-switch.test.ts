// I18N-01: the in-app language selector in the shared footer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_SWITCH_ACCOUNT_ID, LANGUAGE_SWITCH_ID, mountLanguageSwitch } from '@/i18n/languageSwitch';
import { LOCALE_STORAGE_KEY, __resetLocaleForTests, locale } from '@/i18n/locale';
import { initI18n } from '@/i18n';

function page(): void {
  document.body.innerHTML = '<footer class="site-footer"><a href="privacy.html">Privacy</a></footer>';
}

beforeEach(() => {
  __resetLocaleForTests();
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
  page();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
});

describe('mountLanguageSwitch', () => {
  it('adds a labelled select with both languages named in their own words', () => {
    const select = mountLanguageSwitch(document);
    expect(select).not.toBeNull();
    expect(select?.id).toBe(LANGUAGE_SWITCH_ID);
    const label = document.querySelector(`label[for="${LANGUAGE_SWITCH_ID}"]`);
    expect(label?.textContent).toBe('Language / Idioma');
    const options = [...(select?.options ?? [])].map((o) => [o.value, o.textContent, o.lang]);
    expect(options).toEqual([['en', 'English', 'en'], ['es', 'Español', 'es']]);
  });

  it('shows the active language as selected', () => {
    expect(mountLanguageSwitch(document)?.value).toBe('en');
    page();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    expect(mountLanguageSwitch(document)?.value).toBe('es');
  });

  it('saves the choice and reloads', () => {
    const reload = vi.fn();
    const select = mountLanguageSwitch(document, { reload });
    select!.value = 'es';
    select!.dispatchEvent(new Event('change'));
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
    expect(locale()).toBe('es');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when the language did not change', () => {
    const reload = vi.fn();
    const select = mountLanguageSwitch(document, { reload });
    select!.dispatchEvent(new Event('change'));
    expect(reload).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('is a no-op when Spanish is disabled', () => {
    expect(mountLanguageSwitch(document, { enabled: false })).toBeNull();
    expect(document.querySelector('select')).toBeNull();
  });

  it('is a no-op without a footer and never mounts twice', () => {
    document.body.innerHTML = '<main></main>';
    expect(mountLanguageSwitch(document)).toBeNull();
    page();
    mountLanguageSwitch(document);
    expect(mountLanguageSwitch(document)).toBeNull();
    expect(document.querySelectorAll('select')).toHaveLength(1);
  });

  it('WP-05: a [data-language-slot] (the profile) gets its own selector besides the footer one', () => {
    document.body.innerHTML = '<div data-language-slot></div><footer class="site-footer"></footer>';
    const reload = vi.fn();
    const footer = mountLanguageSwitch(document, { reload });
    const account = document.getElementById(LANGUAGE_SWITCH_ACCOUNT_ID) as HTMLSelectElement;
    expect(footer?.id).toBe(LANGUAGE_SWITCH_ID);
    expect(account).not.toBeNull();
    expect(document.querySelector('[data-language-slot]')?.contains(account)).toBe(true);
    expect(document.querySelector(`label[for="${LANGUAGE_SWITCH_ACCOUNT_ID}"]`)?.textContent).toBe('Language / Idioma');
    account.value = 'es';
    account.dispatchEvent(new Event('change'));
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
    expect(reload).toHaveBeenCalledTimes(1);
    // never twice
    mountLanguageSwitch(document);
    expect(document.querySelectorAll('select')).toHaveLength(2);
  });

  it('is mounted by initI18n', () => {
    initI18n();
    expect(document.getElementById(LANGUAGE_SWITCH_ID)).not.toBeNull();
  });
});
