// Session lifecycle (docs/design/SESSION-MANAGEMENT.md): a session that ends mid-use, signals
// between tabs, the sign-up probe for a possibly signed-in visitor, and logout. keycloak-js is
// mocked; the cross-tab transport is replaced by a spy so the app logic is tested on its own
// (crossTab.test.ts covers the transports).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  instances: [] as Array<Record<string, any>>,
  nextInit: [] as Array<() => Promise<boolean>>,
  // How the next updateToken() settles: 'ok' | 'invalid_grant' (400: keycloak-js clears the token) | 'network'
  refresh: 'ok' as 'ok' | 'invalid_grant' | 'network',
  registerFails: false,
  post: vi.fn(),
  listeners: [] as Array<(s: 'login' | 'logout') => void>,
}));

vi.mock('@/auth/crossTab', () => ({
  createAuthSignals: () => ({
    post: h.post,
    subscribe: (fn: (s: 'login' | 'logout') => void) => {
      h.listeners.push(fn);
      return () => { h.listeners.splice(h.listeners.indexOf(fn), 1); };
    },
  }),
}));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    refreshToken: string | undefined;
    tokenParsed: Record<string, unknown> | undefined;
    onTokenExpired?: () => void;
    onAuthLogout?: () => void;
    onAuthRefreshSuccess?: () => void;
    init = vi.fn(() => {
      const impl = h.nextInit.shift() ?? (() => Promise.resolve(false));
      return impl().then((auth) => {
        this.authenticated = auth;
        this.token = auth ? 'tok' : undefined;
        this.refreshToken = auth ? 'refresh' : undefined;
        return auth;
      });
    });
    login = vi.fn(async () => {});
    register = vi.fn(async () => { if (h.registerFails) throw new Error('no adapter'); });
    logout = vi.fn(async () => {});
    isTokenExpired = vi.fn(() => false);
    clearToken = vi.fn(() => {
      this.token = undefined;
      this.refreshToken = undefined;
      this.authenticated = false;
      this.onAuthLogout?.();
    });
    updateToken = vi.fn(async () => {
      if (h.refresh === 'ok') return true;
      if (h.refresh === 'invalid_grant') this.clearToken(); // what keycloak-js does after a 400
      throw new Error('refresh failed');
    });
    constructor() { h.instances.push(this as never); }
  },
}));

import * as auth from '@/auth/keycloak';

const BASE = (import.meta.env.BASE_URL as string).replace(/\/?$/, '/');
const page = (p: string) => `${window.location.origin}${BASE}${p}`;
const kc = () => auth.keycloak as unknown as Record<string, any>;
const flush = () => new Promise((r) => setTimeout(r, 0));

function at(pathAndQuery: string): void {
  window.history.replaceState(null, '', `${BASE}${pathAndQuery}`);
}

async function signedIn(): Promise<void> {
  h.nextInit.push(() => Promise.resolve(true));
  await auth.initKeycloak();
}

beforeEach(() => {
  h.instances.length = 0;
  h.nextInit.length = 0;
  h.listeners.length = 0;
  h.refresh = 'ok';
  h.registerFails = false;
  h.post.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  auth.__resetAuthForTests();
  auth.__setNavigateForTests(() => {});
  at('index.html');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a session that ends mid-use moves the tab to anonymous, once, without redirecting', () => {
  it('refresh refused (400): anonymous, token cleared, hint dropped, no re-init, no navigation', async () => {
    const nav = vi.fn();
    auth.__setNavigateForTests(nav);
    await signedIn();
    expect(auth.hasSessionHint()).toBe(true);
    const seen: string[] = [];
    auth.onAuthStatusChange((s) => seen.push(s));
    h.refresh = 'invalid_grant';
    kc()['onTokenExpired']();
    await flush();
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(seen).toEqual(['anonymous']);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.hasSessionHint()).toBe(false);
    expect(h.instances).toHaveLength(1); // never starts a second init: no loop
    expect(kc()['login']).not.toHaveBeenCalled(); // never redirects by itself
    expect(nav).not.toHaveBeenCalled();
  });

  it('refresh fails for another reason (network): the session is kept and retried later', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await signedIn();
    h.refresh = 'network';
    kc()['onTokenExpired']();
    await flush();
    expect(auth.getAuthStatus()).toBe('authenticated');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/refresh failed/));
    // ... and when the tab comes back to the foreground, the retry succeeds
    h.refresh = 'ok';
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(kc()['updateToken']).toHaveBeenCalledTimes(2);
    expect(auth.getAuthStatus()).toBe('authenticated');
  });

  it('token expired and there is no refresh token to renew it: the session ends', async () => {
    await signedIn();
    kc()['refreshToken'] = undefined;
    kc()['onTokenExpired']();
    await flush();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('visibility: coming back to the tab refreshes only when the token is near expiry, and a dead session ends', async () => {
    await signedIn();
    h.refresh = 'invalid_grant';
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(kc()['updateToken']).toHaveBeenCalledWith(30);
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('back/forward cache restore re-validates with a forced refresh', async () => {
    await signedIn();
    h.refresh = 'invalid_grant';
    const ev = new Event('pageshow') as Event & { persisted: boolean };
    ev.persisted = true;
    window.dispatchEvent(ev);
    await flush();
    expect(kc()['updateToken']).toHaveBeenCalledWith(-1);
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('a normal pageshow (not from the cache) does nothing', async () => {
    await signedIn();
    const ev = new Event('pageshow') as Event & { persisted: boolean };
    ev.persisted = false;
    window.dispatchEvent(ev);
    await flush();
    expect(kc()['updateToken']).not.toHaveBeenCalled();
  });

  it('revalidateSession(): alive -> true, dead -> false and ended, signed out -> false', async () => {
    expect(await auth.revalidateSession()).toBe(false);
    await signedIn();
    expect(await auth.revalidateSession()).toBe(true);
    h.refresh = 'invalid_grant';
    expect(await auth.revalidateSession()).toBe(false);
    expect(auth.getAuthStatus()).toBe('anonymous');
  });
});

describe('cross-tab signals', () => {
  const fire = (s: 'login' | 'logout') => h.listeners.forEach((l) => l(s));

  it("'logout' from another tab: verified with a forced refresh; a dead session ends this tab's", async () => {
    await signedIn();
    h.refresh = 'invalid_grant';
    fire('logout');
    await flush();
    expect(kc()['updateToken']).toHaveBeenCalledWith(-1);
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(auth.hasSessionHint()).toBe(false);
  });

  it("'logout' but the session is still alive (stale or forged signal): nothing changes", async () => {
    await signedIn();
    h.refresh = 'ok';
    fire('logout');
    await flush();
    expect(auth.getAuthStatus()).toBe('authenticated');
  });

  it("'logout' while Keycloak is unreachable: nothing changes", async () => {
    await signedIn();
    h.refresh = 'network';
    fire('logout');
    await flush();
    expect(auth.getAuthStatus()).toBe('authenticated');
  });

  it("'logout' with no refresh token to verify with: the signal is the evidence", async () => {
    await signedIn();
    kc()['refreshToken'] = undefined;
    fire('logout');
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it("'logout' reaches a signed-out tab as a no-op", async () => {
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    fire('logout');
    await flush();
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(h.instances).toHaveLength(1);
  });

  it("'login' from another tab: a signed-out tab re-checks on a fresh instance and becomes authenticated", async () => {
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    expect(auth.getAuthStatus()).toBe('anonymous');
    h.nextInit.push(() => Promise.resolve(true));
    fire('login');
    await flush();
    expect(h.instances).toHaveLength(2);
    expect(auth.getAuthStatus()).toBe('authenticated');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.keycloak).toBe(h.instances[1]);
  });

  it("'login' while still signed out at Keycloak: stays anonymous; bursts share one check", async () => {
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    h.nextInit.push(() => Promise.resolve(false));
    fire('login');
    fire('login');
    await flush();
    expect(h.instances).toHaveLength(2);
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it("'login' while this tab is already signed in is ignored", async () => {
    await signedIn();
    fire('login');
    await flush();
    expect(h.instances).toHaveLength(1);
  });

  it('an interactive sign-in (callback in the URL) tells the other tabs; a silent restore does not', async () => {
    at('dashboard.html#state=abc&session_state=s&code=c');
    h.nextInit.push(() => Promise.resolve(true));
    await auth.initKeycloak();
    expect(h.post).toHaveBeenCalledWith('login');

    h.post.mockReset();
    auth.__resetAuthForTests();
    at('dashboard.html');
    await signedIn();
    expect(h.post).not.toHaveBeenCalled();
  });
});

describe('logout', () => {
  it('ends the SSO session through keycloak-js with the registered post-logout page and clears the hint', async () => {
    await signedIn();
    await auth.logout();
    expect(kc()['logout']).toHaveBeenCalledWith({ redirectUri: page('index.html') });
    expect(auth.hasSessionHint()).toBe(false);
  });

  it('forgets the per-account localStorage keys (SESS-AUDIT-09) but keeps what is not about an account', async () => {
    await signedIn();
    const mine = [
      'travelmap.passkeyCampaign.kc-user-1',
      'travelmap.passkeyCampaign.passwordBackup.kc-user-1',
      'travelmap.emailVerified.kc-user-1',
      'travelmap.cooldown.email-verify.kc-user-1',
      'travelmap.passkeyCampaign.someone-else', // another account that used this browser
    ];
    const others = ['travelmap.theme', 'travelmap.cooldown.recover-request', 'unrelated'];
    for (const k of [...mine, ...others]) localStorage.setItem(k, '1');
    document.cookie = 'pnk_kc-user-1=1; Path=/';
    await auth.logout();
    for (const k of mine) expect(localStorage.getItem(k), k).toBeNull();
    for (const k of others) expect(localStorage.getItem(k), k).toBe('1');
    // The once-per-device nudge cookie stays on purpose (clientState.ts): removing it would repeat the nudge at every sign-in.
    expect(document.cookie).toContain('pnk_kc-user-1=1');
    document.cookie = 'pnk_kc-user-1=; max-age=0; Path=/';
    for (const k of others) localStorage.removeItem(k);
  });

  it('other tabs are told when the redirect has landed signed out, not before', async () => {
    await signedIn();
    await auth.logout();
    expect(h.post).not.toHaveBeenCalled(); // Keycloak may not have ended the session yet

    // the page Keycloak returns to: anonymous, with the marker this tab left behind
    auth.__resetAuthForTests();
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    expect(h.post).toHaveBeenCalledWith('logout');

    // announced once
    h.post.mockReset();
    auth.__resetAuthForTests();
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('a logout that did not complete (still signed in afterwards) tells nobody', async () => {
    await signedIn();
    await auth.logout();
    auth.__resetAuthForTests();
    await signedIn();
    expect(h.post).not.toHaveBeenCalled();
  });
});

describe('Sign up when the app may be looking at a signed-in browser', () => {
  const lastLogin = () => kc()['login'].mock.calls.at(-1)?.[0] as Record<string, unknown>;

  it('no recent session in this browser: straight to the registration form', async () => {
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    await auth.register(page('dashboard.html'));
    expect(kc()['register']).toHaveBeenCalledTimes(1);
    expect(kc()['login']).not.toHaveBeenCalled();
  });

  it('a recent session: asks Keycloak first with a top-level prompt=none to a registered page', async () => {
    window.localStorage.setItem(auth.SESSION_HINT_KEY, String(Date.now()));
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    await auth.register(page('dashboard.html'));
    expect(kc()['register']).not.toHaveBeenCalled();
    expect(lastLogin()).toMatchObject({ prompt: 'none', redirectUri: page('dashboard.html') });
    expect(window.sessionStorage.getItem(auth.SIGNUP_PREFLIGHT_KEY)).not.toBeNull();
  });

  it('a stale hint (older than the SSO lifetime) is ignored', async () => {
    window.localStorage.setItem(auth.SESSION_HINT_KEY, String(Date.now() - auth.SESSION_HINT_TTL_MS - 1000));
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    await auth.register(page('dashboard.html'));
    expect(kc()['register']).toHaveBeenCalledTimes(1);
  });

  it('back from the probe with a session: signed in, the user lands in the app, no registration form', async () => {
    const nav = vi.fn();
    auth.__setNavigateForTests(nav);
    window.sessionStorage.setItem(
      auth.SIGNUP_PREFLIGHT_KEY,
      JSON.stringify({ value: page('dashboard.html'), at: Date.now() }),
    );
    window.sessionStorage.setItem(auth.RETURN_TO_KEY, JSON.stringify({ path: `${BASE}trip.html?tripId=4`, at: Date.now() }));
    at('dashboard.html#state=s&session_state=x&code=c');
    h.nextInit.push(() => Promise.resolve(true));
    await auth.initKeycloak();
    expect(auth.getAuthStatus()).toBe('authenticated');
    expect(kc()['register']).not.toHaveBeenCalled();
    expect(nav).toHaveBeenCalledWith(window.location.origin + `${BASE}trip.html?tripId=4`); // return-to still honoured
    expect(window.sessionStorage.getItem(auth.SIGNUP_PREFLIGHT_KEY)).toBeNull();
  });

  it('back from the probe with no session (login_required): carries on to the registration form once', async () => {
    window.localStorage.setItem(auth.SESSION_HINT_KEY, String(Date.now()));
    window.sessionStorage.setItem(
      auth.SIGNUP_PREFLIGHT_KEY,
      JSON.stringify({ value: page('dashboard.html'), at: Date.now() }),
    );
    at('index.html#error=login_required&state=s');
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    await flush();
    expect(kc()['register']).toHaveBeenCalledTimes(1);
    expect(kc()['register'].mock.calls[0][0]).toMatchObject({ redirectUri: page('dashboard.html') });
    expect(kc()['login']).not.toHaveBeenCalled(); // no second probe: it cannot loop
    expect(auth.hasSessionHint()).toBe(false);
    expect(auth.getLoginCallbackError()).toBeNull(); // the probe's login_required is not a refusal
    expect(window.sessionStorage.getItem(auth.SIGNUP_PREFLIGHT_KEY)).toBeNull();
    expect(auth.getAuthStatus()).toBe('pending'); // the page is already on its way to Keycloak
  });

  it('if the registration form cannot be started after the probe, the page falls back to anonymous', async () => {
    window.sessionStorage.setItem(
      auth.SIGNUP_PREFLIGHT_KEY,
      JSON.stringify({ value: page('dashboard.html'), at: Date.now() }),
    );
    at('index.html#error=login_required&state=s');
    h.nextInit.push(() => Promise.resolve(false));
    h.registerFails = true;
    await auth.initKeycloak();
    await flush();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('an old probe marker (abandoned sign-up) is ignored', async () => {
    window.sessionStorage.setItem(
      auth.SIGNUP_PREFLIGHT_KEY,
      JSON.stringify({ value: page('dashboard.html'), at: Date.now() - 10 * 60 * 1000 }),
    );
    at('index.html#error=login_required&state=s');
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    await flush();
    expect(kc()['register']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });
});
