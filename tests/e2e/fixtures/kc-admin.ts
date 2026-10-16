import KcAdminClient from '@keycloak/keycloak-admin-client';
import { test as base, expect } from '@playwright/test';
import postgres from 'postgres';

async function buildAdminClient(): Promise<KcAdminClient> {
  const client = new KcAdminClient({
    baseUrl: process.env.KEYCLOAK_URL ?? 'http://localhost:8080',
    realmName: process.env.KEYCLOAK_REALM ?? 'japan-trip',
  });
  await client.auth({
    grantType: 'client_credentials',
    clientId: process.env.KC_ADMIN_CLIENT_ID!,
    clientSecret: process.env.KC_ADMIN_CLIENT_SECRET!,
  });
  return client;
}

/** Pass `password: null` to create a user with no credentials at all (IdP negative tests). */
export async function createUser(
  username: string,
  password: string | null,
  email?: string,
  emailVerified = true,
): Promise<void> {
  const client = await buildAdminClient();
  await client.users.create({
    username,
    email: email ?? username,
    emailVerified,
    enabled: true,
    // KC 26 user profile requires first/last name; without them login stops at VERIFY_PROFILE.
    firstName: 'E2E',
    lastName: 'Throwaway',
    credentials: password === null ? [] : [{ type: 'password', value: password, temporary: false }],
  });
}

export async function deleteUser(username: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) return; // idempotent — no-op if user doesn't exist
  await client.users.del({ id: user.id });
}

export async function resetCredentials(username: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  const credentials = await client.users.getCredentials({ id: user.id });
  for (const cred of credentials) {
    // Remove WebAuthn credentials; leave password credential intact
    if (cred.type === 'webauthn-passwordless' || cred.type === 'webauthn') {
      await client.users.deleteCredential({ id: user.id, credentialId: cred.id! });
    }
  }
  // Clear webauthn-register-passwordless required action so the passkey campaign flow
  // cannot hijack the next test after a credential reset (PASS-02)
  const fresh = await client.users.findOne({ id: user.id });
  const filteredActions = (fresh?.requiredActions ?? []).filter(
    (a) => a !== 'webauthn-register-passwordless'
  );
  await client.users.update({ id: user.id }, { requiredActions: filteredActions });
}

/** Delete every credential of the given types (e.g. ['password']) — IdP negative tests. */
export async function removeCredentials(username: string, types: string[]): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  for (const cred of await client.users.getCredentials({ id: user.id })) {
    if (cred.type && types.includes(cred.type)) {
      await client.users.deleteCredential({ id: user.id, credentialId: cred.id! });
    }
  }
}

/**
 * Make the user's first credential of `type` the preferred one (Keycloak's credential
 * priority decides which alternative the browser flow offers first). Accounts created by
 * the registration flow get their passkey first; this reproduces that order for users
 * the tests create with a password.
 */
export async function moveCredentialFirst(username: string, type: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  const cred = (await client.users.getCredentials({ id: user.id })).find((c) => c.type === type);
  if (!cred?.id) throw new Error(`${username} has no ${type} credential`);
  const res = await fetch(
    `${client.baseUrl}/admin/realms/${client.realmName}/users/${user.id}/credentials/${cred.id}/moveToFirst`,
    { method: 'POST', headers: { Authorization: `Bearer ${await client.getAccessToken()}` } },
  );
  if (!res.ok) throw new Error(`moveToFirst failed: ${res.status}`);
}

/** Credential types the user has, in priority order. */
export async function credentialTypes(username: string): Promise<string[]> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  return (await client.users.getCredentials({ id: user.id })).map((c) => c.type ?? '');
}

/** User labels of the user's credentials of one type (e.g. the passkey names shown in the account). */
export async function getUserCredentialLabels(username: string, type: string): Promise<string[]> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  return (await client.users.getCredentials({ id: user.id }))
    .filter((c) => c.type === type)
    .map((c) => c.userLabel ?? '');
}

export async function setUserEnabled(username: string, enabled: boolean): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  await client.users.update({ id: user.id }, { enabled });
}

/** Mark the address verified (or not) in Keycloak: the next token carries the matching email_verified claim. */
export async function setEmailVerified(username: string, emailVerified: boolean): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  await client.users.update({ id: user.id }, { emailVerified });
}

export async function clearRequiredActions(username: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) return;
  await client.users.update({ id: user.id }, { requiredActions: [] });
}

/** The user's preferred language (the `locale` attribute Keycloak picks e-mail and page language from). */
export async function setUserLocale(username: string, locale: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  await client.users.update({ id: user.id }, { ...user, attributes: { ...user.attributes, locale: [locale] } });
}

export async function getUserId(username: string): Promise<string> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) throw new Error(`User not found: ${username}`);
  return user.id;
}

export async function clearOtpCodes(username: string): Promise<void> {
  // email_otp_codes lives in Postgres (BACK-03); KC Admin has no such endpoint
  const sql = postgres(process.env.POSTGRES_URL!);
  try {
    await sql`
      DELETE FROM email_otp_codes
      WHERE user_id = (SELECT id FROM users WHERE email = ${username})
    `;
  } finally {
    await sql.end();
  }
}

export async function getUserSessions(username: string) {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) return [];
  return client.users.listSessions({ id: user.id });
}

export async function logoutUser(username: string): Promise<void> {
  const client = await buildAdminClient();
  const [user] = await client.users.find({ username, exact: true });
  if (!user?.id) return;
  await client.users.logout({ id: user.id });
}

export async function expireOtpCodes(username: string): Promise<void> {
  // Back-dates expires_at to one minute ago for all unused codes belonging to username.
  // Enables the expired-OTP test without requiring real time to pass or a test-only API.
  const sql = postgres(process.env.POSTGRES_URL!);
  try {
    await sql`
      UPDATE email_otp_codes
      SET expires_at = NOW() - INTERVAL '1 minute'
      WHERE user_id = (SELECT id FROM users WHERE email = ${username})
        AND used_at IS NULL
    `;
  } finally {
    await sql.end();
  }
}

// Playwright fixture — extend base test with kcAdmin object
export const test = base.extend<{
  kcAdmin: {
    resetCredentials: typeof resetCredentials;
    clearOtpCodes: typeof clearOtpCodes;
    expireOtpCodes: typeof expireOtpCodes;
    clearRequiredActions: typeof clearRequiredActions;
    setUserLocale: typeof setUserLocale;
    createUser: typeof createUser;
    deleteUser: typeof deleteUser;
    getUserSessions: typeof getUserSessions;
    logoutUser: typeof logoutUser;
    removeCredentials: typeof removeCredentials;
    setUserEnabled: typeof setUserEnabled;
    setEmailVerified: typeof setEmailVerified;
    moveCredentialFirst: typeof moveCredentialFirst;
    credentialTypes: typeof credentialTypes;
  };
}>({
  kcAdmin: async ({}, use) => {
    await use({ resetCredentials, clearOtpCodes, expireOtpCodes, clearRequiredActions, setUserLocale, createUser, deleteUser, getUserSessions, logoutUser, removeCredentials, setUserEnabled, setEmailVerified, moveCredentialFirst, credentialTypes });
  },
});

export { expect } from '@playwright/test';
