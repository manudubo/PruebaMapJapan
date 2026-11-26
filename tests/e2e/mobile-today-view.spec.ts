import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { city, day, routeOwnerTrip, trip } from './fixtures/mockTripView';
import { MIN_TARGET } from './fixtures/mobile';

/**
 * WP-09 "Hoy": the in-trip view. The date is mocked (an init script, page.clock for the minute tick) so every case is the same on any day.
 *
 * Trip used: Tokyo 3-5 Mar 2027 and Kyoto 6-12 Mar 2027 (Kyoto has days on the 7th, 8th (no places) and 12th;
 * the 9th to 11th have no day row at all).
 *
 *   ON  (default build):  cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-today-view --project=mobile
 *   OFF (build made with VITE_FEATURE_TODAY=false): add TODAY_FEATURE_OFF=1; the switch's other state is asserted.
 */

// One zone for the whole file (the instants below are UTC); the Madrid block switches it on purpose.
test.use({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC' });

const OFF = process.env['TODAY_FEATURE_OFF'] === '1';
const TRIP_ID = 31;

const kyotoDays = [
  day('2027-03-07', 'Sun 7', '#34c759', [
    { name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, time: '09:30', notes: 'Go early, the paths are quiet before ten.' },
    { name: 'Kiyomizu-dera', lat: 34.9949, lng: 135.785 },
    { name: 'Lunch near the station', lat: null, lng: null },
  ]),
  day('2027-03-08', 'Mon 8', '#5ac8fa', []),
  day('2027-03-12', 'Fri 12', '#ff9500', [{ name: 'Nishiki Market', lat: 35.005, lng: 135.764 }]),
];

const TOKYO = city({
  name: 'Tokyo', lat: 35.6762, lng: 139.6503, start: '2027-03-03', end: '2027-03-05',
  days: [day('2027-03-04', 'Thu 4', '#ff3b30', [{ name: 'Senso-ji', lat: 35.7148, lng: 139.7967 }])],
});
const KYOTO = city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2027-03-06', end: '2027-03-12', days: kyotoDays }, 1);
const TRIP = trip({ id: TRIP_ID, name: 'Japan 2027', start_date: '2027-03-03', end_date: '2027-03-12' }, [TOKYO, KYOTO]);
const UNDATED = trip({ id: 32, name: 'Someday', start_date: null, end_date: null }, [
  city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, days: [day('2027-03-07', 'Sun 7', '#34c759', [{ name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727 }])] }),
]);

/**
 * "Now" is `iso`, and time goes on from there. Only Date is replaced: page.clock.setFixedTime would freeze it for
 * good, and that makes Chromium abort the cross-document view transition of every page change (pageerror).
 */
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

async function setup(page: Page, now: string, trips: unknown[] = [TRIP]): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixNow(page, now);
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips });
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  for (const t of trips) await routeOwnerTrip(page, t);
  // Directions and Maps open Google in a new tab: answer it locally, nothing leaves the test.
  await page.context().route(/https:\/\/(www\.google\.com|maps\.apple\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'maps' }));
}

/**
 * Uncaught page errors. One browser-made message is left out: Chromium rejects the promise of the cross-document
 * view transition that core.css declares (`@view-transition { navigation: auto }`) when a page change is slow
 * ('Transition was aborted because of invalid state'); the page keeps working and none of our code is involved.
 */
const errors = (page: Page): string[] => {
  const seen: string[] = [];
  page.on('pageerror', (e) => { if (!/^Transition was aborted because of invalid state/.test(e.message)) seen.push(e.message); });
  return seen;
};

/**
 * The dashboard is settled when its requests are done: the trip list can be answered again after the first paint (the
 * session check finishing re-renders the Today card), and a tap on the old node would be lost.
 */
async function openDashboard(page: Page, url = 'dashboard.html'): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
}

const card = (page: Page) => page.locator('#today-section .today-now');
const directions = (page: Page) => page.locator('#today-section .today-now-actions').getByRole('link', { name: 'Directions' });

if (OFF) {
  test.describe('VITE_FEATURE_TODAY=false: the app behaves as before', () => {
    test('the dashboard link goes to the overview, the trip page keeps the plain card, no shortcut, no clock', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await openDashboard(page, 'dashboard.html?today=1');
      const cta = page.locator('#today-widget .today-widget-cta');
      await expect(cta).toHaveText('Open itinerary');
      await expect(cta).toHaveAttribute('href', `trip.html?tripId=${TRIP_ID}`);
      expect(await page.evaluate(() => document.activeElement?.className ?? '')).not.toContain('today-widget-cta');
      await cta.tap();
      await page.waitForURL(/trip\.html\?tripId=31$/);
      await expect(page.locator('#today-section .today-card h2')).toHaveText('Today in Kyoto');
      await expect(page.locator('#today-section .today-now')).toHaveCount(0);
      await expect(page.locator('#today-section .today-clock')).toHaveCount(0);
      await expect(page.locator('#today-section .today-activities li')).toHaveText(['Fushimi Inari', 'Kiyomizu-dera', 'Lunch near the station']);
      await expect(page.locator('#today-section a')).toHaveCount(0);
      const manifest = await (await page.request.get('manifest.json')).json() as { shortcuts: Array<{ name: string }> };
      expect(manifest.shortcuts.map((s) => s.name)).not.toContain('Hoy');
      expect(manifest.shortcuts.length).toBe(4);
    });
  });
} else {
  test.describe('today inside the trip', () => {
    test('Directions of the first place in 2 taps and 0 swipes from the dashboard (390x844)', async ({ page }, testInfo) => {
      const seen = errors(page);
      await setup(page, '2027-03-07T12:00:00Z');
      await openDashboard(page);
      const open = page.locator('#today-widget .today-widget-cta');
      await expect(open).toHaveText('Open itinerary');
      await expect(open).toHaveAttribute('href', `trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);

      // Tap 1: Open itinerary lands in today's city and day, with the day chip active.
      await open.tap();
      await page.waitForURL(/destIndex=1&day=2027-03-07/);
      await expect(page.locator('#trip-title')).toHaveText('Kyoto');
      const chip = page.locator('#day-selector .day-btn[data-day="2027-03-07"]');
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#legend-grid .day-group:not([hidden])')).toHaveCount(1);

      // The next place is named in words and its three actions are on the first screen, above the bottom bar.
      await expect(card(page).locator('h3')).toHaveText('Fushimi Inari');
      await expect(card(page).locator('.today-now-meta')).toContainText('09:30');
      await expect(card(page).locator('.today-now-notes')).toHaveText('Go early, the paths are quiet before ten.');
      const labels = await card(page).locator('.today-now-actions > *').allTextContents();
      // The iPhone project is offered Apple Maps, the Pixel project must not be: this pins the platform detection.
      const ios = testInfo.project.name !== 'mobile-android';
      expect(labels).toEqual(ios ? ['Directions', 'Open in Maps', 'Open in Apple Maps', 'Done'] : ['Directions', 'Open in Maps', 'Done']);
      await expect(card(page).getByRole('link', { name: 'Open in Apple Maps' })).toHaveCount(ios ? 1 : 0);
      expect(await page.evaluate(() => window.scrollY), 'no swipe needed').toBe(0);
      const navTop = await page.locator('bottom-nav').evaluate((el) => el.getBoundingClientRect().top);
      for (const name of labels) {
        const box = (await card(page).locator('.today-now-actions > *', { hasText: name }).first().boundingBox())!;
        expect(box.height, `${name} height`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.width, `${name} width`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.y + box.height, `${name} above the bottom bar`).toBeLessThanOrEqual(navTop);
      }

      // Tap 2: Directions opens the transit route to the place, in the maps app or tab.
      const [popup] = await Promise.all([page.waitForEvent('popup'), directions(page).tap()]);
      await popup.waitForURL(/google\.com/);
      expect(popup.url()).toBe('https://www.google.com/maps/dir/?api=1&destination=34.9671,135.7727&travelmode=transit');
      expect(seen).toEqual([]);
    });

    test('Done moves to the next place, stays on this device, survives a reload and can be undone', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(card(page).locator('h3')).toHaveText('Fushimi Inari');
      const serverWrites: string[] = [];
      page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\//.test(r.url())) serverWrites.push(`${r.method()} ${r.url()}`); });

      await card(page).getByRole('button', { name: 'Done' }).tap();
      await expect(card(page).locator('h3')).toHaveText('Kiyomizu-dera');
      await expect(page.locator('#today-section .today-place').first()).toContainText('Done');
      await expect(page.locator('#today-section .today-place').nth(1)).toContainText('Next');
      expect(await page.evaluate((id) => localStorage.getItem(`travelmap.today.done.${id}`), String(TRIP_ID))).not.toBeNull();

      await page.reload();
      await expect(card(page).locator('h3')).toHaveText('Kiyomizu-dera');
      // The third place has no location: no Directions or Maps for it, only Done.
      await card(page).getByRole('button', { name: 'Done' }).tap();
      await expect(card(page).locator('h3')).toHaveText('Lunch near the station');
      await expect(card(page).locator('.today-now-actions > *')).toHaveText(['Done']); // no location: no Directions, Google or Apple link
      await card(page).getByRole('button', { name: 'Done' }).tap();
      await expect(card(page).locator('h3')).toHaveText('Everything planned for today is done');

      await page.getByRole('button', { name: 'Undo: Kiyomizu-dera' }).tap();
      await expect(card(page).locator('h3')).toHaveText('Kiyomizu-dera');
      expect(serverWrites, 'a Done mark never reaches the server').toEqual([]);
    });

    test('the places of today are links to Maps, in the list as well', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      const first = page.locator('#today-section .today-places li').first().getByRole('link', { name: 'Fushimi Inari' });
      await expect(first).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Fushimi%20Inari/);
      const box = (await first.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET);
      await expect(page.locator('#today-section .today-places li').nth(2).locator('a')).toHaveCount(0);
    });

    test('the Now / Next card follows the day: hidden on another day or city, back on today', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(card(page)).toBeVisible();
      await page.locator('#day-selector .day-btn[data-day="2027-03-12"]').tap();
      await expect(page.locator('#today-section')).toBeHidden();
      await page.locator('#day-selector .day-btn[data-day="2027-03-07"]').tap();
      await expect(card(page)).toBeVisible();
      await page.locator('#dest-tabs a', { hasText: 'Tokyo' }).tap();
      await expect(page.locator('#trip-title')).toHaveText('Tokyo');
      await expect(page.locator('#today-section')).toBeHidden();
      await page.goBack();
      await expect(card(page)).toBeVisible();
    });

    test('the overview shows the card too, without a day chip', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await page.goto(`trip.html?tripId=${TRIP_ID}`);
      await expect(card(page).locator('h3')).toHaveText('Fushimi Inari');
      await expect(page.locator('#view-overview')).toBeVisible();
    });

    test('the "Hoy" shortcut (dashboard.html?today=1) puts the focus on the Today card link', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await openDashboard(page, 'dashboard.html?today=1');
      await expect(page.locator('#today-widget .today-widget-cta')).toBeFocused();
      const manifest = await (await page.request.get('manifest.json')).json() as { shortcuts: Array<{ name: string; url: string }> };
      expect(manifest.shortcuts.find((s) => s.name === 'Hoy')?.url).toBe('./dashboard.html?today=1');
      expect(manifest.shortcuts.map((s) => s.name)).toEqual(expect.arrayContaining(['Mis viajes', 'Tokyo', 'Kyoto', 'Osaka']));
    });
  });

  test.describe('on Android Chrome', () => {
    test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36' });

    test('there is no Apple Maps link, Google Maps and Directions stay', async ({ page }) => {
      await setup(page, '2027-03-07T12:00:00Z');
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(card(page).locator('.today-now-actions > *')).toHaveText(['Directions', 'Open in Maps', 'Done']);
    });
  });

  test.describe('edges', () => {
    test('today outside any trip: no Today card on the dashboard, nothing breaks on the trip page', async ({ page }) => {
      const seen = errors(page);
      await setup(page, '2027-06-01T12:00:00Z');
      await openDashboard(page, 'dashboard.html?today=1');
      await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').first()).toBeVisible();
      await expect(page.locator('#today-widget')).toBeHidden();
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(page.locator('#trip-title')).toHaveText('Kyoto');
      await expect(page.locator('#today-section')).toBeHidden();
      await expect(page.locator('#day-selector .day-btn[data-day="2027-03-07"]')).toHaveAttribute('aria-pressed', 'true'); // a plain deep link still works
      expect(seen).toEqual([]);
    });

    test('the last day of the trip still opens the last city, day and place', async ({ page }) => {
      await setup(page, '2027-03-12T23:59:00Z');
      await openDashboard(page);
      const open = page.locator('#today-widget .today-widget-cta');
      await expect(open).toHaveAttribute('href', `trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-12`);
      await open.tap();
      await expect(card(page).locator('h3')).toHaveText('Nishiki Market');
      await expect(page.locator('#day-selector .day-btn[data-day="2027-03-12"]')).toHaveAttribute('aria-pressed', 'true');
    });

    test('the day after the last is outside the trip', async ({ page }) => {
      await setup(page, '2027-03-13T00:00:00Z');
      await openDashboard(page);
      await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').first()).toBeVisible();
      await expect(page.locator('#today-widget')).toBeHidden();
    });

    test('a day with no places says so and shows no Now / Next card', async ({ page }) => {
      const seen = errors(page);
      await setup(page, '2027-03-08T12:00:00Z');
      await openDashboard(page);
      await page.locator('#today-widget .today-widget-cta').tap();
      await page.waitForURL(/destIndex=1&day=2027-03-08/);
      await expect(page.locator('#today-section .today-card h2')).toHaveText('Today in Kyoto');
      await expect(page.locator('#today-section')).toContainText('No activities planned yet.');
      await expect(card(page)).toHaveCount(0);
      expect(seen).toEqual([]);
    });

    test('a day inside a city that has no day row opens the city without a chip or an error', async ({ page }) => {
      const seen = errors(page);
      await setup(page, '2027-03-10T12:00:00Z');
      await openDashboard(page);
      await page.locator('#today-widget .today-widget-cta').tap();
      await page.waitForURL(/destIndex=1&day=2027-03-10/);
      await expect(page.locator('#trip-title')).toHaveText('Kyoto');
      await expect(page.locator('#day-selector .day-btn[aria-pressed="true"]')).toHaveCount(0);
      await expect(page.locator('#today-section')).toContainText('No activities planned yet.');
      expect(seen).toEqual([]);
    });

    test('a trip with no dates has no Today card and still opens', async ({ page }) => {
      const seen = errors(page);
      await setup(page, '2027-03-07T12:00:00Z', [UNDATED]);
      await openDashboard(page, 'dashboard.html?today=1');
      await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').first()).toBeVisible();
      await expect(page.locator('#today-widget')).toBeHidden();
      await page.goto('trip.html?tripId=32');
      await expect(page.locator('#trip-title')).toHaveText('Someday');
      await expect(page.locator('#today-section')).toBeHidden();
      expect(seen).toEqual([]);
    });
  });

  test.describe('Japan time next to home time (home zone Madrid)', () => {
    test.use({ timezoneId: 'Europe/Madrid' });

    test('winter: "Japan 20:00, 8 h ahead of you"', async ({ page }) => {
      await setup(page, '2027-03-07T11:00:00Z'); // 12:00 in Madrid (UTC+1) = 20:00 in Tokyo
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(page.locator('#today-section .today-clock')).toHaveText('Japan 20:00, 8 h ahead of you');
      // The clock must not be a live region (a ticking minute would be read out). The "keep the screen on" switch of the quick
      // actions (WP-11) owns one empty status line, drawn when the lazy tools load: it is not the clock, and counting it made
      // this assertion pass or fail on timing alone (about half of the runs, Chromium and WebKit alike).
      await expect(page.locator('#today-section :is([aria-live], [role="status"], [role="timer"]):not(.cq-wake-note)')).toHaveCount(0);
    });

    test('after the home zone moves to summer time the difference is 7 h', async ({ page }) => {
      const summer = trip({ id: 33, name: 'Spring', start_date: '2027-04-01', end_date: '2027-04-05' }, [
        city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2027-04-01', end: '2027-04-05', days: [day('2027-04-02', 'Fri 2', '#34c759', [{ name: 'Gion', lat: 35.003, lng: 135.775 }])] }),
      ]);
      await setup(page, '2027-04-02T10:00:00Z', [summer]); // 12:00 in Madrid (UTC+2) = 19:00 in Tokyo
      await page.goto('trip.html?tripId=33&destIndex=0&day=2027-04-02');
      await expect(page.locator('#today-section .today-clock')).toHaveText('Japan 19:00, 7 h ahead of you');
    });

    test('the minute clock moves on by itself', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.clock.install({ time: new Date('2027-03-07T11:00:10Z') });
      await mockKeycloakLoggedIn(page);
      await mockApi(page, { trips: [TRIP] });
      await stubMapThirdParty(page);
      await stubWidgetApis(page);
      await routeOwnerTrip(page, TRIP);
      await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
      await expect(page.locator('#today-section .today-clock')).toHaveText('Japan 20:00, 8 h ahead of you');
      await page.clock.fastForward(120_000);
      await expect(page.locator('#today-section .today-clock')).toHaveText('Japan 20:02, 8 h ahead of you');
    });
  });

  test.describe('layout', () => {
    for (const width of [320, 360, 195]) {
      test(`at ${width}px, light and dark: no sideways scroll, every target 44px, square corners, words for the state`, async ({ page }) => {
        await setup(page, '2027-03-07T12:00:00Z');
        await page.setViewportSize({ width, height: 800 });
        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(`trip.html?tripId=${TRIP_ID}&destIndex=1&day=2027-03-07`);
          await expect(card(page).locator('h3')).toHaveText('Fushimi Inari');
          if (scheme === 'light') await card(page).getByRole('button', { name: 'Done' }).tap(); // a done row shows its word and Undo
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll (${scheme})`).toBe(true);
          const small = await page.locator('#today-section a, #today-section button').evaluateAll((els) =>
            els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((e) => e.textContent));
          expect(small, 'targets under 44px').toEqual([]);
          const rounded = await page.locator('#today-section, #today-section *').evaluateAll((els) =>
            els.filter((e) => /[1-9]/.test(getComputedStyle(e).borderRadius)).map((e) => e.className));
          expect(rounded).toEqual([]);
          if (scheme === 'light') {
            await expect(page.locator('#today-section .today-place-status').first()).toHaveText('Done');
            await page.evaluate(() => localStorage.clear());
          }
        }
      });
    }
  });
}
