import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { japanTrip, routeOwnerTrip } from './fixtures/mockTripView';

/**
 * One page container, one gutter (docs/design/ux-redesign-v3/01-trip-page.md): every top-level block of a city page of a
 * saved trip (header, city tabs, itinerary, weather, news and events, offline card, documents, footer) starts and ends on the
 * same left and right edge. Owner bug: Weather started at x=94 and the itinerary at x=75, the Documents card was inset 24 px.
 * Fails when any edge differs by more than 1 px. Also: at 1024+ the map pane never overlaps the list (bug "the map covers
 * the content") and the sticky bars are opaque.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test trip-page-edges --project=chromium
 */
test.use({ storageState: { cookies: [], origins: [] } });

const BLOCKS = ['#trip-header', '#dest-tabs', '#day-selector', '#trip-weather', '#trip-feed', '#offline-trip', '#trip-docs', '.site-footer'];

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await mockKeycloakLoggedIn(page);
  const trip = japanTrip();
  await mockApi(page, { trips: [trip] });
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
  await routeOwnerTrip(page, trip);
  await page.goto('trip.html?tripId=11&destIndex=1');
  await expect(page.locator('#trip-docs')).toBeVisible();
  await expect(page.locator('#offline-trip')).toBeVisible();
  await expect(page.locator('#trip-weather')).toBeVisible();
}

for (const width of [390, 768, 1280]) {
  test(`every section of the trip page shares the same left and right edge at ${width}px`, async ({ page }) => {
    await open(page, width);
    const edges: Record<string, { left: number; right: number }> = {};
    for (const sel of BLOCKS) {
      const box = await page.locator(sel).first().boundingBox();
      expect(box, `${sel} is on the page`).not.toBeNull();
      edges[sel] = { left: box!.x, right: box!.x + box!.width };
    }
    // From 1024 px the day bar is the list pane's own bar (the map owns the right pane), so its right edge is the pane's; the map's
    // right edge stands for the pane there.
    const wide = width >= 1024;
    if (wide) {
      const map = (await page.locator('#city-map-slot').boundingBox())!;
      edges['#city-map-slot'] = { left: map.x, right: map.x + map.width };
      delete edges['#day-selector'];
    }
    const lefts = Object.entries(edges).filter(([k]) => k !== '#city-map-slot').map(([, e]) => e.left);
    const rights = Object.values(edges).map((e) => e.right);
    expect(Math.max(...lefts) - Math.min(...lefts), JSON.stringify(edges)).toBeLessThanOrEqual(1);
    expect(Math.max(...rights) - Math.min(...rights), JSON.stringify(edges)).toBeLessThanOrEqual(1);
  });
}

for (const width of [1024, 1280, 1440, 1920]) {
  test(`the map pane never overlaps the list at ${width}px, and the sticky bars are opaque`, async ({ page }) => {
    await open(page, width);
    const map = (await page.locator('#city-map-slot').boundingBox())!;
    const list = (await page.locator('#view-city .legend').boundingBox())!;
    const days = (await page.locator('#day-selector').boundingBox())!;
    const tabs = (await page.locator('#dest-tabs').boundingBox())!;
    expect(list.x + list.width, 'list ends before the map starts').toBeLessThanOrEqual(map.x - 8);
    expect(days.x + days.width).toBeLessThanOrEqual(map.x);
    expect(map.y, 'the map starts under the city tabs').toBeGreaterThanOrEqual(tabs.y + tabs.height - 1);
    // Every row's buttons sit inside the list column.
    const clipped = await page.evaluate((mapLeft) => [...document.querySelectorAll('#view-city .legend-action-btn')]
      .filter((b) => b.getBoundingClientRect().right > mapLeft).length, map.x);
    expect(clipped).toBe(0);
    // The tabs are all reachable without scrolling the strip sideways.
    const scrolls = await page.locator('#dest-tabs').evaluate((n) => n.scrollWidth > n.clientWidth + 1);
    expect(scrolls).toBe(false);
    const bg = await page.locator('#day-selector').evaluate((n) => getComputedStyle(n).backgroundColor);
    expect(bg).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  });
}
