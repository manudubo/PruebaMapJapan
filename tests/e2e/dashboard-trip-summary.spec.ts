import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { city, day, trip, isoFromToday } from './fixtures/mockTripView';

/**
 * The dashboard cards against the real list contract: GET /api/trips has no nested
 * `destinations`, only destination_count / day_count / activity_count and an ordered `route`
 * (mockApi serves trips in that shape). Regression: the real backend used to send bare rows and
 * every card read "0 cities, 0 places" with no route.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test dashboard-trip-summary --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const start = isoFromToday(30);
const end = isoFromToday(36);

const twoCities = trip({ id: 21, name: 'Kansai loop', start_date: start, end_date: end }, [
  city({
    name: 'Osaka', lat: '34.6937000', lng: '135.5023000', order: 1,
    days: [day(start, null, null, [{ name: 'Dotonbori', lat: 34.6687, lng: 135.5013 }, { name: 'Osaka Castle', lat: 34.6873, lng: 135.5262 }])],
  }),
  city({
    name: 'Kyoto', lat: '35.0116000', lng: '135.7681000', order: 0,
    days: [
      day(start, null, null, [{ name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727 }]),
      day(end, null, null, [{ name: 'Kinkaku-ji', lat: 35.0394, lng: 135.7292 }, { name: 'Arashiyama', lat: null, lng: null }]),
    ],
  }),
]);
// The soonest upcoming trip lives in the banner only (no duplicate card), so one earlier trip takes it.
const banner = trip({ id: 20, name: 'Banner trip', start_date: isoFromToday(10), end_date: isoFromToday(12) });
const empty = trip({ id: 22, name: 'Someday', start_date: null, end_date: null });
const unlocated = trip({ id: 23, name: 'Unpinned', start_date: null, end_date: null }, [city({ name: 'Nara', lat: null, lng: null })]);

async function open(page: Page): Promise<void> {
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [banner, twoCities, empty, unlocated] });
  await stubMapThirdParty(page);
  await page.goto('dashboard.html');
}

const card = (page: Page, name: string) =>
  page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').filter({ has: page.getByRole('link', { name, exact: true }) });

for (const viewport of [
  { name: 'mobile 390', size: { width: 390, height: 844 } },
  { name: 'desktop', size: { width: 1280, height: 800 } },
]) {
  test.describe(`trip card summary (${viewport.name})`, () => {
    test.use({ viewport: viewport.size });

    test('a trip with 2 cities and 5 places reads "2 cities", "5 places" and shows its route in order', async ({ page }) => {
      await open(page);
      const c = card(page, 'Kansai loop');
      await expect(c.locator('.trip-card-meta li')).toHaveText(['2 cities', '7 days', '5 places']);
      // Kyoto is order 0: the route follows order_index, not the order of the payload.
      await expect(c.locator('.trip-card-route li')).toHaveText(['Kyoto', 'Osaka']);
    });

    test('a trip with no destinations says so in words: no counts, no route strip', async ({ page }) => {
      await open(page);
      const c = card(page, 'Someday');
      // Zero counts are left out: no meta list, the hint names the next step instead.
      await expect(c.locator('.trip-card-meta')).toHaveCount(0);
      await expect(c.locator('.trip-card-hint')).toHaveText('No stops yet. Use Edit to add a city.');
      await expect(c.locator('.trip-card-route')).toHaveCount(0);
    });

    test('a destination without coordinates still counts and is on the route', async ({ page }) => {
      await open(page);
      const c = card(page, 'Unpinned');
      await expect(c.locator('.trip-card-meta li').first()).toHaveText('1 city');
      await expect(c.locator('.trip-card-route li')).toHaveText(['Nara']);
    });
  });
}
