import { expect, test } from './fixtures/kc-admin';
import { probe, probeReport } from './fixtures/probe';
import { KEYCLOAK_URL, OIDC, REALM, REDIRECT_URI, REQUIRE_KC, masterToken, pkce } from './fixtures/realStack';
import crypto from 'node:crypto';

/**
 * KC-POL-01, the client policy (terraform/keycloak/client-policies.tf), against a REAL Keycloak: the CI realm is applied with
 * client_policies_enabled = true (scripts/ci/keycloak-flow.sh). The policy applies to clients that have the default scope
 * `japan-trip-frontend` and runs two executors: PKCE S256 (pkce-enforcer) and a secure session (secure-session: state and nonce).
 *
 *   - the profile and the policy exist in the realm, and the policy is enabled;
 *   - a throwaway PUBLIC client that has that scope refuses an authorization request WITHOUT PKCE, and one with PKCE but WITHOUT a nonce,
 *     and shows the sign-in page for a full request (PKCE S256, state, nonce). The scope is attached after the client is created, so the
 *     client carries no PKCE setting of its own: the refusals can only come from the policy;
 *   - a throwaway client WITHOUT the scope is not touched by the policy (the same incomplete request reaches the sign-in page): the policy
 *     keys on the scope and does not hit other clients (the built-in account-console, for one);
 *   - the normal sign-in of the SPA client keeps working with the policy on (idp-spa-token.spec.ts, contract-idp.spec.ts and the rest of
 *     the real-stack specs sign in with it).
 *
 * If a name of the executors or the condition turns out wrong on the real Keycloak, this is the spec that fails (
 * docs/SELF-HOSTING.md "Client policies" lists them as UNVERIFIED). Needs the stack of keycloak-flow.yml. Locally every test is fixme;
 * with CI_KEYCLOAK=1 a missing precondition FAILS.
 */

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  const realm = await probe(request, `${KEYCLOAK_URL}/realms/${REALM}`);
  const up = !!realm?.ok() && !!process.env.KC_MASTER_ADMIN_PASSWORD_FILE;
  test.fixme(!up && !REQUIRE_KC, 'needs Keycloak (realm japan-trip) and KC_MASTER_ADMIN_PASSWORD_FILE (keycloak-flow.yml)');
  expect(realm?.ok(), `realm ${REALM}: ${probeReport(`${KEYCLOAK_URL}/realms/${REALM}`)}`).toBe(true);
});

const ADMIN = `${KEYCLOAK_URL}/admin/realms/${REALM}`;

test('KC-POL-01: the policy profile and the policy exist and are enabled', async ({ request }) => {
  const headers = { Authorization: `Bearer ${await masterToken(request)}` };
  const profiles = (await (await request.get(`${ADMIN}/client-policies/profiles?include-global-profiles=false`, { headers })).json()) as {
    profiles?: Array<{ name: string; executors?: Array<{ executor: string }> }>;
  };
  const profile = profiles.profiles?.find((p) => p.name === 'japan-trip-frontend-hardening');
  expect(profile, 'client policy profile japan-trip-frontend-hardening').toBeTruthy();
  expect((profile!.executors ?? []).map((e) => e.executor).sort()).toEqual(['pkce-enforcer', 'secure-session']);

  const policies = (await (await request.get(`${ADMIN}/client-policies/policies`, { headers })).json()) as {
    policies?: Array<{ name: string; enabled: boolean; profiles?: string[]; conditions?: Array<{ condition: string }> }>;
  };
  const policy = policies.policies?.find((p) => p.name === 'japan-trip-frontend-policy');
  expect(policy, 'client policy japan-trip-frontend-policy').toBeTruthy();
  expect(policy!.enabled).toBe(true);
  expect(policy!.profiles).toEqual(['japan-trip-frontend-hardening']);
  expect((policy!.conditions ?? []).map((c) => c.condition)).toEqual(['client-scopes']);
});

test('KC-POL-01: a public client with the scope refuses a request without PKCE or without a nonce; one without the scope does not', async ({ request }) => {
  const headers = { Authorization: `Bearer ${await masterToken(request)}` };
  const suffix = crypto.randomBytes(4).toString('hex');
  const created: string[] = [];

  /** A public standard-flow client; `withScope` attaches the dedicated scope as a default scope AFTER creation. */
  async function probeClient(withScope: boolean): Promise<string> {
    const clientId = `kcpol-probe-${withScope ? 'scoped' : 'plain'}-${suffix}`;
    const res = await request.post(`${ADMIN}/clients`, {
      headers,
      data: { clientId, publicClient: true, standardFlowEnabled: true, directAccessGrantsEnabled: false, redirectUris: [REDIRECT_URI], webOrigins: [] },
    });
    expect(res.status(), await res.text()).toBe(201);
    const id = res.headers()['location']!.split('/').pop()!;
    created.push(id);
    if (withScope) {
      const scopes = (await (await request.get(`${ADMIN}/client-scopes`, { headers })).json()) as Array<{ id: string; name: string }>;
      const scope = scopes.find((s) => s.name === 'japan-trip-frontend');
      expect(scope, 'client scope japan-trip-frontend').toBeTruthy();
      const attach = await request.put(`${ADMIN}/clients/${id}/default-client-scopes/${scope!.id}`, { headers });
      expect(attach.status()).toBe(204);
    }
    return clientId;
  }

  /** What the authorization endpoint does with the request: `refused` (an error redirect or an error page) or `signin` (the login form). */
  async function authorize(clientId: string, params: Record<string, string>): Promise<'refused' | 'signin'> {
    const query = new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT_URI, response_type: 'code', scope: 'openid', response_mode: 'query', ...params });
    const res = await request.get(`${OIDC}/auth?${query.toString()}`, { maxRedirects: 0 });
    if (res.status() >= 300 && res.status() < 400) {
      const location = res.headers()['location'] ?? '';
      return /[?&#]error=/.test(location) ? 'refused' : 'signin';
    }
    if (res.status() >= 400) return 'refused';
    const html = await res.text();
    return /name="username"|id="kc-form-login"|name="password"/.test(html) ? 'signin' : 'refused';
  }

  try {
    const scoped = await probeClient(true);
    const plain = await probeClient(false);
    const { challenge } = pkce();
    const full = { code_challenge: challenge, code_challenge_method: 'S256', state: 'kcpol-state', nonce: 'kcpol-nonce' };

    // With the scope: a complete request is fine, an incomplete one is refused by the policy.
    expect(await authorize(scoped, full), 'a full request (PKCE S256, state, nonce)').toBe('signin');
    expect(await authorize(scoped, { state: 'kcpol-state', nonce: 'kcpol-nonce' }), 'no PKCE').toBe('refused');
    expect(await authorize(scoped, { code_challenge: challenge, code_challenge_method: 'S256', state: 'kcpol-state' }), 'PKCE but no nonce').toBe('refused');

    // Without the scope the policy does not apply: the same incomplete requests reach the sign-in page.
    expect(await authorize(plain, { state: 'kcpol-state', nonce: 'kcpol-nonce' }), 'no PKCE, client without the scope').toBe('signin');
    expect(await authorize(plain, { code_challenge: challenge, code_challenge_method: 'S256', state: 'kcpol-state' }), 'no nonce, client without the scope').toBe('signin');
  } finally {
    for (const id of created) await request.delete(`${ADMIN}/clients/${id}`, { headers }).catch(() => undefined);
  }
});
