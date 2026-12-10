import { devices, expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { contrastOf, layoutProblems, scaleText, TEXT_SELECTORS } from './fixtures/idp-theme/mobile-checks';
import { openSnapshot, SCREENS } from './fixtures/idp-theme/snapshot-server';

/**
 * Keycloak login theme on a phone, light and dark: real Keycloak 26.6.1 HTML of every screen
 * (fixtures/idp-theme/*.html, regenerated with capture.mjs from a Keycloak served under /auth like
 * production) with the theme's real resources. iPhone 13 (390px, 3x, touch), a 320px iPhone SE-class
 * width and Pixel 7. The audit (fixtures/idp-theme/mobile-checks.ts) fails on what the owner saw on
 * a real iPhone: sideways scroll, anything past the right edge, boxes inside boxes, big nested
 * indents, controls under 44px, input text under 16px, an oversized title, low contrast.
 *
 * WP-11 matrix: every screen x 320/375/430 (plus 390 and a Pixel 7) x light/dark, then at 150 % system
 * text size (320 and 430), with prefers-reduced-motion, and with a keyboard-sized viewport (320x480).
 *
 * Engine: Chromium with the device descriptors (no WebKit build is installed here; set
 * MOBILE_ENGINE=webkit on a machine that has it to run the same checks on WebKit).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test idp-theme-mobile --project=chromium
 *   QA_SCREENSHOTS_DIR=<dir> also saves a full-page PNG of every state.
 */
const SHOTS = process.env['QA_SCREENSHOTS_DIR'];
const strip = ({ defaultBrowserType: _d, ...rest }: (typeof devices)[string]) => rest;
const VIEWPORTS = {
  'iphone-390': { ...strip(devices['iPhone 13']), viewport: { width: 390, height: 844 } },
  'iphone-320': { ...strip(devices['iPhone 13']), viewport: { width: 320, height: 568 } },
  'iphone-375': { ...strip(devices['iPhone 13']), viewport: { width: 375, height: 667 } },
  'iphone-430': { ...strip(devices['iPhone 13']), viewport: { width: 430, height: 932 } },
  'pixel-7': strip(devices['Pixel 7']),
} as const;

for (const [vpName, descriptor] of Object.entries(VIEWPORTS)) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`theme on a phone: ${vpName}, ${scheme}`, () => {
      test.use({ ...descriptor, colorScheme: scheme, storageState: { cookies: [], origins: [] } });

      for (const screen of SCREENS) {
        test(`${screen}: one flat responsive card`, async ({ page }) => {
          await openSnapshot(page, screen);
          expect(await layoutProblems(page)).toEqual([]);
          for (const selector of TEXT_SELECTORS) {
            for (const { ratio } of await contrastOf(page, selector)) expect(ratio, `${selector} contrast`).toBeGreaterThanOrEqual(4.5);
          }
          if (SHOTS) {
            fs.mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({ path: path.join(SHOTS, `${screen}-${scheme}-${vpName}.png`), fullPage: true });
          }
        });
      }
    });
  }
}

/** Android "Font size" / iOS "Larger Text" at 150 %: nothing may overflow, shrink under 44px or lose contrast. */
for (const vpName of ['iphone-320', 'iphone-430'] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`system text at 150 %: ${vpName}, ${scheme}`, () => {
      test.use({ ...VIEWPORTS[vpName], colorScheme: scheme, storageState: { cookies: [], origins: [] } });

      for (const screen of SCREENS) {
        test(`${screen}: reflows without overflow`, async ({ page }) => {
          await openSnapshot(page, screen);
          await scaleText(page, 1.5);
          expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize)), 'the emulation took effect (body text >= 15 * 1.5px)').toBeGreaterThanOrEqual(22);
          expect(await layoutProblems(page, { textScale: 1.5 })).toEqual([]);
          for (const selector of TEXT_SELECTORS) {
            for (const { ratio } of await contrastOf(page, selector)) expect(ratio, `${selector} contrast`).toBeGreaterThanOrEqual(4.5);
          }
        });
      }
    });
  }
}

/** prefers-reduced-motion: the busy passkey panel pulses normally and stands still with the preference. */
test.describe('reduced motion', () => {
  test.use({ ...VIEWPORTS['iphone-390'], storageState: { cookies: [], origins: [] } });
  const pulsing = async (page: import('@playwright/test').Page) => {
    await openSnapshot(page, 'username');
    await page.evaluate(() => {
      const panel = document.getElementById('jp-passkey-first');
      panel?.removeAttribute('hidden');
      panel?.setAttribute('aria-busy', 'true');
    });
    return page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  };

  test('control: without the preference the busy hero animates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(await pulsing(page)).toBeGreaterThan(0);
  });

  test('with the preference nothing animates and buttons do not transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await pulsing(page)).toBe(0);
    expect(await page.locator('.jp-btn').first().evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s(, 0s)*$/);
  });
});

/**
 * WP-07 acceptance: with the on-screen keyboard open (a 320x480 viewport) the primary action of the
 * credential steps stays reachable: the page is not taller than a screen with the card scrolled to
 * the field, and the button can always be scrolled to inside the visible area.
 */
test.describe('keyboard-sized viewport (320x480)', () => {
  test.use({ ...strip(devices['iPhone 13']), viewport: { width: 320, height: 480 }, storageState: { cookies: [], origins: [] } });

  for (const screen of ['username', 'password', 'password-error'] as const) {
    test(`${screen}: the primary button is reachable above the keyboard`, async ({ page }) => {
      await openSnapshot(page, screen);
      const field = page.locator('main.jp-card input:not([type=hidden]):not([type=checkbox])').first();
      await field.focus();
      const button = page.locator('#kc-login');
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(box.y, 'button top inside the viewport').toBeGreaterThanOrEqual(0);
      // Half a pixel of slack: a fractional document height (the v4 error alert's line-height gives 598.1875)
      // cannot be scrolled to exactly, scrolling lands on whole pixels, so the button may end 0.19 px past 480.
      expect(box.y + box.height, 'button bottom inside the viewport').toBeLessThanOrEqual(480.5);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
});
