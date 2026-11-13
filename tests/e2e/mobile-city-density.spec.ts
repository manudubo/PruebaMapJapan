import { test, expect } from '@playwright/test';
import { CLS_INIT, CLS_BUDGET, MIN_TARGET, layoutQuiet, readCls, frames } from './fixtures/mobile';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';

/**
 * City page on a phone (mobile modernisation, package L): stable layout (CLS), density (page height with the same
 * activities), the sticky one-row day bar, the compact legend actions and the full-screen "Expand map".
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-city-density --project=mobile
 */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await page.addInitScript(CLS_INIT);
});

async function open(page: import('@playwright/test').Page, file = 'tokyo.html') {
  await page.goto(file);
  await expect(page.locator('#map .leaflet-tile-loaded').first()).toBeAttached();
  await layoutQuiet(page);
}

test('the page does not shift while the list, map and widgets arrive', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const { cls, shifts } = await readCls(page);
  expect(cls, JSON.stringify(shifts)).toBeLessThanOrEqual(CLS_BUDGET);
});

test('tokyo at 390x844 stays under 3300 px with every activity', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect(await page.locator('.legend-item').count()).toBeGreaterThanOrEqual(30);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height).toBeLessThanOrEqual(3300);
});

test('the map is a share of the screen; in landscape it fits under the bars', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const portrait = (await page.locator('#map').boundingBox())!.height;
  expect(portrait).toBeGreaterThanOrEqual(240);
  expect(portrait).toBeLessThanOrEqual(480);
  await page.setViewportSize({ width: 740, height: 360 });
  await frames(page);
  const landscape = (await page.locator('#map').boundingBox())!.height;
  expect(landscape).toBeLessThanOrEqual(360);
});

test('the day bar is one sticky row of finger-sized buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const bar = page.locator('#day-selector');
  await page.evaluate(() => window.scrollTo(0, 1500));
  await frames(page);
  expect((await bar.boundingBox())!.y).toBeLessThanOrEqual(1);
  for (const b of await page.locator('#day-selector .day-btn').all()) {
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET);
  }
});

test('legend actions are icon plus word and at least 44px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const first = page.locator('#legend-grid .legend-action-btn').first();
  await first.scrollIntoViewIfNeeded();
  await expect(first.locator('svg')).toBeVisible();
  await expect(first.locator('.legend-action-label')).toBeVisible();
  const box = (await first.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET);
});

test('Expand map fills the screen, closes with the button and Escape, and keeps the scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const button = page.locator('.map-expand-btn');
  await page.evaluate(() => window.scrollTo(0, 120));
  await button.scrollIntoViewIfNeeded();
  await frames(page);
  const before = await page.evaluate(() => window.scrollY);
  await button.click();
  await expect(page.locator('.map-container')).toHaveClass(/is-expanded/);
  const box = (await page.locator('#map').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(389);
  expect(box.height).toBeGreaterThanOrEqual(840);
  await expect(button).toContainText(/close map/i);
  await button.click();
  await expect(page.locator('.map-container')).not.toHaveClass(/is-expanded/);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await button.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.map-container')).not.toHaveClass(/is-expanded/);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test('a search deep link still selects the day and highlights the row when the map chunk fails', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/\/assets\/(map|leaflet)-[\w-]+\.js$/, (route) => route.abort());
  await page.goto('tokyo.html?day=2026-02-23&activity=' + encodeURIComponent('Akasaka Hikawa Shrine'));
  await expect(page.locator('#map .map-load-error')).toBeVisible();
  await expect(page.locator('#day-selector .day-btn.active')).toHaveAttribute('data-day', '2026-02-23');
  await expect(page.locator('#legend-grid .legend-item.is-focused')).toContainText('Akasaka Hikawa Shrine');
});
