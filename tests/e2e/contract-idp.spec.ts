import { expect, test } from './fixtures/kc-admin';
import { probe, probeReport } from './fixtures/probe';
import {
  APP_ORIGIN, CLIENT_ID, KEYCLOAK_URL, LOGOUT_REDIRECT_URI, OIDC, REALM, REDIRECT_URI, REQUIRE_KC, THROWAWAY_PASSWORD,
  authorizeUrl, claimsOf, logoutUrl, pkce, refreshRequest, signIn, uniqueUser,
} from './fixtures/realStack';
import type { RealSession } from './fixtures/realStack';
import { idpContract } from './fixtures/contracts';

/**
 * CONTRACT: the Keycloak facts that the e2e fakes (mockSessionIdp, mockKeycloak, qa-followup's
 * fakeIdp) rely on, asserted against the REAL Keycloak 26.6.1 with the realm applied from
 * terraform/keycloak. The expected values come from contracts/idp-fidelity.json, the same file the
 * fakes build their answers from (fixtures/contracts.ts), so a fake cannot drift from reality
 * without this spec (or fake-fidelity.spec.ts) failing. Audit: docs/design/TEST-FIDELITY.md.
 *
 * Needs the stack of keycloak-flow.yml (Keycloak + KC_ADMIN_CLIENT_ID/SECRET). Locally without it
 * every test is fixme; with CI_KEYCLOAK=1 a missing precondition FAILS.
 */

const C = idpContract;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  const realm = await probe(request, `${KEYCLOAK_URL}/realms/${REALM}`);
  const up = !!realm?.ok() && !!process.env.KC_ADMIN_CLIENT_ID && !!process.env.KC_ADMIN_CLIENT_SECRET;
  test.fixme(!up && !REQUIRE_KC, 'needs Keycloak with realm japan-trip and KC_ADMIN_CLIENT_ID/SECRET (keycloak-flow.yml)');
  expect(realm?.ok(), `realm ${REALM}: ${probeReport(`${KEYCLOAK_URL}/realms/${REALM}`)}`).toBe(true);
});

/** Fragment of a 302 Location, as the app's silent iframe / redirect handler sees it. */
function fragmentOf(location: string | undefined): URLSearchParams {
  expect(location, 'Location header').toBeTruthy();
  return new URLSearchParams(new URL(location!).hash.slice(1));
}

const sorted = (keys: Iterable<string>): string[] => [...keys].sort();

/** Create a password-only user, sign it in, run `body`, always clean up. */
async function withSession(
  { browser, kcAdmin }: { browser: import('@playwright/test').Browser; kcAdmin: { createUser: (u: string, p: string | null) => Promise<void>; clearRequiredActions: (u: string) => Promise<void>; deleteUser: (u: string) => Promise<void> } },
  body: (session: RealSession, username: string) => Promise<void>,
): Promise<void> {
  const username = uniqueUser('contract-idp');
  await kcAdmin.createUser(username, THROWAWAY_PASSWORD);
  await kcAdmin.clearRequiredActions(username); // no passkey-enrolment detour on the first sign-in
  let session: RealSession | undefined;
  try {
    session = await signIn(browser, username, THROWAWAY_PASSWORD);
    await body(session, username);
  } finally {
    await session?.context.close();
    await kcAdmin.deleteUser(username);
  }
}

test.describe('Keycloak contract (what the IdP fakes encode)', () => {
  test('token response and claims carry what keycloak-js and the app read (fake: fakeTokenResponse)', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ tokens, nonce }, username) => {
      for (const key of C.tokenResponse.requiredKeys) expect(tokens, `token response key ${key}`).toHaveProperty(key);
      expect(tokens['token_type']).toBe(C.tokenResponse.tokenType);
      expect(typeof tokens['expires_in']).toBe('number');

      const access = claimsOf(tokens.access_token);
      for (const claim of C.accessTokenClaims) expect(access, `access token claim ${claim}`).toHaveProperty(claim);
      expect(access['typ']).toBe('Bearer');
      expect(access['azp']).toBe(CLIENT_ID);
      expect(access['iss']).toBe(`${KEYCLOAK_URL}/realms/${REALM}`);
      expect(access['preferred_username']).toBe(username);

      const id = claimsOf(tokens.id_token);
      for (const claim of C.idTokenClaims) expect(id, `ID token claim ${claim}`).toHaveProperty(claim);
      expect(id['nonce']).toBe(nonce); // keycloak-js rejects the token when this is not its nonce
      expect(id['typ']).toBe('ID');
      expect(id['sid']).toBe(access['sid']);
    });
  });

  test('refresh with a live session answers 200 with a full token set; CORS lets the app origin read it', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context, tokens }) => {
      const res = await refreshRequest(context.request, tokens.refresh_token);
      expect(res.status()).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      for (const key of C.tokenResponse.requiredKeys) expect(body).toHaveProperty(key);
      // keycloak-js sends the request with credentials: a wildcard origin would be rejected.
      expect(res.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);
      expect(res.headers()['access-control-allow-credentials']).toBe(C.tokenEndpointCors.allowCredentials);

      const preflight = await context.request.fetch(`${OIDC}/token`, {
        method: 'OPTIONS',
        headers: { origin: APP_ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      });
      expect(preflight.status()).toBe(C.tokenEndpointCors.optionsStatus);
      expect(preflight.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);
    });
  });

  test('refresh with an unknown refresh token answers 400 invalid_grant (the only thing keycloak-js treats as "session over")', async ({ request }) => {
    const res = await refreshRequest(request, 'not-a-real-refresh-token');
    expect(res.status()).toBe(C.refresh.unknownToken.status);
    expect(await res.json()).toEqual(C.refresh.unknownToken.body);
  });

  test('silent check-sso: prompt=none answers a code with a session, login_required without; a plain request shows the login page only without a session', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context }) => {
      // The cookies the silent iframe depends on (SameSite none + third-party storage is the app's gap G-ITP).
      const names = (await context.cookies()).map((c) => c.name);
      for (const name of C.logout.sessionCookies) expect(names).toContain(name);

      const silent = await context.request.get(authorizeUrl({ prompt: 'none', state: 'abc' }), { maxRedirects: 0 });
      expect(silent.status()).toBe(302);
      const hit = fragmentOf(silent.headers()['location']);
      expect(sorted(hit.keys())).toEqual(sorted(C.authorize.codeFragmentKeys));
      expect(hit.get('state')).toBe('abc');
      expect(silent.headers()['location']).toMatch(new RegExp(`^${REDIRECT_URI.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}#`));

      // A signed-in browser that opens the login page is sent straight back with a code (state B of SESSION-MANAGEMENT).
      const plain = await context.request.get(authorizeUrl({ state: 'abc' }), { maxRedirects: 0 });
      expect(plain.status()).toBe(302);
      expect(fragmentOf(plain.headers()['location']).has('code')).toBe(true);

      // A browser with no cookies: prompt=none never shows a page.
      const anon = await browser.newContext();
      try {
        const none = await anon.request.get(authorizeUrl({ prompt: 'none', state: 'abc' }), { maxRedirects: 0 });
        expect(none.status()).toBe(302);
        const err = fragmentOf(none.headers()['location']);
        expect(sorted(err.keys())).toEqual(sorted(C.authorize.loginRequiredFragmentKeys));
        expect(err.get('error')).toBe(C.authorize.loginRequiredError);
        expect(err.get('state')).toBe('abc');

        const login = await anon.request.get(authorizeUrl({ state: 'abc' }), { maxRedirects: 0 });
        expect(login.status()).toBe(200);
        expect(login.headers()['content-type']).toContain('text/html');
      } finally {
        await anon.close();
      }
    });
  });

  test('RP-initiated logout: 302 straight to the registered URI, cookies cleared, then refresh 400 invalid_grant and prompt=none login_required', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context, tokens }) => {
      const res = await context.request.get(
        logoutUrl({ id_token_hint: tokens.id_token, client_id: CLIENT_ID, post_logout_redirect_uri: LOGOUT_REDIRECT_URI, state: 'bye' }),
        { maxRedirects: 0 },
      );
      expect(res.status()).toBe(C.logout.redirectStatus);
      const back = new URL(res.headers()['location']!);
      expect(`${back.origin}${back.pathname}`).toBe(LOGOUT_REDIRECT_URI);
      expect(back.searchParams.get('state')).toBe('bye');
      const setCookie = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value).join('\n');
      for (const name of C.logout.clearedCookies) expect(setCookie).toMatch(new RegExp(`${name}=;.*Max-Age=0`, 's'));
      expect((await context.cookies()).map((c) => c.name)).not.toContain('KEYCLOAK_IDENTITY');

      // The session is dead for every client: this is the answer the fakes give when alive=false.
      const dead = await refreshRequest(context.request, tokens.refresh_token);
      expect(dead.status()).toBe(C.refresh.sessionEnded.status);
      expect(await dead.json()).toEqual(C.refresh.sessionEnded.body);
      expect(dead.headers()['content-type']).toContain('application/json');
      expect(dead.headers()['access-control-allow-origin']).toBe(APP_ORIGIN); // the page can read the 400

      const none = await context.request.get(authorizeUrl({ prompt: 'none' }), { maxRedirects: 0 });
      expect(fragmentOf(none.headers()['location']).get('error')).toBe(C.authorize.loginRequiredError);
      const login = await context.request.get(authorizeUrl(), { maxRedirects: 0 });
      expect(login.status()).toBe(200);

      // Logging out again with no session is still a plain redirect (the app can double-submit).
      const again = await context.request.get(logoutUrl({ client_id: CLIENT_ID, post_logout_redirect_uri: LOGOUT_REDIRECT_URI }), { maxRedirects: 0 });
      expect(again.status()).toBe(C.logout.redirectStatus);
    });
  });

  test('logout without id_token_hint: a live session gets a confirmation page (nothing ended), no session is redirected; an unregistered URI and no parameters never redirect', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context, tokens }) => {
      const evil = await context.request.get(
        logoutUrl({ client_id: CLIENT_ID, post_logout_redirect_uri: 'http://evil.example/' }),
        { maxRedirects: 0 },
      );
      expect(evil.status()).toBe(C.logout.unregisteredRedirectStatus);
      expect(evil.headers()['location']).toBeUndefined();

      const bare = await context.request.get(`${OIDC}/logout`, { maxRedirects: 0 });
      expect(bare.status()).toBe(C.logout.noParamsStatus);

      // client_id + registered URI is NOT enough while the session is alive: Keycloak asks the user.
      const hintless = await context.request.get(
        logoutUrl({ client_id: CLIENT_ID, post_logout_redirect_uri: LOGOUT_REDIRECT_URI }),
        { maxRedirects: 0 },
      );
      expect(hintless.status()).toBe(C.logout.hintlessLiveSessionStatus);
      expect(hintless.headers()['location']).toBeUndefined();
      expect(hintless.headers()['content-type']).toContain('text/html');
      // None of the three requests ended the session.
      expect((await refreshRequest(context.request, tokens.refresh_token)).status()).toBe(200);
    });
  });

  test('a session ended by an admin (or expiry) refuses refresh exactly like a logout', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context, tokens }, username) => {
      await kcAdmin.logoutUser(username);
      const dead = await refreshRequest(context.request, tokens.refresh_token);
      expect(dead.status()).toBe(C.refresh.sessionEnded.status);
      expect(await dead.json()).toEqual(C.refresh.sessionEnded.body);
    });
  });

  test('authorize without a PKCE challenge is refused (the fake refuses it too); an unknown client or redirect URI is a 400 page', async ({ request }) => {
    const noPkce = await request.get(authorizeUrl({ challenge: null, state: 's1' }), { maxRedirects: 0 });
    expect(noPkce.status()).toBe(302);
    expect(fragmentOf(noPkce.headers()['location']).get('error')).toBe(C.authorize.missingPkceError);

    const { challenge } = pkce();
    const unknownClient = await request.get(authorizeUrl({ challenge, clientId: 'no-such-client' }), { maxRedirects: 0 });
    expect(unknownClient.status()).toBe(C.authorize.badClientOrRedirectStatus);
    const badRedirect = await request.get(authorizeUrl({ challenge, redirectUri: 'http://evil.example/cb' }), { maxRedirects: 0 });
    expect(badRedirect.status()).toBe(C.authorize.badClientOrRedirectStatus);
    expect(badRedirect.headers()['location']).toBeUndefined();
  });

  test('the account REST API lists credentials per type with the keys the passkey onboarding reads (fake: mockAccountCredentials)', async ({ browser, kcAdmin }) => {
    await withSession({ browser, kcAdmin }, async ({ context, tokens }) => {
      for (const type of C.accountCredentials.types) {
        const res = await context.request.get(`${KEYCLOAK_URL}/realms/${REALM}/account/credentials?type=${type}`, {
          headers: { Authorization: `Bearer ${tokens.access_token}`, origin: APP_ORIGIN, accept: 'application/json' },
        });
        expect(res.status(), type).toBe(200);
        expect(res.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);
        const entries = (await res.json()) as Array<Record<string, unknown>>;
        expect(entries).toHaveLength(1);
        for (const key of C.accountCredentials.entryKeys) expect(entries[0], `${type}: ${key}`).toHaveProperty(key);
        expect(entries[0]!['type']).toBe(type);
        const metas = entries[0]!['userCredentialMetadatas'] as Array<{ credential: Record<string, unknown> }>;
        // A password-only user: one password credential, no passkey (an empty list, not a missing entry).
        expect(metas).toHaveLength(type === 'password' ? 1 : 0);
        for (const meta of metas) for (const key of C.accountCredentials.credentialKeys) expect(meta.credential).toHaveProperty(key);
      }
    });
  });

  test('the third-party-cookie check page keycloak-js loads first answers 200 html and posts a support message', async ({ request }) => {
    const res = await request.get(`${OIDC}/3p-cookies/step1.html`);
    expect(res.status()).toBe(C.thirdPartyCookieStep1.status);
    expect(res.headers()['content-type']).toContain(C.thirdPartyCookieStep1.contentTypePrefix);
    const body = await res.text();
    for (const needle of C.thirdPartyCookieStep1.mentions) expect(body).toContain(needle);
  });
});
