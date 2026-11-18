import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { japanTrip, longNamesTrip, routeOwnerTrip, routeTripList } from './fixtures/mockTripView';
import { CLS_INIT, CLS_BUDGET, readCls, layoutQuiet } from './fixtures/mobile';

/**
 * Layout shift of the two signed-in screens that perf-cls.spec.ts never measured: the dashboard ("My Trips") and the
 * trip view. docs/design/mobile-ux-v2/research/04, D-01 and D-02: measured on `main`, 3G + 4x CPU, the dashboard
 * shifted 0.319 (0.202 on slow 4G) and the trip view 0.185 (0.005 on slow 4G), against the 0.05 budget.
 *
 * Each screen is measured under the two profiles of that research:
 *   - 3G:      500 kbit/s, 400 ms RTT, CPU 4x slower
 *   - slow 4G: 1.6 Mbit/s, 150 ms RTT, CPU 4x slower
 * The API is mocked and answers after 350 ms (page.route answers do not pass through the CDP throttle: only the
 * real assets of the preview do, so the numbers are a lower bound of what a phone sees).
 *
 * KNOWN DEFECTS. A test that fails today because of a defect carries `test.fail(true, ...)`: the suite stays green
 * now, and the day the owning work package fixes the defect the test turns RED ("expected to fail, but passed"),
 * which forces that package to delete the annotation and keep the guard. Do not skip or loosen these tests.
 * None is open: WP-01 (docs/design/mobile-ux-v2/WP-01-stable-load.md) fixed D-01 (dashboard) and D-02 (trip view) and
 * removed their annotations, so every case below is now a plain budget.
 *   - dashboard: static placeholders in dashboard.html (room for the "Upcoming" card and two trip cards) instead of
 *     a blank card that JS filled in; the "Checking sign-in" line and the slow notice are out of the flow.
 *   - trip view: the "Checking sign-in" line no longer pushes the card down and back; the summary and action rows
 *     keep their room while the trip loads.
 *   Measured on a quiet machine and with one worker, as the HANDOFF of phase 1 says for every CLS budget; a machine
 *     under heavy load (load average above 20) can read a worse figure because the JS then arrives after the first
 *     stable paint.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test perf-cls-signed-in --project=perf
 *
 * Runs only in the `perf` project (Chromium: CDP throttling), never in the per-PR run (docs/CI-COST.md).
 */

test.use({ storageState: { cookies: [], origins: [] } });

const PROFILES = {
  '3G + CPU 4x': { latency: 400, down: (500 * 1024) / 8, up: (500 * 1024) / 8 },
  'slow 4G + CPU 4x': { latency: 150, down: (1.6 * 1024 * 1024) / 8, up: (750 * 1024) / 8 },
} as const;
type ProfileName = keyof typeof PROFILES;

const API_LATENCY_MS = 350;

async function throttle(page: Page, p: (typeof PROFILES)[ProfileName]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: p.latency, downloadThroughput: p.down, uploadThroughput: p.up });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

/** Web fonts would make `load` depend on a third party; the fixtures block them everywhere. */
async function blockFonts(page: Page): Promise<void> {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
}

interface Screen {
  name: string;
  ready: string;
  /** Which profiles are known to exceed the budget today, with the defect that owns each. */
  defect: Partial<Record<ProfileName, string>>;
  open(page: Page): Promise<void>;
}

const SCREENS: Screen[] = [
  {
    name: 'dashboard (dashboard.html, 2 trips)',
    ready: '#trips-grid .trip-card:not(.trip-card--skeleton)',
    defect: {},
    async open(page) {
      await mockApi(page, { trips: [japanTrip(), longNamesTrip] });
      await routeTripList(page, [japanTrip(), longNamesTrip], { delayMs: API_LATENCY_MS });
      await page.goto('dashboard.html', { waitUntil: 'load' });
    },
  },
  {
    // One trip: the page is shorter than the screen, so the footer sits in view and moves when the list is drawn.
    name: 'dashboard (dashboard.html, 1 trip)',
    ready: '#trips-grid .trip-card:not(.trip-card--skeleton)',
    defect: {},
    async open(page) {
      await mockApi(page, { trips: [japanTrip()] });
      await routeTripList(page, [japanTrip()], { delayMs: API_LATENCY_MS });
      await page.goto('dashboard.html', { waitUntil: 'load' });
    },
  },
  {
    // Only past trips: there is no "Upcoming" card, so the room dashboard.html holds for it is released from the
    // second visit on (src/modules/todayRoom.ts remembers that the last list had none). This is that second visit.
    name: 'dashboard (dashboard.html, only past trips, returning visit)',
    ready: '#trips-grid .trip-card:not(.trip-card--skeleton)',
    defect: {},
    async open(page) {
      await page.addInitScript(() => window.localStorage.setItem('travelmap.dash.today', '0'));
      await mockApi(page, { trips: [japanTrip(-300), japanTrip(-400)] });
      await routeTripList(page, [japanTrip(-300), japanTrip(-400)], { delayMs: API_LATENCY_MS });
      await page.goto('dashboard.html', { waitUntil: 'load' });
    },
  },
  {
    name: 'trip view (trip.html, overview)',
    ready: '#overview-cities .city-card',
    defect: {},
    async open(page) {
      await mockApi(page);
      await routeOwnerTrip(page, japanTrip(), { delayMs: API_LATENCY_MS });
      await page.goto('trip.html?tripId=11', { waitUntil: 'load' });
    },
  },
];

for (const screen of SCREENS) {
  for (const profile of Object.keys(PROFILES) as ProfileName[]) {
    test(`${screen.name}: CLS at ${profile} stays within ${CLS_BUDGET}`, async ({ page, browserName }, testInfo) => {
      test.fixme(browserName !== 'chromium', 'CDP network and CPU throttling are Chromium-only');
      const defect = screen.defect[profile];
      if (defect) test.fail(true, `known defect ${defect}`);
      test.setTimeout(120_000);

      await mockKeycloakLoggedIn(page);
      await stubMapThirdParty(page);
      await stubWidgetApis(page);
      await blockFonts(page);
      await page.addInitScript(CLS_INIT);
      await throttle(page, PROFILES[profile]);

      await screen.open(page);
      await page.waitForSelector(screen.ready, { timeout: 60_000 });
      await layoutQuiet(page, 3000, 20_000);

      const { cls, shifts, supported } = await readCls(page);
      test.fixme(!supported, 'layout-shift entries unavailable');
      const worst = [...shifts].sort((a, b) => b.v - a.v).slice(0, 5).map((s) => `${s.v.toFixed(3)} at ${Math.round(s.t)}ms ${s.n.join(',')}`);
      testInfo.annotations.push({ type: 'cls', description: `${cls}; worst: ${worst.join(' | ')}` });
      await testInfo.attach('cls.json', { body: JSON.stringify({ screen: screen.name, profile, cls, shifts }, null, 2), contentType: 'application/json' });

      expect(cls, `CLS ${cls} at ${profile} (worst: ${worst.join(' | ')})`).toBeLessThanOrEqual(CLS_BUDGET);
    });
  }
}
