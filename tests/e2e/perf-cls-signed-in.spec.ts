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
 *   - dashboard, both profiles: D-01, removed by WP-01
 *   - trip view, 3G:            D-02, removed by WP-01
 *   - trip view, slow 4G:       passes today (0.005); it is the regression guard of the case that already works.
 *     It is timing-sensitive (that is D-02 itself: the good figure depends on the JS arriving before the first stable
 *     paint): on a machine under heavy load (load average above 20) it read 0.204 once in four runs. Run it on a quiet
 *     machine and with one worker, as the HANDOFF of phase 1 says for every CLS budget.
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
    defect: { '3G + CPU 4x': 'D-01; WP-01 removes this line', 'slow 4G + CPU 4x': 'D-01; WP-01 removes this line' },
    async open(page) {
      await mockApi(page, { trips: [japanTrip(), longNamesTrip] });
      await routeTripList(page, [japanTrip(), longNamesTrip], { delayMs: API_LATENCY_MS });
      await page.goto('dashboard.html', { waitUntil: 'load' });
    },
  },
  {
    name: 'trip view (trip.html, overview)',
    ready: '#overview-cities .city-card',
    defect: { '3G + CPU 4x': 'D-02; WP-01 removes this line' },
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
