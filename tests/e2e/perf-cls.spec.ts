import { test, expect } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { CLS_INIT, readCls, layoutQuiet } from './fixtures/mobile';

/**
 * Layout-shift guardrail for the city page on a slow phone (research/05 P8). Cumulative Layout Shift
 * is a loading-order effect: with a fast local server every resource arrives before the first paint
 * and nothing shifts. So the run emulates a Pixel 7 on slow 4G (150 ms RTT, 1.6 Mbit/s) with a 4x CPU
 * slowdown, the profile the measurements in research/05 used, and reads the CLS session window.
 *
 * Budget: 0.1 is the Core Web Vitals "good" line, 0.05 the target of the modernization plan. Measured
 * today on tokyo.html with this profile: about 0.3 (Lighthouse) and up to 0.7 here. The spec is
 * therefore gated: without PERF_STRICT=1 it MEASURES and annotates (the number is in the report) but
 * does not fail; with PERF_STRICT=1 it fails above the budget. Integration turns it on after package L
 * (reserved heights for the day selector, legend and widgets).
 *
 *   cd tests && SKIP_REAL_AUTH=1 PERF_STRICT=1 npx playwright test perf-cls --project=perf
 *
 * Runs only in the `perf` project (Chromium: CDP throttling), never in the per-PR run (docs/CI-COST.md).
 */

const PERF_STRICT = process.env.PERF_STRICT === '1';
/** Official "good" threshold; the plan's target (0.05) is checked by the second assertion. */
const CLS_GOOD = 0.1;
const CLS_TARGET = 0.05;

test.use({ storageState: { cookies: [], origins: [] } });

async function throttle(page: import('@playwright/test').Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

const PAGES = [
  { name: 'city (tokyo.html)', url: 'tokyo.html', mapReady: '#map .leaflet-tile-pane' },
  { name: 'landing (index.html)', url: 'index.html', mapReady: null },
];

for (const p of PAGES) {
  test(`${p.name}: CLS on slow 4G with a 4x slower CPU stays within budget`, async ({ page, browserName }, testInfo) => {
    test.fixme(browserName !== 'chromium', 'CDP network and CPU throttling are Chromium-only');
    test.setTimeout(90_000);
    await mockKeycloakLoggedOut(page);
    await stubMapThirdParty(page);
    await stubWidgetApis(page);
    await page.addInitScript(CLS_INIT);
    await throttle(page);

    await page.goto(p.url, { waitUntil: 'load' });
    if (p.mapReady) await page.waitForSelector(p.mapReady, { timeout: 30_000 }).catch(() => undefined);
    // Fonts, widgets and tiles land in the seconds after load; the slow profile stretches them.
    await layoutQuiet(page, 3000, 20_000);

    const { cls, shifts, supported } = await readCls(page);
    test.fixme(!supported, 'layout-shift entries unavailable');
    const worst = [...shifts].sort((a, b) => b.v - a.v).slice(0, 5).map((s) => `${s.v.toFixed(3)} at ${Math.round(s.t)}ms ${s.n.join(',')}`);
    testInfo.annotations.push({ type: 'cls', description: `${cls}; worst: ${worst.join(' | ')}` });
    await testInfo.attach('cls.json', { body: JSON.stringify({ page: p.url, cls, shifts }, null, 2), contentType: 'application/json' });

    if (PERF_STRICT) {
      expect(cls, `CLS ${cls} (worst: ${worst.join(' | ')})`).toBeLessThanOrEqual(CLS_GOOD);
      expect.soft(cls, `target ${CLS_TARGET}`).toBeLessThanOrEqual(CLS_TARGET);
    } else {
      // Sanity only: the measurement ran and produced a finite number.
      expect(Number.isFinite(cls)).toBe(true);
    }
  });
}
