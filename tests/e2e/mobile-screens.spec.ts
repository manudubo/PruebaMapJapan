import { test, expect, type Page } from '@playwright/test';
import { SCREENS } from './fixtures/mobileScreens';
import { phoneViewport, LANDSCAPE, frames } from './fixtures/mobile';
import { IN_APP_USER_AGENTS } from './fixtures/compat';
import { openEditorAt, SCREENS as ALL_SCREENS } from './fixtures/mobileScreens';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';

/**
 * Screenshot generator for docs/design/mobile-screens (visual review of every journey, light and
 * dark, at 360 / 390 / 430 px and landscape). Not an assertion suite: it only runs when asked,
 *
 *   MOBILE_SCREENSHOTS=/abs/output/dir npx playwright test mobile-screens --project=mobile
 *
 * so CI does not pay for ~100 full-page PNGs.
 */

const OUT = process.env.MOBILE_SCREENSHOTS;

test.use({ storageState: { cookies: [], origins: [] }, deviceScaleFactor: 1 });

for (const scheme of ['light', 'dark'] as const) {
  for (const screen of SCREENS) {
    test(`${screen.name} ${scheme}`, async ({ page }) => {
      test.fixme(!OUT, 'set MOBILE_SCREENSHOTS=<dir> to generate the review screenshots');
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.setViewportSize(phoneViewport(390));
      await screen.open(page);
      for (const w of [360, 390, 430]) {
        await page.setViewportSize(phoneViewport(w));
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        // The bottom bar renders its buttons after layout; a tall capture must not catch it empty.
        const bar = page.locator('bottom-nav');
        if (await bar.count()) await expect(bar.locator('.item').first()).toBeVisible();
        // fullPage would make Chromium re-apply device metrics and drop `pointer: coarse`, so the
        // shot would show the desktop UI. A tall viewport keeps the real touch emulation.
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: w, height: Math.min(Math.max(height, 700), 3200) });
        await page.screenshot({ path: `${OUT}/${screen.name}-${w}-${scheme}.png` });
      }
      if (screen.area === 'editor' || screen.name.startsWith('city-') || screen.name.startsWith('trip-')) {
        await page.setViewportSize(LANDSCAPE);
        await page.screenshot({ path: `${OUT}/${screen.name}-landscape-${scheme}.png` });
      }
    });
  }
}

/**
 * Four extra shots that show the mobile modernisation (bottom bar, full-screen search sheet, native dialog, in-app
 * notice). Each one fixes its own width and scheme, so it is a single file instead of the 3-width sweep above.
 */
interface Extra {
  file: string;
  width: number;
  height: number;
  scheme: 'light' | 'dark';
  userAgent?: string;
  open(page: Page): Promise<void>;
}

const screenByName = (name: string) => ALL_SCREENS.find((s) => s.name === name)!;

const EXTRAS: Extra[] = [
  {
    file: 'city-bottom-nav-expand-390-light',
    width: 390, height: 844, scheme: 'light',
    async open(page) {
      await screenByName('city-tokyo').open(page);
      await expect(page.locator('bottom-nav')).toBeVisible();
      const button = page.locator('.map-expand-btn');
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeVisible();
      await frames(page);
    },
  },
  {
    file: 'search-sheet-390-light',
    width: 390, height: 844, scheme: 'light',
    async open(page) {
      await mockKeycloakLoggedOut(page);
      await stubMapThirdParty(page);
      await page.goto('index.html');
      await page.locator('bottom-nav .search-btn').tap(); // the field is hidden in the phone header
      await expect(page.locator('search-bar .search-container')).toHaveClass(/expanded/);
      await expect(page.locator('search-bar .search-result').first()).toBeVisible();
      await frames(page);
    },
  },
  {
    file: 'delete-trip-dialog-360-dark',
    width: 360, height: 740, scheme: 'dark',
    async open(page) {
      await openEditorAt(page, '#trip');
      await page.locator('#delete-trip-btn').scrollIntoViewIfNeeded();
      await page.locator('#delete-trip-btn').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await frames(page);
    },
  },
  {
    file: 'inapp-banner-390-light',
    width: 390, height: 844, scheme: 'light',
    userAgent: IN_APP_USER_AGENTS.instagramIos,
    async open(page) {
      await mockKeycloakLoggedOut(page);
      await stubMapThirdParty(page);
      await stubWidgetApis(page);
      await page.goto('index.html');
      await expect(page.locator('[data-testid="inapp-banner"]')).toBeVisible();
      await frames(page);
    },
  },
];

for (const extra of EXTRAS) {
  test.describe(`extra ${extra.file}`, () => {
    if (extra.userAgent) test.use({ userAgent: extra.userAgent });
    test(extra.file, async ({ page }) => {
      test.fixme(!OUT, 'set MOBILE_SCREENSHOTS=<dir> to generate the review screenshots');
      await page.emulateMedia({ colorScheme: extra.scheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: extra.width, height: extra.height });
      await extra.open(page);
      await page.setViewportSize({ width: extra.width, height: extra.height });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({ path: `${OUT}/${extra.file}.png` });
    });
  });
}
