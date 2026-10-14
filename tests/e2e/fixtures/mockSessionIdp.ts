import type { BrowserContext, Page, Request } from '@playwright/test';
import { REFRESH_SESSION_ENDED_BODY, authorizeFragment, fakeTokenResponse, idpContract } from './contracts';
import { fulfillRedirect } from './redirect';

/**
 * A small STATEFUL fake of the Keycloak endpoints keycloak-js uses, for session-lifecycle specs
 * (tests/e2e/session-lifecycle.spec.ts). Unlike mockKeycloakLoggedIn/Out (a fixed answer per
 * page), the SSO session here is one flag shared by every tab of the context, like the real
 * Keycloak cookie. Every answer is built from contracts/idp-fidelity.json (fixtures/contracts.ts),
 * which contract-idp.spec.ts proves against a real Keycloak and fake-fidelity.spec.ts against this fake:
 *
 *   alive = true   authorize (silent or top-level) answers with a code, refresh works,
 *                  the logout endpoint ends the session and redirects back
 *   alive = false  prompt=none answers login_required, refresh answers 400 invalid_grant,
 *                  a normal authorize request shows a "login page" and stays there
 *
 * `iframeBlocked = true` emulates a browser that blocks third-party cookies/iframes (Safari ITP,
 * Brave, Firefox strict): authorize requests that are not top-level navigations (the hidden
 * check-sso iframe) answer login_required although the session is alive; top-level requests
 * still see the cookie.
 *
 * `down = true` makes every request fail like an unreachable host. Behaviour verified against a
 * real Keycloak 26.6.1 in docs/design/SESSION-MANAGEMENT.md. The app is built with
 * VITE_KEYCLOAK_URL=http://localhost:8080 (the CI build).
 */

export interface SessionIdp {
  alive: boolean;
  down: boolean;
  /** The silent (iframe) check answers login_required even while `alive`; top-level requests do not. */
  iframeBlocked: boolean;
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

const KC = /:8080\//;

const isTopLevel = (r: Request): boolean => r.isNavigationRequest() && r.frame() === r.frame().page().mainFrame();

export async function mockSessionIdp(
  target: Page | BrowserContext,
  init: Partial<Pick<SessionIdp, 'alive' | 'tokenLifetimeS' | 'iframeBlocked'>> = {},
): Promise<SessionIdp> {
  const idp: SessionIdp = {
    alive: init.alive ?? false,
    down: false,
    iframeBlocked: init.iframeBlocked ?? false,
    tokenLifetimeS: init.tokenLifetimeS ?? 300,
    navigations: [],
    refreshRequests: 0,
    logoutParams: null,
    async completeLogin(page, authorizeUrl) {
      idp.alive = true;
      const redirectUri = authorizeUrl.searchParams.get('redirect_uri');
      if (!redirectUri || !authorizeUrl.searchParams.get('state')) throw new Error(`not an authorize request: ${authorizeUrl.href}`);
      const nonce = authorizeUrl.searchParams.get('nonce') ?? '';
      await page.goto(`${redirectUri}#${authorizeFragment(authorizeUrl, { kind: 'code', sid: 's1', code: nonce }, `${authorizeUrl.origin}/realms/japan-trip`)}`);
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
      const nonce = url.searchParams.get('nonce') ?? '';
      const issuer = `${url.origin}/realms/japan-trip`;
      const back = (outcome: Parameters<typeof authorizeFragment>[1]) =>
        fulfillRedirect(route, `${redirectUri}#${authorizeFragment(url, outcome, issuer)}`);
      // The real Keycloak refuses a request without the S256 challenge before anything else.
      if (url.searchParams.get('code_challenge_method') !== idpContract.authorize.pkceMethod) return back({ kind: 'login_required' });
      if (idp.iframeBlocked && !isTopLevel(req)) return back({ kind: 'login_required' });
      if (idp.alive) return back({ kind: 'code', sid: 's1', code: nonce });
      if (url.searchParams.get('prompt') === 'none') return back({ kind: 'login_required' });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake Keycloak</title><h1 id="mock-kc">Fake Keycloak login</h1>' });
    }

    if (endpoint === 'registrations') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake Keycloak</title><h1 id="mock-kc-registration">Fake Keycloak registration</h1>' });
    }

    if (endpoint === 'logout') {
      idp.logoutParams = url.searchParams;
      const back = url.searchParams.get('post_logout_redirect_uri');
      const confirmation = () => route.fulfill({ status: idpContract.logout.noParamsStatus, contentType: 'text/html', body: '<h1>Do you want to log out?</h1>' });
      if (!back) return confirmation();
      // Only URIs registered on the client are honoured (terraform post_logout_uris: <origin><base>index.html and <origin>/).
      if (!/^http:\/\/localhost:\d+(\/PruebaMapJapan\/index\.html|\/)$/.test(back)) {
        return route.fulfill({ status: idpContract.logout.unregisteredRedirectStatus, contentType: 'text/html', body: '<h1>Invalid redirect uri</h1>' });
      }
      // Without id_token_hint a live session is NOT ended silently: Keycloak asks the user first.
      if (idp.alive && !url.searchParams.get('id_token_hint')) return confirmation();
      idp.alive = false;
      const target = new URL(back);
      const state = url.searchParams.get('state');
      if (state) target.searchParams.set('state', state);
      return fulfillRedirect(route, target.href);
    }

    if (endpoint === 'token') {
      const body = new URLSearchParams(req.postData() ?? '');
      const refresh = body.get('grant_type') === 'refresh_token';
      if (refresh) idp.refreshRequests++;
      if (refresh && !idp.alive) {
        return route.fulfill({ status: idpContract.refresh.sessionEnded.status, headers: cors, contentType: 'application/json', body: REFRESH_SESSION_ENDED_BODY });
      }
      return route.fulfill({
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify(fakeTokenResponse({
          iss: `${url.origin}/realms/japan-trip`, sub: 'session-user-1', sid: 's1',
          name: 'Session User', preferred_username: 'session', email: 'session@example.test',
          lifetimeS: idp.tokenLifetimeS,
          // The authorization code is the nonce (see 'auth'); a refresh keeps the original one.
          ...(refresh ? {} : { nonce: body.get('code') ?? '' }),
        })),
      });
    }

    return route.fulfill({ status: 404, headers: cors, body: '' });
  });

  return idp;
}
