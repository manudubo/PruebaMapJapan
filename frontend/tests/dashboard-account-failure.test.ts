// A failed account load (GET /users/me) must never lead to an automatic Keycloak navigation:
// the passkey campaign redirects to Keycloak, so it only runs for a healthy session
// (docs/design/SESSION-MANAGEMENT.md, G5). Real dashboard.ts, client.ts and passkeyCampaign.ts;
// only keycloak-js and fetch are fake. The device is "new": no pnk_<sub> cookie.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const kc = vi.hoisted(() => ({ login: vi.fn(async () => {}) }));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    refreshToken: string | undefined; // a real session has one: without it the session cannot be revalidated at all
    tokenParsed: Record<string, unknown> | undefined;
    init = vi.fn(async () => {
      this.authenticated = true;
      this.token = 'tok';
      this.refreshToken = 'refresh';
      this.tokenParsed = { sub: 'kc-user-1', name: 'Ana Perez', email: 'ana@example.com' };
      return true;
    });
    login = kc.login;
    isTokenExpired = vi.fn(() => false);
    updateToken = vi.fn(async () => true);
  },
}));
vi.mock('@/components/Navbar', () => ({}));
vi.mock('@/components/SearchBar', () => ({}));

const DASHBOARD_BODY = (() => {
  const html = readFileSync(resolve(__dirname, '..', 'dashboard.html'), 'utf8');
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
})();

const USER = { id: 1, name: 'Ana Perez', email: 'ana@example.com', preferences: null, email_verified: true };
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const pathOf = (input: RequestInfo | URL): string => new URL(String(input)).pathname.replace(/^.*\/api/, '');

function stubApi(handler: (path: string) => Response): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => handler(pathOf(input))));
}

const requested = (): string[] => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([u]) => pathOf(u as string));

async function loadDashboard(): Promise<void> {
  vi.resetModules();
  await import('@/pages/dashboard');
  // The trips request is the last step of loadAuthenticated, after the campaign decision.
  await vi.waitFor(() => expect(requested()).toContain('/trips'));
  await vi.waitFor(() => expect(document.querySelector('#trips-grid [aria-busy="true"]')).toBeNull());
}

beforeEach(() => {
  localStorage.clear(); // the "seen verified" hint of an earlier test must not carry over
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true, writable: true });
  document.cookie = 'pnk_kc-user-1=; max-age=0';
  kc.login.mockClear();
  document.body.innerHTML = DASHBOARD_BODY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('dashboard campaigns after a failed account load', () => {
  it('a persistent 401 on /users/me shows the session-ended notice and never calls login()', async () => {
    stubApi(() => json(401, { error: 'unauthorized' }));
    await loadDashboard();
    expect(document.getElementById('session-ended-notice')).not.toBeNull();
    expect(kc.login).not.toHaveBeenCalled();
    expect(document.cookie).not.toContain('pnk_kc-user-1='); // the device stays "new"
  });

  it('a network error on /users/me does not start the campaign', async () => {
    stubApi((path) => {
      if (path === '/users/me') throw new TypeError('Failed to fetch');
      return json(200, { success: true, data: [] });
    });
    await loadDashboard();
    expect(kc.login).not.toHaveBeenCalled();
    expect(document.cookie).not.toContain('pnk_kc-user-1=');
  });

  it('a 500 on /users/me does not start the campaign either', async () => {
    stubApi((path) => (path === '/users/me' ? json(500, { error: 'boom' }) : json(200, { success: true, data: [] })));
    await loadDashboard();
    expect(kc.login).not.toHaveBeenCalled();
  });

  it('a healthy account on a new device still gets the passkey campaign (unchanged)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/users/me')) return json(200, { success: true, data: USER });
      if (url.includes('/account/credentials')) return json(200, [{ type: 'webauthn-passwordless', userCredentialMetadatas: [] }]);
      return json(200, { success: true, data: [] });
    }));
    await loadDashboard();
    // The campaign code is a lazy chunk: it runs a moment after sign-in.
    await vi.waitFor(() => expect(kc.login).toHaveBeenCalledWith(expect.objectContaining({ action: 'webauthn-register-passwordless' })));
    expect(document.cookie).toContain('pnk_kc-user-1=1');
  });

  it('403 email_not_verified: no campaign redirect and nothing fetched behind the verification screen', async () => {
    stubApi((path) => (path === '/users/me' ? json(403, { code: 'email_not_verified' }) : json(200, { success: true, data: [] })));
    vi.resetModules();
    await import('@/pages/dashboard');
    await vi.waitFor(() => expect(requested()).toContain('/users/me'));
    await new Promise((r) => setTimeout(r, 50));
    expect(kc.login).not.toHaveBeenCalled();
    expect(requested()).not.toContain('/trips');
  });
});
