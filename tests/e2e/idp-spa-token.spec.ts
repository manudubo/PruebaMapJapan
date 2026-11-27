import { expect, test } from './fixtures/kc-admin';
import { probe, probeReport } from './fixtures/probe';
import {
  API_URL, CLIENT_ID, KEYCLOAK_URL, REALM, REQUIRE_BACKEND, REQUIRE_KC, THROWAWAY_PASSWORD,
  claimsOf, masterToken, refreshRequest, signIn, uniqueUser,
} from './fixtures/realStack';

/**
 * KC-POL-01 against a REAL Keycloak + the real backend: the realm of CI is applied by scripts/ci/keycloak-flow.sh with the SPA client's
 * dedicated scope on and full scope off (frontend_dedicated_scope = true, frontend_full_scope_allowed = false, after a first apply of the
 * defaults, so the plan of the owner's transition is checked too). This spec proves that the sign-in still produces what the app needs
 * and nothing it does not:
 *
 *   - the access token of a real user (PKCE code flow, the client japan-trip-frontend) has aud (contains japan-trip-frontend), azp,
 *     sub, email, email_verified, name, preferred_username, auth_time and locale; has NO realm_access; and its resource_access has ONLY the
 *     `account` client, with exactly manage-account, manage-account-links (a child of the manage-account composite) and view-profile. Those are
 *     the roles Keycloak's Account REST API needs (GET /realms/japan-trip/account/credentials, used by the profile page and the passkey
 *     campaign); with full scope off they are mapped to the client in client-policies.tf. With that token the Account API answers 200;
 *   - the same token (and the one a refresh gives) is accepted by the real backend: GET /api/users/me and GET /api/trips answer 200;
 *   - the default client scopes of the SPA client are exactly acr, basic, email, japan-trip-frontend, profile, roles, web-origins, and
 *     offline_access is neither a default nor an optional scope (the SPA asks for openid profile email only);
 *   - the client has fullScopeAllowed = false.
 *
 * Needs the stack of keycloak-flow.yml (Keycloak with KC_ADMIN_CLIENT_ID/SECRET) and the backend of registration-stack.sh (E2E_API_URL).
 * Locally without them every test is fixme; with CI_KEYCLOAK=1 and CI_BACKEND=1 a missing precondition FAILS.
 */

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  const realm = await probe(request, `${KEYCLOAK_URL}/realms/${REALM}`);
  const health = API_URL ? await probe(request, `${API_URL}/api/health`) : null;
  const up = !!realm?.ok() && !!health?.ok() && !!process.env.KC_ADMIN_CLIENT_ID;
  test.fixme(!up && !(REQUIRE_KC && REQUIRE_BACKEND), 'needs Keycloak (realm japan-trip), KC_ADMIN_CLIENT_ID/SECRET and the backend at E2E_API_URL (keycloak-flow.yml + registration-stack.sh)');
  expect(realm?.ok(), `realm ${REALM}: ${probeReport(`${KEYCLOAK_URL}/realms/${REALM}`)}`).toBe(true);
  expect(health?.ok(), `backend: ${API_URL ? probeReport(`${API_URL}/api/health`) : '(E2E_API_URL unset)'}`).toBe(true);
});

const EXPECTED_DEFAULT_SCOPES = ['acr', 'basic', 'email', 'japan-trip-frontend', 'profile', 'roles', 'web-origins'];

const audiences = (claims: Record<string, unknown>): string[] => {
  const aud = claims['aud'];
  return Array.isArray(aud) ? (aud as string[]) : typeof aud === 'string' ? [aud] : [];
};

function expectSpaClaims(access: Record<string, unknown>, username: string): void {
  expect(audiences(access), 'aud contains the SPA client (the API checks it)').toContain(CLIENT_ID);
  expect(access['azp']).toBe(CLIENT_ID);
  for (const claim of ['sub', 'email', 'name', 'preferred_username', 'auth_time', 'sid', 'iat', 'exp']) {
    expect(access, `access token claim ${claim}`).toHaveProperty(claim);
  }
  expect(access['email_verified']).toBe(true);
  expect(access['preferred_username']).toBe(username);
  expect(typeof access['auth_time']).toBe('number');
  expect(access['locale'], 'the locale attribute of the user').toBe('es');
  // Full scope is off: no realm roles and no client roles in the token (the backend reads none).
  expect(access, 'no realm_access').not.toHaveProperty('realm_access');
  // Only the roles of the `account` client that the Account REST API needs (client-policies.tf): nothing of realm-management or others.
  const resource = (access['resource_access'] ?? {}) as Record<string, { roles?: string[] }>;
  expect(Object.keys(resource), 'resource_access has only the account client').toEqual(['account']);
  expect([...(resource['account']?.roles ?? [])].sort(), 'roles of the account client').toEqual(['manage-account', 'manage-account-links', 'view-profile']);
}

test('KC-POL-01: the SPA access token carries what the app reads and no roles, and the real backend accepts it (also after a refresh)', async ({ browser, kcAdmin }) => {
  const username = uniqueUser('spa-token');
  await kcAdmin.createUser(username, THROWAWAY_PASSWORD);
  await kcAdmin.clearRequiredActions(username);
  await kcAdmin.setUserLocale(username, 'es');
  try {
    const { context, tokens } = await signIn(browser, username, THROWAWAY_PASSWORD);
    try {
      const access = claimsOf(tokens.access_token);
      expectSpaClaims(access, username);
      expect(String(access['scope']).split(' ').sort(), 'the scope claim is still openid, email, profile').toEqual(['email', 'openid', 'profile']);

      // The profile page lists the passkeys with the Account REST API and this token (it was a 403 "Could not load passkey list" when
      // full scope was off and no account role was mapped): 200 and the credential metadata, no sensitive data.
      const credentials = await context.request.get(`${KEYCLOAK_URL}/realms/${REALM}/account/credentials?type=webauthn-passwordless`, {
        headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' },
      });
      expect(credentials.status(), await credentials.text()).toBe(200);
      const types = (await credentials.json()) as Array<{ type: string; userCredentialMetadatas: unknown[] }>;
      expect(types.find((t) => t.type === 'webauthn-passwordless')?.userCredentialMetadatas ?? [], 'a user with no passkey has an empty list').toEqual([]);

      // The ID token still has the profile claims keycloak-js reads .
      const id = claimsOf(tokens.id_token);
      for (const claim of ['sub', 'email', 'name', 'preferred_username']) expect(id, `ID token claim ${claim}`).toHaveProperty(claim);

      const api = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
      // The first call of an account provisions its row (201); the next ones are plain reads.
      const first = await context.request.get(`${API_URL}/api/users/me`, api(tokens.access_token));
      expect([200, 201], await first.text()).toContain(first.status());
      const me = await context.request.get(`${API_URL}/api/users/me`, api(tokens.access_token));
      expect(me.status(), await me.text()).toBe(200);
      const body = (await me.json()) as { success: boolean; data: { email: string; email_verified: boolean } };
      expect(body.success).toBe(true);
      expect(body.data.email_verified).toBe(true);
      const trips = await context.request.get(`${API_URL}/api/trips`, api(tokens.access_token));
      expect(trips.status(), await trips.text()).toBe(200);

      // preferences / avatar_url are mapped (mappers.tf) into the ID token and userinfo, not necessarily the access token. Whether
      // they are there or not, the API must not care: recorded, not asserted.
      test.info().annotations.push({
        type: 'observed',
        description: `access token has preferences: ${'preferences' in access}, avatar_url: ${'avatar_url' in access}; ID token has preferences: ${'preferences' in id}, avatar_url: ${'avatar_url' in id}`,
      });

      // A refresh (what keycloak-js does every few minutes) gives a token with the same shape, and the API takes it too.
      const refreshed = await refreshRequest(context.request, tokens.refresh_token);
      expect(refreshed.status(), await refreshed.text()).toBe(200);
      const next = (await refreshed.json()) as { access_token: string };
      expectSpaClaims(claimsOf(next.access_token), username);
      expect((await context.request.get(`${API_URL}/api/users/me`, api(next.access_token))).status()).toBe(200);
    } finally {
      await context.close();
    }
  } finally {
    await kcAdmin.deleteUser(username);
  }
});

test('KC-POL-01: the SPA client has exactly the expected default scopes, offline_access is not one of them, and full scope is off', async ({ request }) => {
  const headers = { Authorization: `Bearer ${await masterToken(request)}` };
  const admin = `${KEYCLOAK_URL}/admin/realms/${REALM}`;
  const found = (await (await request.get(`${admin}/clients?clientId=${CLIENT_ID}`, { headers })).json()) as Array<{ id: string; fullScopeAllowed: boolean; publicClient: boolean }>;
  expect(found, `client ${CLIENT_ID}`).toHaveLength(1);
  const client = found[0]!;
  expect(client.fullScopeAllowed, 'full_scope_allowed is false').toBe(false);
  expect(client.publicClient).toBe(true);

  const names = async (kind: 'default' | 'optional') =>
    ((await (await request.get(`${admin}/clients/${client.id}/${kind}-client-scopes`, { headers })).json()) as Array<{ name: string }>).map((s) => s.name).sort();
  expect(await names('default'), 'default client scopes').toEqual(EXPECTED_DEFAULT_SCOPES);
  const optional = await names('optional');
  expect(optional, 'offline_access is not optional either (the SPA asks for openid profile email only)').not.toContain('offline_access');
  expect(optional, 'optional client scopes (main.tf sets none)').toEqual([]);

  // The dedicated scope carries the audience mapper the API checks.
  const scopes = (await (await request.get(`${admin}/client-scopes`, { headers })).json()) as Array<{ id: string; name: string }>;
  const dedicated = scopes.find((s) => s.name === 'japan-trip-frontend');
  expect(dedicated, 'client scope japan-trip-frontend').toBeTruthy();
  const mappers = (await (await request.get(`${admin}/client-scopes/${dedicated!.id}/protocol-mappers/models`, { headers })).json()) as Array<{ name: string; protocolMapper: string; config: Record<string, string> }>;
  const audience = mappers.find((m) => m.protocolMapper === 'oidc-audience-mapper');
  expect(audience?.config?.['included.client.audience']).toBe(CLIENT_ID);
  expect(audience?.config?.['access.token.claim']).toBe('true');
});
