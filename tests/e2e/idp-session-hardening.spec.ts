import { expect, test } from './fixtures/kc-admin';
import {
  CLIENT_ID, KEYCLOAK_URL, LOGOUT_REDIRECT_URI, MASTER_PW_FILE, OIDC, REALM, REQUIRE_KC, THROWAWAY_PASSWORD,
  authorizeUrl, claimsOf, logoutUrl, masterToken, readRealm, refreshRequest, signIn, uniqueUser,
} from './fixtures/realStack';
import type { APIRequestContext } from '@playwright/test';
import type { RealSession } from './fixtures/realStack';

/**
 * Session hardening of the audit (docs/design/SESSION-AUDIT.md), against the REAL Keycloak 26.6.1
 * with the realm applied from terraform/keycloak (no app, no backend):
 *   SESS-AUDIT-01  refresh-token rotation is on in the realm Terraform creates
 *   SESS-AUDIT-02  the SPA client cannot mint an offline refresh token
 *
 * What the browser app does when Keycloak refuses a refresh (notice, no redirect) is pinned by
 * real-stack-journeys.spec.ts test 7 (strict single use, the harder case) and by
 * session-lifecycle.spec.ts (mocked IdP).
 *
 * Needs the stack of keycloak-flow.yml plus the master admin password file (throwaway Keycloak).
 * Locally without it every test is fixme; with CI_KEYCLOAK=1 a missing precondition FAILS.
 */

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  const realm = await request.get(`${KEYCLOAK_URL}/realms/${REALM}`, { timeout: 5000 }).catch(() => null);
  const up = !!realm?.ok() && !!process.env.KC_ADMIN_CLIENT_ID && !!process.env.KC_ADMIN_CLIENT_SECRET && !!MASTER_PW_FILE;
  test.fixme(!up && !REQUIRE_KC, 'needs Keycloak with realm japan-trip, KC_ADMIN_CLIENT_ID/SECRET and KC_MASTER_ADMIN_PASSWORD_FILE (keycloak-flow.yml)');
  expect(realm?.ok(), `realm ${REALM} at ${KEYCLOAK_URL}`).toBe(true);
  expect(MASTER_PW_FILE, 'KC_MASTER_ADMIN_PASSWORD_FILE').not.toBe('');
});

/** Create a password-only user, sign it in (optionally asking for `scope`), run `body`, always clean up. */
async function withSession(
  kcAdmin: { createUser: (u: string, p: string | null) => Promise<void>; clearRequiredActions: (u: string) => Promise<void>; deleteUser: (u: string) => Promise<void> },
  browser: import('@playwright/test').Browser,
  body: (session: RealSession, username: string) => Promise<void>,
  scope?: string,
): Promise<void> {
  const username = uniqueUser('hardening');
  await kcAdmin.createUser(username, THROWAWAY_PASSWORD);
  await kcAdmin.clearRequiredActions(username); // no passkey-enrolment detour on the first sign-in
  let session: RealSession | undefined;
  try {
    session = await signIn(browser, username, THROWAWAY_PASSWORD, scope);
    await body(session, username);
  } finally {
    await session?.context.close();
    await kcAdmin.deleteUser(username);
  }
}

test.describe('SESS-AUDIT-01: refresh-token rotation (real Keycloak)', () => {
  test('the realm Terraform creates rotates refresh tokens and tolerates exactly one retry', async ({ request }) => {
    const realm = await readRealm(request, 'revokeRefreshToken', 'refreshTokenMaxReuse');
    expect(realm).toEqual({ revokeRefreshToken: true, refreshTokenMaxReuse: 1 });
  });

  test('every refresh issues a new token that works; an already-used one is refused with invalid_grant and takes the chain down', async ({ browser, kcAdmin }) => {
    await withSession(kcAdmin, browser, async ({ context, tokens }) => {
      const refresh = async (refreshToken: string): Promise<{ status: number; body: Record<string, unknown> }> => {
        const res = await refreshRequest(context.request, refreshToken);
        return { status: res.status(), body: (await res.json()) as Record<string, unknown> };
      };

      // A refresh hands out a new refresh token, and the new one is what works next, again and again.
      let current = tokens.refresh_token;
      for (let i = 0; i < 3; i++) {
        const next = await refresh(current);
        expect(next.status, `refresh ${i + 1} of the chain`).toBe(200);
        expect(next.body['refresh_token'], 'a new refresh token').not.toBe(current);
        current = next.body['refresh_token'] as string;
      }

      // The answer to a refresh may be lost on the network, so the app retries with the token it has
      // just used. refresh_token_max_reuse = 1 accepts exactly that one retry ...
      const used = current;
      const first = await refresh(used);
      expect(first.status).toBe(200);
      const retry = await refresh(used);
      expect(retry.status, 'one tolerated reuse').toBe(200);
      // ... a second reuse is a replay (a stolen copy): refused with the answer keycloak-js reads as an
      // ended session, the same one an unknown token gets.
      const replay = await refresh(used);
      expect(replay.status).toBe(400);
      expect(replay.body['error']).toBe('invalid_grant');

      // Reuse detection ends the whole chain: neither token it issued refreshes any more, so the app
      // that held one of them gets 400 and shows its "session ended" notice (real-stack-journeys 7).
      for (const issued of [first.body['refresh_token'], retry.body['refresh_token']] as string[]) {
        const dead = await refresh(issued);
        expect(dead.status).toBe(400);
        expect(dead.body['error']).toBe('invalid_grant');
      }
    });
  });
});

test.describe('SESS-AUDIT-02: no offline sessions for the SPA client (real Keycloak)', () => {
  test('offline_access is refused at the authorization endpoint and at the token endpoint; the scopes the app uses still work', async ({ browser, kcAdmin, request }) => {
    // A crafted login link: Keycloak answers invalid_scope straight away, before any login page.
    const crafted = await request.get(authorizeUrl({ scope: 'openid offline_access', responseMode: 'query' }), { maxRedirects: 0 });
    expect(crafted.status()).toBe(302);
    expect(new URL(crafted.headers()['location']!).searchParams.get('error')).toBe('invalid_scope');

    await withSession(kcAdmin, browser, async ({ context, tokens }) => {
      expect(String(tokens['scope']).split(' '), 'the scopes the app really uses are granted').toEqual(expect.arrayContaining(['openid', 'profile', 'email']));
      expect(claimsOf(tokens.refresh_token)['typ'], 'a session refresh token, not an offline one').toBe('Refresh');
      // Bounded by the SSO max lifespan (10 h), not the 30 days of an offline token.
      expect(tokens['refresh_expires_in'] as number).toBeLessThanOrEqual(36_000);

      // A script that already holds a refresh token asks the token endpoint for an offline one.
      const upgrade = await context.request.post(`${OIDC}/token`, {
        form: { grant_type: 'refresh_token', client_id: CLIENT_ID, refresh_token: tokens.refresh_token, scope: 'openid offline_access' },
      });
      expect(upgrade.status()).toBe(400);
      expect(((await upgrade.json()) as { error: string }).error).toBe('invalid_scope');
    }, 'openid profile email');
  });
});

/**
 * Give the SPA client (only) a short access/ID token lifespan for the duration of `body`, then put the
 * attribute back. The realm-wide lifespan would also shorten the worker token the kcAdmin fixture uses.
 */
async function withShortTokens(request: APIRequestContext, seconds: number, body: () => Promise<void>): Promise<void> {
  const headers = { Authorization: `Bearer ${await masterToken(request)}` };
  const list = await request.get(`${KEYCLOAK_URL}/admin/realms/${REALM}/clients?clientId=${CLIENT_ID}`, { headers });
  const client = ((await list.json()) as Array<{ id: string; attributes?: Record<string, string> }>)[0]!;
  const previous = client.attributes?.['access.token.lifespan'];
  const put = async (value: string | undefined) => {
    // CLOCK-SKEW-01: leaving the key out of the PUT does not reliably remove it on the server, and the 5 s stayed on
    // the client for every later spec of the job (real-stack-sessions 12a measured a 5 s token under a 300 s realm:
    // a client attribute outranks the realm). An empty value is the admin API's way to clear an attribute.
    const attributes = { ...(client.attributes ?? {}), 'access.token.lifespan': value ?? '' };
    const res = await request.put(`${KEYCLOAK_URL}/admin/realms/${REALM}/clients/${client.id}`, { headers, data: { ...client, attributes } });
    expect(res.status(), 'client updated').toBe(204);
    const after = (await (await request.get(`${KEYCLOAK_URL}/admin/realms/${REALM}/clients/${client.id}`, { headers })).json()) as { attributes?: Record<string, string> };
    expect(after.attributes?.['access.token.lifespan'] || undefined, 'the client lifespan is what was asked for (not left behind)').toBe(value);
  };
  await put(String(seconds));
  try {
    await body();
  } finally {
    await put(previous);
  }
}

test.describe('SESS-AUDIT-08: logout with an expired id_token_hint (real Keycloak)', () => {
  // Keycloak 26.6.1 observed: the hint only identifies the session, its own exp is not enforced, so a tab
  // that was open past the ID token lifetime still signs out in one redirect, with no confirmation page.
  test('an id_token_hint past its exp still ends the session and redirects straight back; the refresh token is dead', async ({ browser, kcAdmin, request }) => {
    await withShortTokens(request, 5, async () => {
      await withSession(kcAdmin, browser, async ({ context, tokens }, username) => {
        const exp = claimsOf(tokens.id_token)['exp'] as number;
        await expect
          .poll(() => Math.floor(Date.now() / 1000), { message: 'the id_token expires', timeout: 30_000, intervals: [250] })
          .toBeGreaterThan(exp);
        expect((await kcAdmin.getUserSessions(username)).length, 'signed in before the logout').toBeGreaterThanOrEqual(1);

        const res = await context.request.get(
          logoutUrl({ id_token_hint: tokens.id_token, client_id: CLIENT_ID, post_logout_redirect_uri: LOGOUT_REDIRECT_URI, state: 'bye' }),
          { maxRedirects: 0 },
        );
        expect(res.status()).toBe(302);
        const back = new URL(res.headers()['location']!);
        expect(`${back.origin}${back.pathname}`).toBe(LOGOUT_REDIRECT_URI);
        expect(back.searchParams.get('state')).toBe('bye');

        await expect.poll(async () => (await kcAdmin.getUserSessions(username)).length, { message: 'SSO sessions left' }).toBe(0);
        const dead = await refreshRequest(context.request, tokens.refresh_token);
        expect(dead.status()).toBe(400);
        expect(((await dead.json()) as { error: string }).error).toBe('invalid_grant');
        expect((await context.cookies()).map((c) => c.name)).not.toContain('KEYCLOAK_IDENTITY');
      });
    });
  });
});
