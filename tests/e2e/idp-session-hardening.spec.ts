import { expect, test } from './fixtures/kc-admin';
import {
  KEYCLOAK_URL, MASTER_PW_FILE, REALM, REQUIRE_KC, THROWAWAY_PASSWORD,
  readRealm, refreshRequest, signIn, uniqueUser,
} from './fixtures/realStack';
import type { RealSession } from './fixtures/realStack';

/**
 * Session hardening of the audit (docs/design/SESSION-AUDIT.md), against the REAL Keycloak 26.6.1
 * with the realm applied from terraform/keycloak (no app, no backend):
 *   SESS-AUDIT-01  refresh-token rotation is on in the realm Terraform creates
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
