import { test, expect, type Page } from '@playwright/test';
import { mockApi, type MockApiOptions } from './fixtures/mockApi';
import { completeMockLogin, mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows } from './fixtures/mockAuthFlows';

/**
 * @qa-noauth: deleting a passkey from the profile page (ID-D05). The page no longer sends the person to Keycloak's
 * `delete_credential` action: it calls DELETE /api/users/me/passkeys/:id, which needs a sign-in no older than 5
 * minutes (403 reauth_required -> prompt=login & max_age=0 -> the page finishes the delete when it comes back) and
 * refuses the last passkey of an account without a password (409 last_passkey). Hermetic: fake Keycloak and a strict
 * fake API (fixtures/mockApi.ts, answers from contracts/api-fidelity.json).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test profile-passkey-delete
 *
 * What only a real Keycloak proves (not here): that the admin API lists and deletes the credential and that the
 * token carries auth_time. See real-stack-account.spec.ts.
 */

test.use({ storageState: { cookies: [], origins: [] } });

/** Re-installs the credentials list after the Keycloak mock was replaced (a route registered later wins). */
let again: (page: Page) => Promise<void> = async () => {};

async function openProfile(page: Page, ids: string[], api: MockApiOptions = {}) {
  const passkeys = { ids, ...(api.passkeys ?? {}) };
  await mockKeycloakLoggedIn(page);
  await mockAccountCredentials(page, { passkeyIds: passkeys.ids, passwords: passkeys.hasPassword ? 1 : 0 });
  const calls = await mockApi(page, { ...api, passkeys });
  again = (p) => mockAccountCredentials(p, { passkeyIds: passkeys.ids, passwords: passkeys.hasPassword ? 1 : 0 });
  await mockAuthFlows(page, {});
  await page.goto('profile.html');
  await expect(page.locator('#profile-email')).toHaveText('test@example.com');
  await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(ids.length);
  return { calls, passkeys };
}

const deleteCalls = (calls: Array<{ method: string; path: string }>) => calls.filter((c) => c.method === 'DELETE' && c.path.startsWith('/users/me/passkeys/'));
const open = async (page: Page, index = 0) => {
  await page.locator('#passkey-list [data-passkey-delete]').nth(index).click();
  await expect(page.locator('#passkey-delete-overlay')).toBeVisible();
};

test.describe('@qa-noauth delete a passkey through the backend', () => {
  test('with another passkey left: one DELETE, the list refreshes, a success message', async ({ page }) => {
    const { calls } = await openProfile(page, ['pk-a', 'pk-b']);
    await open(page, 0);
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-status')).toHaveText('Passkey deleted.');
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(1);
    await expect(page.locator('#passkey-delete-overlay')).toBeHidden();
    expect(deleteCalls(calls).map((c) => c.path)).toEqual(['/users/me/passkeys/pk-a']);
  });

  test('a second delete in the same page load starts with a clean button (not "Deleting…")', async ({ page }) => {
    const { calls } = await openProfile(page, ['pk-a', 'pk-b', 'pk-c']);
    await open(page, 0);
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-status')).toHaveText('Passkey deleted.');
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(2);

    await open(page, 0);
    await expect(page.locator('#passkey-delete-confirm')).toBeEnabled();
    await expect(page.locator('#passkey-delete-confirm')).toHaveText('Delete');
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(1);
    expect(deleteCalls(calls)).toHaveLength(2);
  });

  test('the last passkey of an account without a password: the server refuses and the page offers to register another', async ({ page }) => {
    const { calls, passkeys } = await openProfile(page, ['pk-a']);
    await open(page);
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-delete-overlay')).toContainText('You must register another passkey');
    await expect(page.locator('#passkey-delete-confirm')).toBeHidden();
    await expect(page.locator('[data-passkey-guard]')).toBeVisible();
    expect(deleteCalls(calls)).toHaveLength(1);
    expect(passkeys.ids).toEqual(['pk-a']);
    await page.locator('#passkey-delete-cancel').click();
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(1);
  });

  test('an account that also has a password may delete its last passkey', async ({ page }) => {
    const { passkeys } = await openProfile(page, ['pk-a'], { passkeys: { ids: ['pk-a'], hasPassword: true } });
    await open(page);
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-status')).toHaveText('Passkey deleted.');
    expect(passkeys.ids).toEqual([]);
  });

  test('a sign-in older than 5 minutes: sign in again with prompt=login, then the same passkey is deleted', async ({ page }) => {
    const { calls, passkeys } = await openProfile(page, ['pk-a', 'pk-b'], { passkeys: { ids: ['pk-a', 'pk-b'], reauthFirst: 1 } });
    await open(page, 1);
    const authorize = page.waitForRequest((r) => r.url().includes('/protocol/openid-connect/auth') && r.isNavigationRequest());
    await page.locator('#passkey-delete-confirm').click();
    const url = new URL((await authorize).url());
    await expect(page.locator('#mock-kc')).toBeVisible(); // the browser has left for the (mocked) sign-in page
    expect(url.searchParams.get('prompt')).toBe('login');
    expect(url.searchParams.get('max_age')).toBe('0');
    expect(url.searchParams.get('redirect_uri')).toMatch(/profile\.html$/);
    expect(passkeys.ids).toEqual(['pk-a', 'pk-b']); // nothing deleted yet
    await completeMockLogin(page, url, { authTimeAgoS: 3, afterMock: again });
    await expect(page.locator('#passkey-status')).toHaveText('Passkey deleted.');
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(1);
    expect(passkeys.ids).toEqual(['pk-a']);
    // The first try was refused, the second (after the fresh sign-in) deleted the same credential.
    expect(deleteCalls(calls).map((c) => c.path)).toEqual(['/users/me/passkeys/pk-b', '/users/me/passkeys/pk-b']);
  });

  test('the server still asks for a newer sign-in after coming back: a message, no second redirect', async ({ page }) => {
    const { passkeys, calls } = await openProfile(page, ['pk-a', 'pk-b'], { passkeys: { ids: ['pk-a', 'pk-b'], reauthFirst: 2 } });
    await open(page);
    const authorize = page.waitForRequest((r) => r.url().includes('/protocol/openid-connect/auth') && r.isNavigationRequest());
    await page.locator('#passkey-delete-confirm').click();
    const url = new URL((await authorize).url());
    await expect(page.locator('#mock-kc')).toBeVisible(); // the browser has left for the (mocked) sign-in page
    // The fake API refuses the second try as well: the page must not send the person round again.
    await completeMockLogin(page, url, { authTimeAgoS: 3, afterMock: again });
    await expect(page.locator('#passkey-status')).toContainText('The sign-in was not completed');
    await expect(page.locator('#passkey-status')).toHaveAttribute('role', 'alert');
    expect(passkeys.ids).toEqual(['pk-a', 'pk-b']);
    expect(deleteCalls(calls)).toHaveLength(2);
  });

  test('a passkey removed elsewhere in the meantime: it says so and refreshes the list', async ({ page }) => {
    const { passkeys } = await openProfile(page, ['pk-a', 'pk-b']);
    await open(page, 0);
    passkeys.ids.splice(passkeys.ids.indexOf('pk-a'), 1); // another tab or device removed it
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-status')).toContainText('already removed');
    await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(1);
  });

  for (const [outcome, text] of [
    ['busy', 'Another change to your passkeys is in progress'],
    ['unavailable', 'nothing was changed'],
    ['rate', 'nothing was changed'],
  ] as const) {
    test(`the server answers "${outcome}": a lasting message, the list is untouched`, async ({ page }) => {
      const { passkeys } = await openProfile(page, ['pk-a', 'pk-b'], { passkeys: { ids: ['pk-a', 'pk-b'], outcome } });
      await open(page);
      await page.locator('#passkey-delete-confirm').click();
      await expect(page.locator('#passkey-status')).toContainText(text);
      await expect(page.locator('#passkey-status')).toHaveAttribute('role', 'alert');
      expect(passkeys.ids).toEqual(['pk-a', 'pk-b']);
      await expect(page.locator('#passkey-list .passkey-item')).toHaveCount(2);
    });
  }

  test('no request goes to Keycloak\'s delete_credential action any more', async ({ page }) => {
    await openProfile(page, ['pk-a', 'pk-b']);
    const seen: string[] = [];
    page.on('request', (r) => { if (r.url().includes('delete_credential')) seen.push(r.url()); });
    await open(page);
    await page.locator('#passkey-delete-confirm').click();
    await expect(page.locator('#passkey-status')).toHaveText('Passkey deleted.');
    expect(seen).toEqual([]);
  });
});
