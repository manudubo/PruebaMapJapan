import type { BrowserContext, Page, Request } from '@playwright/test';

/**
 * A small STATEFUL fake of the Keycloak endpoints keycloak-js uses, for session-lifecycle specs
 * (tests/e2e/session-lifecycle.spec.ts). Unlike mockKeycloakLoggedIn/Out (a fixed answer per
 * page), the SSO session here is one flag shared by every tab of the context, like the real
 * Keycloak cookie:
 *
 *   alive = true   authorize (silent or top-level) answers with a code, refresh works,
 *                  the logout endpoint ends the session and redirects back
 *   alive = false  prompt=none answers login_required, refresh answers 400 invalid_grant,
 *                  a normal authorize request shows a "login page" and stays there
 *
 * `down = true` makes every request fail like an unreachable host. Behaviour verified against a
 * real Keycloak 26.6.1 in docs/design/SESSION-MANAGEMENT.md. The app is built with
 * VITE_KEYCLOAK_URL=http://localhost:8080 (the CI build).
 */

export interface SessionIdp {
  alive: boolean;
  down: boolean;
  /** Access token lifetime in seconds (short values make keycloak-js refresh soon). */
  tokenLifetimeS: number;
  /** Top-level Keycloak navigations seen, e.g. "auth?prompt=none", "registrations", "logout". */
  navigations: string[];
  refreshRequests: number;
  /** Last logout request's query parameters. */
  logoutParams: URLSearchParams | null;
  /** Finish a login the app started with a top-level navigation: session alive, back to the app. */
  completeLogin(page: Page, authorizeUrl: URL): Promise<void>;
}

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.sig`;
}

const KC = /:8080\//;

const isTopLevel = (r: Request): boolean => r.isNavigationRequest() && r.frame() === r.frame().page().mainFrame();

export async function mockSessionIdp(
  target: Page | BrowserContext,
  init: Partial<Pick<SessionIdp, 'alive' | 'tokenLifetimeS'>> = {},
): Promise<SessionIdp> {
  const idp: SessionIdp = {
    alive: init.alive ?? false,
    down: false,
    tokenLifetimeS: init.tokenLifetimeS ?? 300,
    navigations: [],
    refreshRequests: 0,
    logoutParams: null,
    async completeLogin(page, authorizeUrl) {
      idp.alive = true;
      const redirectUri = authorizeUrl.searchParams.get('redirect_uri');
      const state = authorizeUrl.searchParams.get('state');
      const nonce = authorizeUrl.searchParams.get('nonce') ?? '';
      if (!redirectUri || !state) throw new Error(`not an authorize request: ${authorizeUrl.href}`);
      await page.goto(`${redirectUri}#state=${encodeURIComponent(state)}&session_state=s1&code=${encodeURIComponent(nonce)}`);
    },
  };

  await target.route(KC, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (idp.down) return route.abort('connectionrefused');
    const cors = {
      'access-control-allow-origin': req.headers()['origin'] ?? '*',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, authorization',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const endpoint = url.pathname.split('/openid-connect/')[1] ?? url.pathname.split('/').pop() ?? '';

    if (url.pathname.endsWith('/3p-cookies/step1.html')) {
      return route.fulfill({ contentType: 'text/html', body: '<script>parent.postMessage("supported","*")</script>' });
    }

    if (endpoint === 'auth' || endpoint === 'registrations' || endpoint === 'logout') {
      if (isTopLevel(req)) {
        const prompt = url.searchParams.get('prompt');
        idp.navigations.push(endpoint + (prompt ? `?prompt=${prompt}` : ''));
      }
    }

    if (endpoint === 'auth') {
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const nonce = url.searchParams.get('nonce') ?? '';
      if (idp.alive) {
        return route.fulfill({
          status: 302,
          headers: { location: `${redirectUri}#state=${state}&session_state=s1&code=${encodeURIComponent(nonce)}` },
        });
      }
      if (url.searchParams.get('prompt') === 'none') {
        return route.fulfill({ status: 302, headers: { location: `${redirectUri}#error=login_required&state=${state}` } });
      }
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake Keycloak</title><h1 id="mock-kc">Fake Keycloak login</h1>' });
    }

    if (endpoint === 'registrations') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake Keycloak</title><h1 id="mock-kc-registration">Fake Keycloak registration</h1>' });
    }

    if (endpoint === 'logout') {
      idp.logoutParams = url.searchParams;
      idp.alive = false;
      const back = url.searchParams.get('post_logout_redirect_uri');
      return back
        ? route.fulfill({ status: 302, headers: { location: back } })
        : route.fulfill({ contentType: 'text/html', body: '<h1>Do you want to log out?</h1>' });
    }

    if (endpoint === 'token') {
      const body = new URLSearchParams(req.postData() ?? '');
      const refresh = body.get('grant_type') === 'refresh_token';
      if (refresh) idp.refreshRequests++;
      if (refresh && !idp.alive) {
        return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: '{"error":"invalid_grant","error_description":"Session not active"}' });
      }
      const now = Math.floor(Date.now() / 1000);
      const claims = {
        iat: now, exp: now + idp.tokenLifetimeS, sub: 'session-user-1', sid: 's1',
        name: 'Session User', preferred_username: 'session', email: 'session@example.test',
      };
      return route.fulfill({
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: jwt(claims),
          refresh_token: jwt({ ...claims, exp: now + 1800 }),
          // The authorization code is the nonce (see 'auth'); a refresh keeps the original one.
          id_token: jwt({ ...claims, nonce: refresh ? undefined : body.get('code') ?? '' }),
          token_type: 'Bearer',
          expires_in: idp.tokenLifetimeS,
        }),
      });
    }

    return route.fulfill({ status: 404, headers: cors, body: '' });
  });

  return idp;
}
