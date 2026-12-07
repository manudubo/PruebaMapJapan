import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { frames } from './fixtures/mobile';
import { settle } from './fixtures/layoutPages';
import { activeTrip, japanTrip, routeOwnerTrip, undatedTrip, upcomingTrip } from './fixtures/mockTripView';

/**
 * V4-02 before/after pictures at 390x844 (trip page, city view; dashboard), light and dark. Opt-in like ui-review-shots:
 * it defines no tests unless V4_SHOTS_DIR is set, so CI is unaffected.
 *
 *   cd tests && V4_SHOTS_DIR=../docs/design/ux-redesign-v4/V4-02 V4_SHOTS_TAG=after SKIP_REAL_AUTH=1 npx playwright test v4-02-shots --project=chromium
 *
 * The mocked sign-in settles after a redirect or two, so every scroll-and-shoot is retried until the page holds still.
 */
test.use({ storageState: { cookies: [], origins: [] } });
const DIR = process.env['V4_SHOTS_DIR'];
const TAG = process.env['V4_SHOTS_TAG'] ?? 'after';

async function shoot(page: Page, file: string, y = 0): Promise<void> {
  await expect(async () => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' as ScrollBehavior }), y);
    await frames(page);
    await page.screenshot({ path: file, animations: 'disabled' });
  }).toPass({ timeout: 10000 });
}

for (const theme of DIR ? (['light', 'dark'] as const) : []) {
  test(`v4-02 shots: trip page and dashboard, ${theme}`, async ({ page }) => {
    const dir = resolve(DIR as string);
    mkdirSync(dir, { recursive: true });
    const out = (name: string): string => resolve(dir, `${TAG}-${name}-390-${theme}.png`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockKeycloakLoggedIn(page);
    await stubMapThirdParty(page);
    await stubWidgetApis(page);
    await mockOpenMeteo(page);
    const trip = japanTrip();
    await mockApi(page, { trips: [activeTrip, upcomingTrip(5), undatedTrip, trip] });
    await routeOwnerTrip(page, trip);

    await page.goto('trip.html?tripId=11&destIndex=1');
    await page.locator('#view-city .legend-item').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await shoot(page, out('trip-city-top'));
    await shoot(page, out('trip-city-scrolled'), 700);
    // After the change: the sheet behind "More".
    const more = page.locator('#trip-more-btn');
    if (await more.isVisible()) {
      await shoot(page, out('trip-city-top-again'));
      await more.click();
      await page.locator('.trip-more-sheet').waitFor();
      await shoot(page, out('trip-more-sheet'));
    }

    await page.goto('dashboard.html');
    await settle(page, true);
    await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    await shoot(page, out('dashboard-top'));
    await shoot(page, out('dashboard-scrolled'), 480);
  });
}
