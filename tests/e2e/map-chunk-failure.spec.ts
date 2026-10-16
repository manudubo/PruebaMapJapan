import { test, expect } from '@playwright/test';
import { stubMapThirdParty } from './fixtures/mockThirdParty';

/**
 * UX-02 (docs/audits/2026-10-15-ux-performance.md): when the lazy map chunk cannot be fetched (stale tab
 * after a deploy, flaky network) `#map` stayed an empty box. It now shows a message and a retry,
 * distinct from the "map imagery could not load" notice for tile failures. Service workers are blocked
 * so the route applies to the chunk (otherwise it comes from the SW precache).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test map-chunk-failure --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

for (const [path, chunk, label] of [
  ['kyoto.html', 'map', 'city map'],
  ['index.html', 'overviewMap', 'landing overview map'],
] as const) {
  test.describe(label, () => {
    test('a failed chunk import shows a message and Reload, not an empty box', async ({ page }) => {
      await stubMapThirdParty(page);
      await page.route(new RegExp(`/assets/${chunk}-[\\w-]+\\.js$`), (route) => {
        return route.abort();
      });
      await page.goto(path);
      if (chunk === 'overviewMap') await page.locator('#map').scrollIntoViewIfNeeded();

      const alert = page.locator('#map .map-load-error');
      await expect(alert).toBeVisible();
      await expect(alert).toContainText('map could not be loaded');
      await expect(alert.getByRole('button', { name: 'Try again' })).toBeFocused();
      // Not the tile notice: there is no map yet.
      await expect(page.locator('.map-tile-notice')).toHaveCount(0);

      await alert.getByRole('button', { name: 'Try again' }).click();
      await expect(alert.getByRole('button', { name: 'Reload page' })).toBeVisible();
      await expect(alert).toContainText('Reload the page');
    });

    test('once the network is back, Try again (or the reload it falls back to) brings the map up', async ({ page }) => {
      await stubMapThirdParty(page);
      let fail = true;
      await page.route(new RegExp(`/assets/${chunk}-[\\w-]+\\.js$`), (route) => (fail ? route.abort() : route.fallback()));
      await page.goto(path);
      if (chunk === 'overviewMap') await page.locator('#map').scrollIntoViewIfNeeded();
      const alert = page.locator('#map .map-load-error');
      await expect(alert).toBeVisible();

      fail = false;
      await alert.getByRole('button', { name: 'Try again' }).click();
      // Chromium may remember the rejected module URL: then the panel offers a reload, which must work.
      const reload = alert.getByRole('button', { name: 'Reload page' });
      const map = page.locator('#map.leaflet-container');
      await expect(map.or(reload)).toBeVisible();
      if (await reload.isVisible()) {
        await reload.click();
        if (chunk === 'overviewMap') await page.locator('#map').scrollIntoViewIfNeeded();
      }
      await expect(map).toBeVisible();
      await expect(page.locator('#map .map-load-error')).toHaveCount(0);
    });
  });
}
