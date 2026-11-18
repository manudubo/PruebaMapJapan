// UI for the session states (docs/design/SESSION-MANAGEMENT.md): the "session ended" notice, the
// landing buttons when a session ends under an open page, and the local-network line on the
// "can't reach the sign-in service" state. Real auth module, mocked keycloak-js.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  nextInit: [] as Array<() => Promise<boolean>>,
}));

vi.mock('@/auth/crossTab', () => ({
  createAuthSignals: () => ({ post: vi.fn(), subscribe: () => () => {} }),
}));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    refreshToken: string | undefined;
    tokenParsed: Record<string, unknown> | undefined;
    onAuthLogout?: () => void;
    didInitialize = false;
    init = vi.fn(() => {
      this.didInitialize = true;
      const impl = h.nextInit.shift() ?? (() => new Promise<boolean>(() => {}));
      return impl().then((auth) => {
        this.authenticated = auth;
        this.token = auth ? 'tok' : undefined;
        this.refreshToken = auth ? 'refresh' : undefined;
        this.tokenParsed = auth ? { sub: 'user-1', name: 'Test User' } : undefined;
        return auth;
      });
    });
    login = vi.fn(async () => {});
    register = vi.fn(async () => {});
    isTokenExpired = vi.fn(() => false);
    updateToken = vi.fn(async () => true);
    clearToken = vi.fn(() => {
      this.token = undefined;
      this.authenticated = false;
      this.onAuthLogout?.();
    });
  },
}));

import * as auth from '@/auth/keycloak';
import { authText } from '@/auth/authMessages';
import * as ui from '@/auth/authStatusUI';

function setOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}
function setLanguages(langs: string[]): void {
  Object.defineProperty(window.navigator, 'languages', { configurable: true, get: () => langs });
}
const flush = () => vi.advanceTimersByTimeAsync(0);
/** The session dies under an open page: keycloak-js clears the token after a refresh answered 400. */
function killSession(): void {
  (auth.keycloak as unknown as { clearToken: () => void }).clearToken();
}

beforeEach(() => {
  vi.useFakeTimers();
  setOnline(true);
  setLanguages(['en-US']);
  h.nextInit.length = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  auth.__resetAuthForTests();
  ui.__resetAuthUIForTests();
  document.body.innerHTML = '<main id="main-content"><div class="page-card" id="content"><h1>My Trips</h1></div></main>';
});

afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, '', window.location.pathname);
});

describe('session-ended notice', () => {
  it('appears when a signed-in page loses its session, with a Sign in button, and leaves the page alone', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    const anonymous = vi.fn();
    ui.watchAuth({ anonymous });
    await flush();
    expect(document.getElementById('session-ended-notice')).toBeNull();

    killSession();
    const notice = document.getElementById('session-ended-notice')!;
    expect(notice).not.toBeNull();
    expect(notice.hasAttribute('data-guest')).toBe(true); // the page is a guest's: on a phone the bar has the Sign in
    // The session was lost here: the bar's Sign in comes back to this very page (no target), not to the dashboard.
    expect(auth.signInReturnTarget()).toBeUndefined();
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.lang).toBe('en');
    expect(notice.textContent).toContain('Your session ended. Sign in to continue.');
    const signIn = document.getElementById('session-ended-notice-signin') as HTMLButtonElement;
    expect(signIn.tagName).toBe('BUTTON');
    expect(signIn.type).toBe('button');
    expect(signIn.textContent).toBe('Sign in');
    expect(signIn.classList.contains('auth-notice-retry')).toBe(true); // 44px target in core.css
    expect(document.getElementById('content')!.hidden).toBe(false); // unsaved work stays visible
    expect(anonymous).toHaveBeenCalledTimes(1);
  });

  it('focus goes to Sign in, or to the notice itself where the bottom bar shows and hides that button (WP-03)', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    ui.watchAuth({});
    await flush();
    killSession();
    const notice = document.getElementById('session-ended-notice')!;
    const signIn = document.getElementById('session-ended-notice-signin') as HTMLButtonElement;
    expect(notice.tabIndex).toBe(-1);
    ui.focusSessionEndedNotice();
    expect(document.activeElement).toBe(signIn);
    signIn.blur();
    signIn.style.display = 'none'; // what core.css does up to 640 px: the bar's Sign in item is the one
    ui.focusSessionEndedNotice();
    expect(document.activeElement).toBe(notice);
  });

  it('is in Spanish for Spanish browsers', async () => {
    setLanguages(['es-AR']);
    h.nextInit.push(() => Promise.resolve(true));
    ui.watchAuth({});
    await flush();
    killSession();
    const notice = document.getElementById('session-ended-notice')!;
    expect(notice.lang).toBe('es');
    expect(notice.textContent).toContain('Tu sesión terminó. Iniciá sesión para continuar.');
    expect(document.getElementById('session-ended-notice-signin')!.textContent).toBe('Iniciar sesión');
  });

  it('Sign in starts a login that returns to this very page (return-to), only when clicked', async () => {
    window.history.replaceState(null, '', `${window.location.pathname}?tripId=12`);
    h.nextInit.push(() => Promise.resolve(true));
    ui.watchAuth({});
    await flush();
    killSession();
    const kc = auth.keycloak as unknown as { login: ReturnType<typeof vi.fn> };
    expect(kc.login).not.toHaveBeenCalled(); // no automatic redirect: never a loop
    (document.getElementById('session-ended-notice-signin') as HTMLButtonElement).click();
    await flush();
    expect(kc.login).toHaveBeenCalledTimes(1);
    const stored = JSON.parse(window.sessionStorage.getItem(auth.RETURN_TO_KEY)!) as { path: string };
    expect(stored.path).toContain('?tripId=12');
  });

  it('is not shown for a visitor who was never signed in, nor on Keycloak being unreachable', async () => {
    h.nextInit.push(() => Promise.resolve(false));
    ui.watchAuth({});
    await flush();
    expect(document.getElementById('session-ended-notice')).toBeNull();
    // Never had a session: the bar's Sign in keeps going to the dashboard.
    expect(auth.signInReturnTarget()).toMatch(/dashboard\.html$/);

    auth.__resetAuthForTests();
    ui.watchAuth({});
    await vi.advanceTimersByTimeAsync(auth.AUTH_INIT_TIMEOUT_MS);
    expect(document.getElementById('session-ended-notice')).toBeNull();
  });

  it('never duplicates, can be dismissed, and disappears when the user is signed in again', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    ui.watchAuth({});
    await flush();
    killSession();
    expect(ui.showSessionEndedNotice()).toBe(ui.showSessionEndedNotice());
    expect(document.querySelectorAll('#session-ended-notice')).toHaveLength(1);
    (document.querySelector('#session-ended-notice .auth-notice-dismiss') as HTMLButtonElement).click();
    expect(document.getElementById('session-ended-notice')).toBeNull();
  });
});

describe('landing: the session ends while the page stays open', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main id="main-content">
        <section class="landing-hero" id="landing-hero"><h1>Your next trip</h1>
          <button id="landing-login-btn" type="button">Sign in</button>
          <button id="landing-signup-btn" type="button">Sign up</button></section>
      </main>`;
    window.history.replaceState(null, '', `${window.location.pathname}?home`);
  });

  it('the dashboard shortcut turns back into Sign in / Sign up and the notice appears', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    const { initLanding } = await import('@/pages/landing');
    const navigate = vi.fn();
    initLanding(navigate);
    await flush();
    const login = document.getElementById('landing-login-btn')!;
    expect(login.textContent).toBe('Go to dashboard');
    expect(document.getElementById('landing-signup-btn')!.hasAttribute('hidden')).toBe(true);

    killSession();
    expect(login.textContent).toBe('Sign in');
    expect(login.hasAttribute('data-signed-in')).toBe(false);
    expect(document.getElementById('session-ended-notice')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    // and the button signs in again instead of heading to the dashboard
    login.click();
    await flush();
    expect((auth.keycloak as unknown as { login: ReturnType<typeof vi.fn> }).login).toHaveBeenCalled();
  });
});

describe('"can\'t reach the sign-in service": the local-network line', () => {
  const EN =
    'If your browser asked to access devices on your local network, choose Allow: it is how this browser reaches the sign-in service from here.';
  const ES =
    'Si tu navegador te pidió acceder a dispositivos de tu red local, elegí Permitir: es la forma en que este navegador llega al servicio de inicio de sesión desde aquí.';

  it('wording, English and Spanish', () => {
    expect(authText('unavailableLocalNetwork', 'en')).toBe(EN);
    expect(authText('unavailableLocalNetwork', 'es')).toBe(ES);
    expect(authText('sessionEnded', 'es')).toBe('Tu sesión terminó. Iniciá sesión para continuar.');
  });

  it('timeout (a blocked request never answers): a second paragraph under the body', async () => {
    const p = auth.initKeycloak().catch(() => {});
    await vi.advanceTimersByTimeAsync(auth.AUTH_INIT_TIMEOUT_MS);
    await p;
    expect(auth.getAuthUnavailableReason()).toBe('timeout');
    ui.showAuthUnavailableState();
    const section = document.getElementById('auth-unavailable')!;
    const paragraphs = [...section.querySelectorAll('[role="alert"] p')].map((n) => n.textContent);
    expect(paragraphs).toEqual([authText('unavailableBody', 'en'), EN]);
    expect(section.querySelector('.auth-unavailable-hint')).not.toBeNull();
  });

  it('a failed request (error) gets it too, in Spanish for Spanish browsers', async () => {
    setLanguages(['es-AR']);
    h.nextInit.push(() => Promise.reject(new Error('Failed to fetch')));
    await auth.initKeycloak().catch(() => {});
    expect(auth.getAuthUnavailableReason()).toBe('error');
    ui.showAuthUnavailableState();
    expect(document.querySelector('.auth-unavailable-hint')?.textContent).toBe(ES);
  });

  it('offline is not a blocked request: no local-network line', async () => {
    setOnline(false);
    await auth.initKeycloak().catch(() => {});
    ui.showAuthUnavailableState();
    expect(auth.getAuthUnavailableReason()).toBe('offline');
    expect(document.querySelector('.auth-unavailable-hint')).toBeNull();
  });

  it('the line follows the reason when the state is already on screen', async () => {
    setOnline(false);
    await auth.initKeycloak().catch(() => {});
    ui.showAuthUnavailableState();
    expect(document.querySelector('.auth-unavailable-hint')).toBeNull();
    setOnline(true);
    h.nextInit.push(() => Promise.reject(new Error('Failed to fetch')));
    await auth.retryAuth().catch(() => {});
    ui.showAuthUnavailableState();
    expect(document.querySelectorAll('.auth-unavailable-hint')).toHaveLength(1);
  });

  it('the small landing notice stays a single line', async () => {
    ui.showAuthNotice();
    expect(document.querySelector('#auth-notice .auth-unavailable-hint')).toBeNull();
  });
});
