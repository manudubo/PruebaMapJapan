import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows, WEBAUTHN_UNSUPPORTED } from './fixtures/mockAuthFlows';

/**
 * @qa-noauth OTP-UX-01: the code fields carry the autofill/keyboard attributes, accept pasted
 * "123 456" / "123-456" (also with NBSP), submit once when 6 digits are present and stay usable
 * after a wrong code. All against fakes (mocked Keycloak + API); needs the CI-env build:
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npm run build
 */

const CODE = '123456';
const LOGGED_OUT = { cookies: [], origins: [] };
const WIDTHS = [375, 390] as const;

async function pasteInto(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).first().evaluate((el, value) => {
    const dt = new DataTransfer();
    dt.setData('text', value);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const width of WIDTHS) {
  test.describe(`@qa-noauth OTP inputs at ${width}px`, () => {
    test.use({ storageState: LOGGED_OUT, viewport: { width, height: Math.round(width * 2.05) } });

    test('dashboard OTP modal: attributes, paste with NBSP auto-submits once, wrong code can be retried', async ({ page }) => {
      const verification = { verified: true };
      await page.addInitScript(WEBAUTHN_UNSUPPORTED);
      await mockKeycloakLoggedIn(page);
      await mockAccountCredentials(page, { passkeys: 0, passwords: 1 });
      await mockApi(page, { trips: [], verification, me: { onboarding: { is_new: false } } });
      await mockAuthFlows(page, { code: CODE, verification });
      const verifies: string[] = [];
      await page.route('**/api/auth/otp-request', (route) =>
        route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true }) }));
      await page.route('**/api/auth/otp-verify', (route) => {
        const { code } = JSON.parse(route.request().postData() ?? '{}') as { code: string };
        verifies.push(code);
        if (code === CODE) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
        }
        return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'invalid_code' }) });
      });

      await page.goto('dashboard.html');
      await page.locator('#otp-send-btn').click();
      const input = page.locator('#otp-code-input');
      await expect(input).toBeVisible();
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(input).toHaveAttribute('inputmode', 'numeric');
      await expect(input).toHaveAttribute('pattern', '[0-9]{6}');
      await expect(input).toHaveAttribute('enterkeyhint', 'go');
      await expect(input).toHaveAttribute('autocapitalize', 'off');
      await expect(input).toHaveAttribute('spellcheck', 'false');
      await expect(input).toHaveAttribute('aria-describedby', 'otp-error');
      await expect(page.getByLabel('6-digit code')).toHaveCount(1);
      expect(await noHorizontalScroll(page)).toBe(true);

      // Fewer than 6 digits: nothing is sent.
      await input.fill('12345');
      await expect(page.locator('#otp-modal-overlay [role="status"]')).toHaveText('');
      expect(verifies).toEqual([]);

      // Wrong code, pasted with NBSP: sanitised, sent exactly once, error shown and linked.
      await pasteInto(page, '#otp-code-input', '000 000');
      await expect(input).toHaveValue('000000');
      await expect(page.locator('#otp-error')).toHaveText('Incorrect code. Try again.');
      expect(verifies).toEqual(['000000']);

      // The Verify button still works after the failure (it used to be bound once and die).
      await input.fill(CODE);
      await expect(page.locator('#otp-modal-overlay [role="status"]')).toHaveText('Code complete');
      await expect.poll(() => verifies.length).toBeGreaterThanOrEqual(2);
      expect(verifies.filter((c) => c === CODE)).toHaveLength(1);
    });

    test('verify-email screen: first box has the attributes; "123 - 456" completes once', async ({ page }) => {
      const verification = { verified: false };
      await page.addInitScript(WEBAUTHN_UNSUPPORTED);
      await mockKeycloakLoggedIn(page);
      await mockAccountCredentials(page, { passkeys: 0, passwords: 1 });
      await mockApi(page, { trips: [], verification, me: { onboarding: { is_new: false } } });
      const flows = await mockAuthFlows(page, { code: CODE, verification });
      await page.goto('dashboard.html');
      const digits = page.locator('.code-input-digit');
      await expect(digits).toHaveCount(6);
      await expect(digits.first()).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(digits.first()).toHaveAttribute('inputmode', 'numeric');
      await expect(digits.first()).toHaveAttribute('autocapitalize', 'off');
      await expect(digits.first()).toHaveAttribute('spellcheck', 'false');
      await expect(digits.nth(5)).toHaveAttribute('enterkeyhint', 'go');
      // Whole-code autofill into box 1 must not be truncated by a maxlength.
      await expect(digits.first()).not.toHaveAttribute('maxlength', /.*/);
      expect(await noHorizontalScroll(page)).toBe(true);

      await pasteInto(page, '.code-input-digit', '123 - 456');
      await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeHidden();
      expect(flows.filter((c) => c.path === '/auth/email-verify/confirm')).toHaveLength(1);
    });

    test('recover.html: code boxes carry the attributes and take a pasted code with NBSP', async ({ page }) => {
      await mockKeycloakLoggedOut(page);
      await mockAuthFlows(page, { code: CODE });
      await page.goto('recover.html');
      await page.getByLabel('Email address').fill('ana@example.com');
      await page.getByRole('button', { name: 'Send code' }).click();
      const digits = page.locator('.code-input-digit');
      await expect(digits).toHaveCount(6);
      await expect(digits.first()).toBeFocused();
      await expect(digits.first()).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(digits.first()).toHaveAttribute('inputmode', 'numeric');
      await pasteInto(page, '.code-input-digit', '123 456');
      await expect(digits.nth(0)).toHaveValue('1');
      await expect(digits.nth(5)).toHaveValue('6');
      expect(await noHorizontalScroll(page)).toBe(true);
    });
  });
}
