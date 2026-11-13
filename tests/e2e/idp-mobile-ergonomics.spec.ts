import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { LOGIN_DIR, THEME_NAME } from './fixtures/idp-theme/theme-dir.cjs';

/**
 * WP-07: ergonomics of the username / password step on a phone. No Keycloak needed.
 *   - the e-mail field is not `autofocus` in the HTML: a phone must not open its keyboard on load
 *     (it covers the passkey button and competes with the passkey sheet). js/jp-login.js focuses it
 *     only for a precise pointer (mouse, trackpad);
 *   - the keyboard's action key says "go" (enterkeyhint) on the e-mail and password fields;
 *   - the recovery link sits UNDER the alternative "Sign in with a passkey" button, not between
 *     the primary button and it;
 *   - a modal passkey request drops the on-screen keyboard first; autofill (conditional) keeps focus.
 *
 *   cd tests && SKIP_REAL_AUTH=1 PW_NO_WEBSERVER=1 npx playwright test e2e/idp-mobile-ergonomics.spec.ts --project=chromium
 */
const LOGIN = LOGIN_DIR;
// New behaviour of the v2 clone; japan-trip (v1) is kept as in main (clone-and-version policy).
test.fixme(THEME_NAME !== 'japan-trip-v2', 'covers the v2 clone');
const read = (file: string) => fs.readFileSync(path.join(LOGIN, file), 'utf-8');
const tag = (src: string, id: string) => new RegExp(`<input\\b(?:(?!/>)[\\s\\S])*?\\bid="${id}"[\\s\\S]*?/>`).exec(src)![0];

test.describe('templates', () => {
  test('the e-mail field has no native autofocus and opts in to pointer-fine focus', () => {
    for (const file of ['login-username.ftl', 'login.ftl']) {
      const username = tag(read(file), 'username');
      expect(username, file).not.toMatch(/\bautofocus\b/);
      expect(username, file).toContain('data-focus-when-fine');
    }
  });

  test('enterkeyhint on the e-mail and password fields', () => {
    expect(tag(read('login-username.ftl'), 'username')).toMatch(/enterkeyhint="go"/);
    expect(tag(read('login-password.ftl'), 'password')).toMatch(/enterkeyhint="go"/);
    expect(tag(read('login.ftl'), 'password')).toMatch(/enterkeyhint="go"/);
  });

  test('the recovery link comes after the alternative passkey button', () => {
    const username = read('login-username.ftl');
    const alt = username.indexOf('<@passkeys.conditionalUIData />');
    const recovery = username.indexOf('id="account-recovery-link"');
    expect(alt).toBeGreaterThan(0);
    expect(recovery).toBeGreaterThan(alt);
    // ...and the passkey button it follows is the one in passkeys.ftl
    expect(read('passkeys.ftl')).toContain('id="jp-passkey-alt"');
  });

  test('passkey-first.js blurs a text field before a modal request, never before autofill', () => {
    const js = read('resources/js/passkey-first.js');
    expect(js).toMatch(/if \(source !== 'conditional'\) \{\s*const active = doc\.activeElement;[\s\S]*?active\.blur\(\)/);
  });
});

const PAGE = '<!doctype html><html><body><form><input id="username" type="text" data-focus-when-fine></form></body></html>';
const SCRIPT = path.join(LOGIN, 'resources/js/jp-login.js');

test.describe('precise pointer (desktop)', () => {
  test('the e-mail field is focused on load', async ({ page }) => {
    await page.setContent(PAGE);
    await page.addScriptTag({ path: SCRIPT });
    await expect(page.locator('#username')).toBeFocused();
  });
});

test.describe('touch screen (phone)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('nothing is focused on load, so no keyboard opens', async ({ page }) => {
    await page.setContent(PAGE);
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(false);
    await page.addScriptTag({ path: SCRIPT });
    await expect(page.locator('#username')).not.toBeFocused();
  });
});
