import { test, expect, type Page } from '@playwright/test';
import { MAP_SCREENS, CITY_SCREENS, mapEl, zoomOf, centerOf, hintOf } from './fixtures/mapScreens';

/**
 * Cooperative map gestures on desktop (docs/design/MAP-INTERACTION.md): the page scrolls first,
 * Ctrl/Cmd + wheel zooms, the +/- buttons and the keyboard are the accessible alternatives, a
 * mouse drag still pans. Runs on every page that has a map.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test map-gestures --project=chromium --project=webkit
 */

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 600 } });

async function centre(page: Page): Promise<{ x: number; y: number }> {
  const b = (await mapEl(page).boundingBox())!;
  // Stay clear of the zoom buttons (top-left) and popups: the middle of the map.
  return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 200) };
}

/** Leaflet ignores a zoom request that arrives while the previous zoom animation is running. */
const settled = (page: Page) => expect(mapEl(page).locator('.leaflet-map-pane.leaflet-zoom-anim')).toHaveCount(0);

const pageCanScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 40);

for (const screen of MAP_SCREENS) {
  test.describe(screen.name, () => {
    test.beforeEach(async ({ page }) => {
      await screen.open(page);
      await settled(page);
    });

    test('a plain wheel scrolls the page, never zooms the map, and shows the hint', async ({ page }) => {
      const zoom = await zoomOf(page);
      const { x, y } = await centre(page);
      const scrollable = await pageCanScroll(page);
      const before = await page.evaluate(() => window.scrollY);
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -400);
      await page.mouse.wheel(0, 400);
      await expect(hintOf(page)).toHaveText(/Ctrl \+ scroll to zoom the map|Cmd \+ scroll to zoom the map/);
      expect(await zoomOf(page)).toBe(zoom);
      if (scrollable) {
        await page.mouse.wheel(0, 300);
        await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(before);
      }
      // The hint is transient.
      await expect(hintOf(page)).toHaveCount(0, { timeout: 4000 });
    });

    test('Ctrl + wheel zooms the map and shows no hint', async ({ page }) => {
      const zoom = await zoomOf(page);
      const { x, y } = await centre(page);
      await page.mouse.move(x, y);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -300);
      await page.keyboard.up('Control');
      await expect.poll(() => zoomOf(page)).toBeGreaterThan(zoom);
      await expect(hintOf(page)).toHaveCount(0);
    });

    test('the + and - buttons are visible, labelled, and zoom by one level', async ({ page }) => {
      const zoom = await zoomOf(page);
      const plus = mapEl(page).getByRole('button', { name: 'Zoom in' });
      const minus = mapEl(page).getByRole('button', { name: 'Zoom out' });
      await expect(plus).toBeVisible();
      await expect(minus).toBeVisible();
      await plus.click();
      await expect.poll(() => zoomOf(page)).toBe(zoom + 1);
      await settled(page);
      await minus.click();
      await expect.poll(() => zoomOf(page)).toBe(zoom);
    });

    test('the keyboard zooms and pans the focused map', async ({ page }) => {
      const zoom = await zoomOf(page);
      await mapEl(page).focus();
      await page.keyboard.press('Equal');
      await expect.poll(() => zoomOf(page)).toBe(zoom + 1);
      await settled(page);
      await page.keyboard.press('Minus');
      await expect.poll(() => zoomOf(page)).toBe(zoom);
      const c = await centerOf(page);
      await page.keyboard.press('ArrowRight');
      await expect.poll(async () => (await centerOf(page))[1]).toBeGreaterThan(c[1]);
    });

    test('dragging with the mouse still pans the map and does not scroll the page', async ({ page }) => {
      const c = await centerOf(page);
      const scrollY = await page.evaluate(() => window.scrollY);
      const { x, y } = await centre(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 120, y, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => (await centerOf(page))[1]).toBeGreaterThan(c[1]);
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    });
  });
}

test.describe('every city page', () => {
  for (const screen of CITY_SCREENS) {
    test(`${screen.name}: wheel does not zoom, Ctrl + wheel does`, async ({ page }) => {
      await screen.open(page);
      const zoom = await zoomOf(page);
      const { x, y } = await centre(page);
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -300);
      await expect(hintOf(page)).toBeVisible();
      expect(await zoomOf(page)).toBe(zoom);
      // The plain wheel scrolled the page: put the pointer back over the map.
      await mapEl(page).scrollIntoViewIfNeeded();
      const again = await centre(page);
      await page.mouse.move(again.x, again.y);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -300);
      await page.keyboard.up('Control');
      await expect.poll(() => zoomOf(page)).toBeGreaterThan(zoom);
    });
  }
});

test.describe('trip editor drop-a-pin still works with the new gestures', () => {
  test('in pick mode a plain click on the map still places the pin', async ({ page }) => {
    const { mockTripStore } = await import('./fixtures/mockTripStore');
    const { mockKeycloakLoggedIn } = await import('./fixtures/mockKeycloak');
    const { stubMapThirdParty } = await import('./fixtures/mockThirdParty');
    const { mobileTrip } = await import('./fixtures/mobileScreens');
    await mockKeycloakLoggedIn(page);
    await stubMapThirdParty(page);
    const store = await mockTripStore(page, { trips: [mobileTrip()] });
    await page.goto('trip-edit.html?tripId=1#city/11');
    await page.locator('#pick-pin').click();
    await expect(page.locator('#te-pick-banner')).toBeVisible();
    await page.locator('#map').click({ position: { x: 300, y: 200 } });
    await expect.poll(() => store.writes('POST').filter((c) => /activities$/.test(c.path)).length).toBe(1);
  });
});
