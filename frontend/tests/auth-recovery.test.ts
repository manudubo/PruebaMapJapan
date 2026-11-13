// Load-time session recovery (docs/design/SESSION-MANAGEMENT.md, G7): with the recent-session hint
// and an anonymous iframe check, one top-level prompt=none restores the session. keycloak-js is
// mocked; every branch of the rule and the loop prevention are covered here.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  nextInit: [] as Array<() => Promise<boolean>>,
  loginFails: false,
  /** sessionStorage marker as it was at the instant keycloak.login() was called. */
  markerAtLogin: 'unset' as string | null,
  post: vi.fn(),
}));

vi.mock('@/auth/crossTab', () => ({
  createAuthSignals: () => ({ post: h.post, subscribe: () => () => {} }),
}));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    refreshToken: string | undefined;
    init = vi.fn(() => {
      const impl = h.nextInit.shift() ?? (() => Promise.resolve(false));
      return impl().then((auth) => {
        this.authenticated = auth;
        this.token = auth ? 'tok' : undefined;
        this.refreshToken = auth ? 'refresh' : undefined;
        return auth;
      });
    });
    login = vi.fn(async () => {
      h.markerAtLogin = window.sessionStorage.getItem('travelmap.auth.recoveryAttempt');
      if (h.loginFails) throw new Error('no adapter');
    });
    register = vi.fn(async () => {});
    logout = vi.fn(async () => {});
    isTokenExpired = vi.fn(() => false);
    clearToken = vi.fn();
    updateToken = vi.fn(async () => true);
  },
}));

import * as auth from '@/auth/keycloak';

const BASE = (import.meta.env.BASE_URL as string).replace(/\/?$/, '/');
const page = (p: string) => `${window.location.origin}${BASE}${p}`;
const kc = () => auth.keycloak as unknown as Record<string, any>;
const flush = () => new Promise((r) => setTimeout(r, 0));
const at = (pathAndQuery: string) => window.history.replaceState(null, '', `${BASE}${pathAndQuery}`);
const withHint = () => window.localStorage.setItem(auth.SESSION_HINT_KEY, String(Date.now()));
const lastLogin = () => kc()['login'].mock.calls.at(-1)?.[0] as Record<string, unknown>;

/** One page load: fresh module state on the same storage, the iframe check answering `answer`. */
async function load(url: string, answer = false): Promise<void> {
  auth.__resetAuthForTests();
  at(url);
  h.nextInit.push(() => Promise.resolve(answer));
  await auth.initKeycloak().catch(() => false);
  await flush();
}

beforeEach(() => {
  h.nextInit.length = 0;
  h.loginFails = false;
  h.markerAtLogin = 'unset';
  h.post.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  auth.__resetAuthForTests();
  auth.__setNavigateForTests(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('(a) when the recovery runs', () => {
  it.each(['dashboard.html', 'profile.html', 'index.html'])('hint + anonymous iframe on %s: one top-level prompt=none to that page', async (p) => {
    withHint();
    await load(p);
    expect(kc()['login']).toHaveBeenCalledTimes(1);
    expect(lastLogin()).toMatchObject({ prompt: 'none', redirectUri: page(p), scope: 'openid profile email' });
    expect(auth.getAuthStatus()).toBe('pending'); // no flash of the signed-out state
  });

  it('the bare base URL is the landing page, a registered one', async () => {
    withHint();
    await load('');
    expect(lastLogin()).toMatchObject({ prompt: 'none', redirectUri: page('index.html') });
  });

  it('anonymous WITHOUT the hint: no recovery', async () => {
    await load('dashboard.html');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('a stale hint (older than the SSO lifetime): no recovery', async () => {
    window.localStorage.setItem(auth.SESSION_HINT_KEY, String(Date.now() - auth.SESSION_HINT_TTL_MS - 1000));
    await load('dashboard.html');
    expect(kc()['login']).not.toHaveBeenCalled();
  });

  it('the iframe check already signed the user in: no recovery', async () => {
    withHint();
    await load('dashboard.html', true);
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('authenticated');
  });

  it.each(['tokyo.html', 'kyoto.html', 'recover.html'])('demo or unregistered page %s: no recovery', async (p) => {
    withHint();
    await load(p);
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(window.sessionStorage.getItem(auth.RECOVERY_ATTEMPT_KEY)).toBeNull();
  });

  it('offline: no recovery', async () => {
    withHint();
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
    await load('dashboard.html');
    expect(kc()).toBeFalsy(); // offline: keycloak-js is not even loaded, so nothing could have redirected
    expect(window.sessionStorage.getItem(auth.RECOVERY_ATTEMPT_KEY)).toBeNull();
  });

  it('the iframe check never answers (timeout): no recovery', async () => {
    withHint();
    vi.useFakeTimers();
    try {
      auth.__resetAuthForTests();
      at('dashboard.html');
      h.nextInit.push(() => new Promise(() => {}));
      const p = auth.initKeycloak().catch(() => false);
      await vi.advanceTimersByTimeAsync(auth.AUTH_INIT_TIMEOUT_MS + 10);
      await p;
      expect(auth.getAuthStatus()).toBe('unavailable');
      expect(kc()['login']).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a registered page with a query: the registered page is the redirect URI, the real target waits as return-to', async () => {
    withHint();
    await load('dashboard.html?x=1');
    expect(lastLogin()).toMatchObject({ prompt: 'none', redirectUri: page('dashboard.html') });
    expect(window.sessionStorage.getItem(auth.RETURN_TO_KEY)).toContain('dashboard.html?x=1');
  });
});

describe('(b) at most once per tab session, whatever happens', () => {
  it('the marker is written before the navigation starts', async () => {
    withHint();
    await load('dashboard.html');
    expect(kc()['login']).toHaveBeenCalledTimes(1);
    expect(h.markerAtLogin).not.toBeNull();
  });

  it('two consecutive loads navigate once (reload or back button cannot loop)', async () => {
    withHint();
    await load('dashboard.html');
    expect(kc()['login']).toHaveBeenCalledTimes(1);
    await load('dashboard.html');
    expect(kc()['login']).not.toHaveBeenCalled(); // the second load runs on a fresh instance
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('another registered page in the same tab session does not retry either', async () => {
    withHint();
    await load('dashboard.html');
    await load('profile.html');
    await load('index.html');
    expect(kc()['login']).not.toHaveBeenCalled();
  });

  it('sessionStorage unavailable: nothing could remember the attempt, so none is made', async () => {
    withHint();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string) {
      if (k === auth.RECOVERY_ATTEMPT_KEY) throw new Error('blocked');
    });
    await load('dashboard.html');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('the redirect cannot start: anonymous, and no second try', async () => {
    withHint();
    h.loginFails = true;
    await load('dashboard.html');
    expect(auth.getAuthStatus()).toBe('anonymous');
    await load('dashboard.html');
    expect(kc()['login']).not.toHaveBeenCalled();
  });
});

describe('(c) never after Sign out, never during the Sign up probe', () => {
  it('Sign out leaves a marker: the page Keycloak returns to does not recover, even with a hint', async () => {
    withHint();
    window.sessionStorage.setItem(auth.LOGOUT_PENDING_KEY, JSON.stringify({ value: '1', at: Date.now() }));
    await load('index.html');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(h.post).toHaveBeenCalledWith('logout'); // the marker is still announced to other tabs
  });

  it('logout() then a reload: nothing recovers and no attempt is recorded', async () => {
    withHint();
    h.nextInit.push(() => Promise.resolve(true));
    await auth.initKeycloak();
    await auth.logout();
    await load('index.html'); // lands anonymous after the logout redirect
    await load('index.html'); // the user reloads
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(auth.RECOVERY_ATTEMPT_KEY)).toBeNull();
  });

  it('back from the Sign up probe: the sign-up continues, the recovery stays out of it', async () => {
    withHint();
    window.sessionStorage.setItem(auth.SIGNUP_PREFLIGHT_KEY, JSON.stringify({ value: page('dashboard.html'), at: Date.now() }));
    await load('index.html#error=login_required&state=s');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(kc()['register']).toHaveBeenCalledTimes(1);
  });

  it('any other callback page load is not a candidate either', async () => {
    withHint();
    await load('dashboard.html#error=access_denied&state=s');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(auth.getLoginCallbackError()).toBe('access_denied');
  });
});

describe('(d) login_required comes back quietly', () => {
  const asRecoveryAnswer = () => {
    window.sessionStorage.setItem(auth.RECOVERY_ATTEMPT_KEY, String(Date.now()));
    window.sessionStorage.setItem(auth.RECOVERY_INFLIGHT_KEY, JSON.stringify({ value: '1', at: Date.now() }));
  };

  it('no error shown, the hint cleared, the same page, no second request', async () => {
    withHint();
    asRecoveryAnswer();
    await load('dashboard.html#error=login_required&state=s');
    expect(auth.getLoginCallbackError()).toBeNull();
    expect(auth.hasSessionHint()).toBe(false);
    expect(auth.getAuthStatus()).toBe('anonymous');
    expect(kc()['login']).not.toHaveBeenCalled();
    expect(kc()['register']).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(auth.RECOVERY_INFLIGHT_KEY)).toBeNull();
  });

  it('the query/hash of the page the user opened is put back in place, without a reload', async () => {
    const nav = vi.fn();
    auth.__setNavigateForTests(nav);
    withHint();
    asRecoveryAnswer();
    window.sessionStorage.setItem(auth.RETURN_TO_KEY, JSON.stringify({ path: `${BASE}dashboard.html?x=1`, at: Date.now() }));
    await load('dashboard.html#error=login_required&state=s');
    expect(nav).not.toHaveBeenCalled(); // a reload would redo the blocked check for nothing
    expect(window.location.pathname + window.location.search).toBe(`${BASE}dashboard.html?x=1`);
    expect(auth.getLoginCallbackError()).toBeNull();
    expect(window.sessionStorage.getItem(auth.RETURN_TO_KEY)).toBeNull();
    expect(auth.getAuthStatus()).toBe('anonymous');
  });

  it('a login_required that is not the answer to a recovery request is still reported', async () => {
    await load('dashboard.html#error=login_required&state=s');
    expect(auth.getLoginCallbackError()).toBe('login_required');
  });

  it('a real refusal (access_denied) is still reported', async () => {
    await load('dashboard.html#error=access_denied&state=s');
    expect(auth.getLoginCallbackError()).toBe('access_denied');
  });
});

describe('(e) a live session comes back signed in with the return-to preserved', () => {
  it('authenticated callback: signed in, the opened URL restored in place (no reload that would lose the session)', async () => {
    const nav = vi.fn();
    auth.__setNavigateForTests(nav);
    window.sessionStorage.setItem(auth.RECOVERY_ATTEMPT_KEY, String(Date.now()));
    window.sessionStorage.setItem(auth.RECOVERY_INFLIGHT_KEY, JSON.stringify({ value: '1', at: Date.now() }));
    window.sessionStorage.setItem(auth.RETURN_TO_KEY, JSON.stringify({ path: `${BASE}dashboard.html?tab=2`, at: Date.now() }));
    await load('dashboard.html#state=s&session_state=x&code=c', true);
    expect(auth.getAuthStatus()).toBe('authenticated');
    expect(nav).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe(`${BASE}dashboard.html?tab=2`);
    expect(auth.hasSessionHint()).toBe(true);
    expect(kc()['login']).not.toHaveBeenCalled();
  });

  it('an ordinary sign-in to the same page uses replaceState, not a full navigation', async () => {
    const nav = vi.fn();
    auth.__setNavigateForTests(nav);
    window.sessionStorage.setItem(auth.RETURN_TO_KEY, JSON.stringify({ path: `${BASE}dashboard.html?tab=2`, at: Date.now() }));
    await load('dashboard.html#state=s&session_state=x&code=c', true);
    expect(nav).not.toHaveBeenCalled(); // same pathname: replaceState avoids a reload that would lose the token
    expect(window.location.pathname + window.location.search).toBe(`${BASE}dashboard.html?tab=2`);
  });

  it('the request marks itself in flight before leaving, for the page it returns to', async () => {
    withHint();
    await load('dashboard.html');
    expect(window.sessionStorage.getItem(auth.RECOVERY_INFLIGHT_KEY)).not.toBeNull();
  });

  it('the whole round trip: one prompt=none, signed in, and a later blocked-iframe reload can try recovery again', async () => {
    withHint();
    await load('profile.html');
    expect(lastLogin()).toMatchObject({ prompt: 'none', redirectUri: page('profile.html') });
    await load('profile.html#state=s&session_state=x&code=c', true);
    expect(auth.getAuthStatus()).toBe('authenticated');
    // The marker is cleared on successful recovery so a later blocked-iframe load can
    // trigger another prompt=none (the session is still live, so it will succeed again).
    await load('profile.html', false);
    expect(kc()['login']).toHaveBeenCalledTimes(1);
  });
});
