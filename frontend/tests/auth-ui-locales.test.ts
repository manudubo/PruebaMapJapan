// I18N-01: the Keycloak redirects carry `ui_locales` (keycloak-js option `locale`) so the login page opens in the app's language.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ instances: [] as Array<{ login: ReturnType<typeof vi.fn>; register: ReturnType<typeof vi.fn> }> }));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    tokenParsed: Record<string, unknown> | undefined;
    init = vi.fn(() => new Promise<boolean>(() => {}));
    login = vi.fn(async () => {});
    register = vi.fn(async () => {});
    constructor() { h.instances.push(this); }
  },
}));

import * as auth from '@/auth/keycloak';
import { LOCALE_STORAGE_KEY } from '@/i18n/locale';

function current() {
  const kc = h.instances[h.instances.length - 1];
  if (!kc) throw new Error('no keycloak instance');
  return kc;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  h.instances.length = 0;
  auth.__resetAuthForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('uiLocaleOption', () => {
  it('is empty while Spanish is disabled (the realm keeps choosing by itself)', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    expect(auth.uiLocaleOption(false)).toEqual({});
  });

  it('is the saved choice when enabled', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    expect(auth.uiLocaleOption(true)).toEqual({ locale: 'es' });
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    expect(auth.uiLocaleOption(true)).toEqual({ locale: 'en' });
  });

  it('follows the browser when nothing was chosen, else English', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['es-AR', 'en']);
    expect(auth.uiLocaleOption(true)).toEqual({ locale: 'es' });
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['fr-FR']);
    expect(auth.uiLocaleOption(true)).toEqual({ locale: 'en' });
  });
});

describe('redirects', () => {
  it('login() passes the app language', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    await auth.login('https://example.test/');
    expect(current().login).toHaveBeenCalledWith(expect.objectContaining({ locale: 'es' }));
  });

  it('register() passes the app language', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    await auth.register('https://example.test/');
    expect(current().register).toHaveBeenCalledWith(expect.objectContaining({ locale: 'es' }));
  });

  it('reauthenticate() passes the app language', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    await auth.reauthenticate('https://example.test/');
    expect(current().login).toHaveBeenCalledWith(expect.objectContaining({ locale: 'es', prompt: 'login' }));
  });
});
