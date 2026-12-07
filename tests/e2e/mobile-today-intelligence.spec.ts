import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { city, day, routeOwnerTrip, trip } from './fixtures/mockTripView';

/**
 * V4-07: the intelligence lines of the in-trip Today card on the mocked stack: "Scheduled in N minutes" (relative time of the
 * next place), the offline travel estimate from the previous place (labelled as an estimate), and no request to any routing
 * service. The date is mocked as in mobile-today-view.spec.ts. Weather comes from the stubbed Open-Meteo answer or the cache.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-today-intelligence --project=mobile
 *
 * Not run in the session that wrote it (no browser was available there): see docs/design/ux-redesign-v4/V4-07-intelligence.md.
 */
test.use({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC' });

const TRIP_ID = 41;
const KYOTO = city({
  name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2027-03-06', end: '2027-03-12',
  days: [day('2027-03-07', 'Sun 7', '#34c759', [
    { name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, time: '09:30' },
    { name: 'Kiyomizu-dera', lat: 34.9949, lng: 135.785 },
  ])],
}, 0);
const TRIP = trip({ id: TRIP_ID, name: 'Japan 2027', start_date: '2027-03-06', end_date: '2027-03-12' }, [KYOTO]);

async function fixNow(page: Page, iso: string): Promise<void> {
  await page.addInitScript((ms: number) => {
    const Real = Date;
    const offset = ms - Real.now();
    class Shifted extends Real {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(Real.now() + offset);
        else super(...(args as [number]));
      }
      static override now(): number { return Real.now() + offset; }
    }
    (window as unknown as { Date: DateConstructor }).Date = Shifted as unknown as DateConstructor;
  }, new Date(iso).getTime());
}

test.describe('today card intelligence (390x844)', () => {
  test('says when the next place is, estimates the leg from the previous one, asks no routing service', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // 00:20 UTC is 09:20 in Tokyo: Fushimi Inari at 09:30 is in 10 minutes.
    await fixNow(page, '2027-03-07T00:20:00Z');
    await mockKeycloakLoggedIn(page);
    await mockApi(page, { trips: [TRIP] });
    await stubMapThirdParty(page);
    await stubWidgetApis(page);
    await routeOwnerTrip(page, TRIP);
    const routing: string[] = [];
    page.on('request', (r) => { if (/(router\.project-osrm|openrouteservice|graphhopper|valhalla|maps\.googleapis)/.test(r.url())) routing.push(r.url()); });

    await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=0&day=2027-03-07`);
    const card = page.locator('#today-section .today-now');
    await expect(card.locator('h3')).toHaveText('Fushimi Inari');
    await expect(card.locator('.today-now-rel')).toHaveText('Scheduled in 10 minutes');
    await expect(card.locator('.today-now-travel')).toHaveCount(0); // nothing before the first place

    await card.getByRole('button', { name: 'Done' }).click();
    await expect(card.locator('h3')).toHaveText('Kiyomizu-dera');
    const travel = card.locator('.today-now-travel');
    await expect(travel).toContainText('From Fushimi Inari: about');
    await expect(travel).toContainText('Estimate in a straight line');

    // No live region on the lines (they must not interrupt), and the targets of the card are still 44 px.
    await expect(card.locator('.today-now-intel [aria-live]')).toHaveCount(0);
    const box = await card.getByRole('button', { name: 'Done' }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(routing).toEqual([]);
  });
});
