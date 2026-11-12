import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { flowAnswer } from './fixtures/contracts';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows, type AuthFlowMockOptions } from './fixtures/mockAuthFlows';

/**
 * @qa-noauth: signed-in password change by mailbox code (PWD-OTP-01) against fake Keycloak / API
 * fixtures: the profile "Change password" button and the password-backup card open an in-app
 * dialog instead of Keycloak's UPDATE_PASSWORD page.
 *
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npm run build
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test password-change
 */

const CODE = '123456';
const PASSWORD = 'correct horse battery staple';
const LOGGED_OUT = { cookies: [], origins: [] };

async function openProfile(page: Page, flows: AuthFlowMockOptions = {}, creds: { passkeys?: number; passwords?: number } = {}) {
  await mockKeycloakLoggedIn(page);
  await mockAccountCredentials(page, { passkeys: creds.passkeys ?? 0, passwords: creds.passwords ?? 1 });
  await mockApi(page);
  const calls = await mockAuthFlows(page, { code: CODE, ...flows });
  await page.goto('profile.html');
  await expect(page.locator('#profile-email')).toHaveText('test@example.com');
  return calls;
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Change password' });
const fields = (page: Page) => ({
  code: page.getByLabel('6-digit code'),
  password: page.getByLabel('New password', { exact: true }),
  confirm: page.getByLabel('Confirm new password'),
  submit: page.getByRole('button', { name: 'Change password' }).last(),
  resend: page.locator('#pwchange-resend'),
  error: page.locator('#password-change-dialog-error'),
});

async function fill(page: Page, code = CODE, password = PASSWORD, again = password) {
  const f = fields(page);
  await f.code.fill(code);
  await f.password.fill(password);
  await f.confirm.fill(again);
}

for (const [name, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['390px phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`@qa-noauth password change dialog (${name})`, () => {
    test.use({ storageState: LOGGED_OUT, viewport });

    test('happy path: masked address, code + password, toast, focus back on the button, secrets only in the body', async ({ page }) => {
      const calls = await openProfile(page);
      const button = page.locator('#btn-change-password');
      await button.click();

      const d = dialog(page);
      await expect(d).toBeVisible();
      await expect(d.getByText('We sent a 6-digit code to a***@example.com.')).toBeVisible();
      await expect(fields(page).code).toBeFocused();
      expect(page.url()).not.toContain('kc_action');
      expect(calls.filter((c) => c.path === '/auth/password-change/request')).toHaveLength(1);

      await fill(page, '123 456'); // grouping characters are stripped
      await expect(fields(page).code).toHaveValue('123456');
      await fields(page).submit.click();

      await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Password changed.')).toBeVisible();
      await expect(d).toHaveCount(0);
      await expect(button).toBeFocused();
      const confirm = calls.find((c) => c.path === '/auth/password-change/confirm')!;
      expect(confirm.body).toEqual({ code: CODE, new_password: PASSWORD });
      expect(page.url()).not.toContain(PASSWORD);
      expect(page.url()).not.toContain(CODE);
    });

    test('the code field carries the one-time-code attributes', async ({ page }) => {
      await openProfile(page);
      await page.locator('#btn-change-password').click();
      const code = fields(page).code;
      await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(code).toHaveAttribute('inputmode', 'numeric');
      await expect(code).toHaveAttribute('pattern', /\[0-9\]/);
      await expect(code).toHaveAttribute('enterkeyhint', /.+/);
      await expect(fields(page).password).toHaveAttribute('autocomplete', 'new-password');
    });

    test('wrong code: error, field cleared and focused, the same input can be retried', async ({ page }) => {
      const calls = await openProfile(page);
      await page.locator('#btn-change-password').click();
      await fill(page, '000000');
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText("That code isn't right. Check it and try again.");
      await expect(fields(page).code).toHaveValue('');
      await expect(fields(page).code).toBeFocused();
      await expect(fields(page).password).toHaveValue(PASSWORD);

      await fields(page).code.fill(CODE);
      await fields(page).submit.click();
      await expect(dialog(page)).toHaveCount(0);
      expect(calls.filter((c) => c.path === '/auth/password-change/confirm')).toHaveLength(2);
    });

    test('locked code: says so and "Resend code" works at once and asks the server for a new one', async ({ page }) => {
      const calls = await openProfile(page, {
        passwordChangeConfirm: (_b, n) => (n === 1 ? flowAnswer('pwchange.confirm.locked') : undefined),
      });
      await page.locator('#btn-change-password').click();
      await expect(fields(page).resend).toBeDisabled(); // cooldown after the first mail
      await fill(page, '111111');
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText('Too many attempts. Request a new code.');
      await expect(fields(page).resend).toBeEnabled();
      await fields(page).resend.click();
      await expect.poll(() => calls.filter((c) => c.path === '/auth/password-change/request').length).toBe(2);
      await fields(page).code.fill(CODE);
      await fields(page).submit.click();
      await expect(dialog(page)).toHaveCount(0);
    });

    test('expired code and server-side weak password each get their own message', async ({ page }) => {
      await openProfile(page, {
        passwordChangeConfirm: (_b, n) =>
          n === 1 ? { status: 400, body: { success: false, error: 'otp_not_found' } } : n === 2 ? flowAnswer('pwchange.confirm.weak_password') : undefined,
      });
      await page.locator('#btn-change-password').click();
      await fill(page);
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText('That code has expired. Request a new one.');
      await fields(page).code.fill(CODE);
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText("That password can't be used. Choose a different one.");
    });

    test('a pending code (reopened dialog) is reported, not re-sent as a failure', async ({ page }) => {
      await openProfile(page, {
        passwordChangeRequest: () => ({
          status: 429,
          body: { success: false, error: 'otp_pending', retryAfter: 540, sent_to: 'a***@example.com' },
        }),
      });
      await page.locator('#btn-change-password').click();
      await expect(dialog(page).getByText('A code was already sent to a***@example.com.')).toBeVisible();
      await expect(fields(page).error).toHaveText('');
      await expect(fields(page).code).toBeFocused();
    });

    test('the live checklist reflects the password and blocks an unmet one before the server', async ({ page }) => {
      const calls = await openProfile(page);
      await page.locator('#btn-change-password').click();
      await fill(page, CODE, 'short', 'short');
      await expect(page.locator('[data-rule="length"]')).toHaveAttribute('data-state', 'unmet');
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText("Your password doesn't meet the requirements yet.");
      expect(calls.filter((c) => c.path === '/auth/password-change/confirm')).toHaveLength(0);
      await fields(page).password.fill(PASSWORD);
      await fields(page).confirm.fill(PASSWORD);
      await expect(page.locator('[data-rule="length"]')).toHaveAttribute('data-state', 'met');
    });

    test('AQ-02: spaces-only and e-mail-containing passwords are not shown as acceptable (the server rejects them)', async ({ page }) => {
      const calls = await openProfile(page);
      await page.locator('#btn-change-password').click();
      await fill(page, CODE, ' '.repeat(12), ' '.repeat(12));
      await expect(page.locator('[data-rule="length"]')).toHaveAttribute('data-state', 'met');
      await expect(page.locator('[data-rule="characters"]')).toHaveAttribute('data-state', 'unmet');
      await fields(page).submit.click();
      await expect(fields(page).error).toHaveText("Your password doesn't meet the requirements yet.");
      expect(calls.filter((c) => c.path === '/auth/password-change/confirm')).toHaveLength(0);
    });

    test('Escape and Cancel close it without calling confirm; Tab stays inside; focus returns', async ({ page }) => {
      const calls = await openProfile(page);
      const button = page.locator('#btn-change-password');
      await button.click();
      await expect(dialog(page)).toBeVisible();
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement?.closest('#password-change-dialog'))).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await expect(button).toBeFocused();

      await button.click();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(calls.filter((c) => c.path === '/auth/password-change/confirm')).toHaveLength(0);
    });

    test('passkey-only account: the backup card opens the same flow as "Set a password" and disappears on success', async ({ page }) => {
      await openProfile(page, {}, { passkeys: 1, passwords: 0 });
      const card = page.locator('#password-backup');
      await expect(card).toBeVisible();
      await card.getByRole('button', { name: 'Add a password' }).click();
      const d = page.getByRole('dialog', { name: 'Set a password' });
      await expect(d).toBeVisible();
      expect(page.url()).not.toContain('kc_action');
      await fill(page);
      await d.getByRole('button', { name: 'Change password' }).click();
      await expect(d).toHaveCount(0);
      await expect(card).toHaveCount(0);
    });

    test('fits the viewport: no sideways scroll, inputs >= 16px (no iOS focus zoom), submit reachable and tappable', async ({ page }) => {
      await openProfile(page);
      await page.locator('#btn-change-password').click();
      const d = dialog(page);
      await expect(d).toBeVisible();
      const sizes = await page.evaluate(() => {
        const root = document.scrollingElement!;
        const modal = document.querySelector('#password-change-dialog .jp-sheet__panel')!.getBoundingClientRect();
        const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('#password-change-dialog input')).map((i) => parseFloat(getComputedStyle(i).fontSize));
        const buttons = Array.from(document.querySelectorAll<HTMLElement>('#password-change-dialog button')).map((b) => Math.round(b.getBoundingClientRect().height));
        return {
          hscroll: root.scrollWidth - root.clientWidth,
          left: modal.left,
          right: modal.right,
          vw: document.documentElement.clientWidth,
          inputs,
          buttons,
        };
      });
      expect(sizes.hscroll).toBeLessThanOrEqual(0);
      expect(sizes.left).toBeGreaterThanOrEqual(0);
      expect(sizes.right).toBeLessThanOrEqual(sizes.vw);
      for (const px of sizes.inputs) expect(px).toBeGreaterThanOrEqual(16);
      expect(sizes.buttons.length).toBe(5); // close, show-password toggle, resend, cancel, submit
      for (const h of sizes.buttons) expect(h, JSON.stringify(sizes.buttons)).toBeGreaterThanOrEqual(44);
      await fill(page);
      await fields(page).submit.scrollIntoViewIfNeeded();
      await expect(fields(page).submit).toBeInViewport();
      await fields(page).submit.click();
      await expect(d).toHaveCount(0);
    });
  });
}
