import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { frames, KEYBOARD_INIT, MIN_TARGET, setKeyboard } from './fixtures/mobile';

/**
 * WP-06: on phones the open search is a full-screen sheet. The field and the first result stay visible with the
 * on-screen keyboard up, results are real 44px targets, the close button works without an Escape key, and the
 * field declares a search keyboard.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-search --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const input = (page: Page) => page.locator('search-bar input.search-input');
const container = (page: Page) => page.locator('search-bar .search-container');

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(KEYBOARD_INIT);
  await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  await page.goto('index.html');
  // The field is hidden in the phone header: the bottom bar's Search item is the way in.
  await page.locator('bottom-nav .search-btn').tap();
  await expect(container(page)).toHaveClass(/expanded/);
  await expect(page.locator('search-bar .search-result').first()).toBeVisible();
}

test('the search field asks for a search keyboard', async ({ page }) => {
  await mockKeycloakLoggedOut(page);
  await page.goto('index.html');
  await expect(input(page)).toHaveAttribute('type', 'search');
  await expect(input(page)).toHaveAttribute('enterkeyhint', 'search');
  await expect(input(page)).toHaveAttribute('autocapitalize', 'off');
});

test('opened, it covers the whole phone viewport', async ({ page }) => {
  await open(page);
  const box = await container(page).boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.x)).toBe(0);
  expect(Math.round(box!.y)).toBe(0);
  expect(Math.round(box!.width)).toBe(360);
  expect(Math.round(box!.height)).toBe(640);
});

test('results are at least 44px tall', async ({ page }) => {
  await open(page);
  const heights = await page.locator('search-bar .search-result').evaluateAll((els) => els.slice(0, 6).map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(heights.length).toBeGreaterThan(0);
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(MIN_TARGET);
});

test('with a 300px keyboard the field and the first result stay in the visible part of the screen', async ({ page }) => {
  await open(page);
  await setKeyboard(page, 300);
  await frames(page);
  const limit = 640 - 300;
  const field = await input(page).boundingBox();
  const first = await page.locator('search-bar .search-result').first().boundingBox();
  expect(field!.y + field!.height).toBeLessThanOrEqual(limit);
  expect(first!.y + first!.height).toBeLessThanOrEqual(limit);
});

test('the close button folds the sheet and the page is reachable again', async ({ page }) => {
  await open(page);
  const close = page.locator('search-bar .close-btn');
  await expect(close).toBeVisible();
  const box = await close.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box!.height).toBeGreaterThanOrEqual(MIN_TARGET);
  await close.tap();
  await expect(container(page)).not.toHaveClass(/expanded/);
  await expect(page.locator('search-bar .search-dropdown')).toBeHidden();
});

test('Escape closes the results and leaves no focus on a hidden control', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Escape');
  await expect(container(page)).not.toHaveClass(/expanded/);
  const focusHidden = await page.evaluate(() => {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body) return false;
    const r = el.getBoundingClientRect();
    return r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden';
  });
  expect(focusHidden).toBe(false);
});
