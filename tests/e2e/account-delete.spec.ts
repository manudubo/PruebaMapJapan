import { test, expect, type Page } from '@playwright/test';
import { mockApi, type MockApiOptions } from './fixtures/mockApi';
import { completeMockLogin, mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows } from './fixtures/mockAuthFlows';

/**
 * @qa-noauth: "Delete my account" (ACC-01) against fake Keycloak / API fixtures: export first, the intro dialog,
 * the prompt=login & max_age=0 round trip, the typed confirmation, the success page and the honest errors.
 *
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npm run build
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test account-delete
 *
 * What only a real Keycloak proves (not here): that the token carries auth_time and that prompt=login with
 * max_age=0 works with the passkey-first login page. The backend side is covered by its own tests.
 */

const LOGGED_OUT = { cookies: [], origins: [] };
const EMAIL = 'test@example.com';

async function openProfile(page: Page, api: MockApiOptions = {}) {
  await mockKeycloakLoggedIn(page);
  await mockAccountCredentials(page, { passkeys: 1, passwords: 1 });
  const calls = await mockApi(page, api);
  await mockAuthFlows(page, {});
  await page.goto('profile.html');
  await expect(page.locator('#profile-email')).toHaveText(EMAIL);
  await expect(page.locator('#btn-delete-account')).toBeEnabled();
  return calls;
}

const intro = (page: Page) => page.getByRole('alertdialog', { name: 'Delete your account?' });
const confirm = (page: Page) => page.getByRole('alertdialog', { name: 'Confirm: delete your account for good' });

/** Intro -> Continue -> the mocked Keycloak "signs the person in again" -> back on the profile page. */
async function reauthenticate(page: Page, authTimeAgoS: number) {
  await page.locator('#btn-delete-account').click();
  const authorize = page.waitForRequest((r) => r.url().includes('/protocol/openid-connect/auth') && r.isNavigationRequest());
  await page.locator('#delete-account-continue').click();
  const url = new URL((await authorize).url());
  expect(url.searchParams.get('prompt')).toBe('login');
  expect(url.searchParams.get('max_age')).toBe('0');
  expect(url.searchParams.get('redirect_uri')).toMatch(/profile\.html$/);
  await completeMockLogin(page, url, { authTimeAgoS });
  await expect(page.locator('#profile-email')).toHaveText(EMAIL);
}

for (const [name, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['390px phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`@qa-noauth delete my account (${name})`, () => {
    test.use({ storageState: LOGGED_OUT, viewport });

    test('the profile offers the export and the deletion, both usable at once and without horizontal scroll', async ({ page }) => {
      await openProfile(page);
      await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
      await expect(page.locator('#btn-export')).toBeEnabled();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('the export downloads a JSON file named with the date', async ({ page }) => {
      const calls = await openProfile(page);
      const download = page.waitForEvent('download');
      await page.locator('#btn-export').click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/^travelmap-export-\d{4}-\d{2}-\d{2}\.json$/);
      await expect(page.locator('#export-status')).toContainText('downloaded');
      expect(calls.filter((c) => c.method === 'GET' && c.path === '/users/me/export')).toHaveLength(1);
    });

    test('a refused export says so, in words', async ({ page }) => {
      await openProfile(page, { account: { exportStatus: 429 } });
      await page.locator('#btn-export').click();
      const status = page.locator('#export-status');
      await expect(status).toContainText('Too many exports');
      await expect(status).toHaveAttribute('role', 'alert');
    });

    test('intro dialog: focus on Cancel, page inert, Escape closes it and focus returns to the button', async ({ page }) => {
      await openProfile(page);
      const button = page.locator('#btn-delete-account');
      await button.click();
      await expect(intro(page)).toBeVisible();
      await expect(page.locator('#delete-account-cancel')).toBeFocused();
      await expect(intro(page)).toContainText('14 days');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => !!document.activeElement?.closest('#delete-account-dialog'));
      expect(inside).toBe(true);
      await page.keyboard.press('Escape');
      await expect(intro(page)).toHaveCount(0);
      await expect(button).toBeFocused();
    });

    test('the whole flow: export, sign in again with prompt=login, type the address, delete, success page', async ({ page }) => {
      const account: NonNullable<MockApiOptions['account']> = {};
      const calls = await openProfile(page, { account });

      await page.locator('#btn-delete-account').click();
      const download = page.waitForEvent('download');
      await page.locator('#delete-account-export').click();
      await download;
      await expect(intro(page).getByRole('status')).toContainText('downloaded');
      await page.locator('#delete-account-cancel').click();

      await reauthenticate(page, 3);

      const dialog = confirm(page);
      await expect(dialog).toBeVisible();
      const field = page.getByLabel('Your e-mail address');
      await expect(field).toBeFocused();
      const submit = page.locator('#delete-account-confirm');
      await expect(submit).toBeDisabled();
      await field.fill('someone@else.org');
      await expect(submit).toBeDisabled();
      await field.fill(` ${EMAIL.toUpperCase()} `);
      await expect(submit).toBeEnabled();
      expect(calls.some((c) => c.method === 'DELETE')).toBe(false); // nothing is sent before the click

      await submit.click();
      await expect(page).toHaveURL(/account-deleted\.html$/);
      await expect(page.getByRole('heading', { name: 'Your account was deleted' })).toBeFocused();
      await expect(page.locator('#deleted-pending')).toBeHidden();
      await expect(page.getByText('up to 14 days')).toBeVisible();
      const del = calls.filter((c) => c.method === 'DELETE' && c.path === '/users/me');
      expect(del).toHaveLength(1);
      expect(del[0]!.body).toEqual({ confirm: EMAIL.toUpperCase() }); // what was typed, trimmed; the server compares ignoring case
      expect(account.deleted).toBe(true);
    });

    test('a 202 says the account is closed and the rest is pending, instead of claiming it is all done', async ({ page }) => {
      await openProfile(page, { account: { outcome: 'deleting' } });
      await reauthenticate(page, 3);
      await page.getByLabel('Your e-mail address').fill(EMAIL);
      await page.locator('#delete-account-confirm').click();
      await expect(page).toHaveURL(/account-deleted\.html\?pending=1$/);
      await expect(page.locator('#deleted-pending')).toBeVisible();
      await expect(page.locator('#deleted-done')).toBeHidden();
    });

    test('coming back from Keycloak with an old sign-in does NOT open the confirmation and says nothing was deleted', async ({ page }) => {
      const calls = await openProfile(page);
      await reauthenticate(page, 3600);
      await expect(confirm(page)).toHaveCount(0);
      const status = page.locator('#delete-status');
      await expect(status).toContainText('not deleted');
      await expect(status).toHaveAttribute('role', 'alert');
      expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    });

    test('the server refusing a stale sign-in (403 reauth_required) offers Sign in again, and nothing leaves the page', async ({ page }) => {
      await openProfile(page, { account: { fresh: false } });
      await reauthenticate(page, 3);
      await page.getByLabel('Your e-mail address').fill(EMAIL);
      await page.locator('#delete-account-confirm').click();
      const error = page.locator('#delete-account-error');
      await expect(error).toContainText('Nothing was deleted');
      await expect(error).toHaveAttribute('role', 'alert');
      await expect(page.getByRole('button', { name: 'Sign in again' })).toBeFocused();
      await expect(page).toHaveURL(/profile\.html/);
      const authorize = page.waitForRequest((r) => r.url().includes('/protocol/openid-connect/auth') && r.isNavigationRequest());
      await page.getByRole('button', { name: 'Sign in again' }).click();
      expect(new URL((await authorize).url()).searchParams.get('prompt')).toBe('login');
    });

    test('a deployment that cannot delete (503) says nothing was deleted and the form stays usable', async ({ page }) => {
      await openProfile(page, { account: { outcome: 'unavailable' } });
      await reauthenticate(page, 3);
      await page.getByLabel('Your e-mail address').fill(EMAIL);
      await page.locator('#delete-account-confirm').click();
      await expect(page.locator('#delete-account-error')).toContainText('Nothing was deleted');
      await expect(page.locator('#delete-account-confirm')).toBeEnabled();
      await expect(page).toHaveURL(/profile\.html/);
      await page.keyboard.press('Escape');
      await expect(confirm(page)).toHaveCount(0);
    });

    test('Cancel in the confirmation leaves the account alone (no DELETE)', async ({ page }) => {
      const calls = await openProfile(page);
      await reauthenticate(page, 3);
      await page.locator('#delete-account-cancel').click();
      await expect(confirm(page)).toHaveCount(0);
      expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    });
  });
}
