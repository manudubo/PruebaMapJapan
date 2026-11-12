import { test, expect, type Page } from '@playwright/test';
import { LANDSCAPE, MIN_TARGET, PHONE_WIDTHS, phoneViewport } from './fixtures/mobile';
import { SCREENS } from './fixtures/mobileScreens';

/**
 * WP-02: the bottom navigation bar. On phones it shows on the screens, every destination has a
 * visible word and a target of at least 48x56 (and never under 44, WCAG 2.5.8), the current place
 * is told by aria-current, it publishes --jp-bottomnav-h, and it disappears in a short landscape.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-bottom-nav --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const SCREEN_NAMES = ['landing', 'city-tokyo', 'dashboard', 'trip-overview'];
const screens = SCREENS.filter((s) => SCREEN_NAMES.includes(s.name));

const bar = (page: Page) => page.locator('bottom-nav');
const cssVar = (page: Page) =>
  page.evaluate(() => document.documentElement.style.getPropertyValue('--jp-bottomnav-h').trim());

for (const screen of screens) {
  test(`${screen.name}: bottom bar with visible words, 48x56 targets, no sideways scroll at every phone width`, async ({ page }) => {
    await screen.open(page);
    for (const w of PHONE_WIDTHS) {
      const vp = phoneViewport(w);
      await page.setViewportSize(vp);
      await expect(bar(page)).toBeVisible();

      const items = bar(page).locator('.item');
      await expect(items).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        const item = items.nth(i);
        await expect(item.locator('span')).toBeVisible();
        const box = (await item.boundingBox())!;
        expect(box.width, `${screen.name} @${w}: item ${i} width`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.width, `${screen.name} @${w}: item ${i} width`).toBeGreaterThanOrEqual(48);
        expect(box.height, `${screen.name} @${w}: item ${i} height`).toBeGreaterThanOrEqual(56);
      }
      // Pinned to the bottom edge of the viewport.
      const nav = (await bar(page).boundingBox())!;
      expect(Math.round(nav.y + nav.height)).toBe(vp.height);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${screen.name} @${w}: sideways scroll`).toBeLessThanOrEqual(0);
    }
  });
}

test('publishes --jp-bottomnav-h while visible and 0px when hidden (landscape, wide)', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await expect(bar(page)).toBeVisible();
  expect(await cssVar(page)).toContain('56px');

  await page.setViewportSize({ width: LANDSCAPE.width, height: LANDSCAPE.height });
  await expect(bar(page)).toBeHidden();
  expect(await cssVar(page)).toBe('0px');

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(bar(page)).toBeHidden();
  expect(await cssVar(page)).toBe('0px');
});

test('the current destination carries aria-current and a 3px bar, and navigation works', async ({ page }) => {
  const dashboard = SCREENS.find((s) => s.name === 'dashboard')!;
  await dashboard.open(page);
  await page.setViewportSize(phoneViewport(390));

  const current = bar(page).locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText(/my trips|mis viajes/i);
  const barHeight = await current.evaluate((el) => getComputedStyle(el, '::before').height);
  expect(barHeight).toBe('3px');
  const weight = await current.evaluate((el) => Number(getComputedStyle(el).fontWeight));
  expect(weight).toBeGreaterThanOrEqual(700);

  await bar(page).locator('a.item').first().click();
  await expect(page).toHaveURL(/index\.html/);
});

test('the Search shortcut opens the existing search and Escape closes it', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await bar(page).locator('.search-btn').click();

  const field = page.locator('search-bar').locator('input.search-input');
  await expect(field).toBeFocused();
  await expect(page.locator('search-bar').locator('.search-container.expanded')).toHaveCount(1);
  // The lazy panel adds its close button in the same step that attaches the Escape handler: that is the
  // readiness signal. Pressing Escape before it loads is ignored (nothing is listening yet).
  await expect(page.locator('search-bar').locator('.close-btn')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('search-bar').locator('.search-container.expanded')).toHaveCount(0);
});

test('the last element of the page is not covered by the bar', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // Needs the padding from the foundation package (main.css): body reserves --jp-bottomnav-h.
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
  expect(pad).toBeGreaterThanOrEqual(56);
});
