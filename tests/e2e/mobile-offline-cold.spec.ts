import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { japanTrip, routeOwnerTrip } from './fixtures/mockTripView';

/**
 * WP-02 (mobile UX phase 2, D-04): a page that was never opened with a connection must say so when it is opened
 * offline, instead of sitting on "Loading trip..." forever. The inline boot guard (frontend/build/bootGuardPlugin.ts)
 * does that; these specs assert REAL content (the message, its actions, the page's own state), not just that
 * #main-content exists (mobile-offline.spec.ts). They need the real service worker, so it is not blocked here.
 *
 * Needs a PRODUCTION build, like mobile-offline.spec.ts:
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npm run build --workspace=frontend
 *   npm run preview --workspace=frontend
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-offline-cold --project=mobile
 *
 * Why the service worker "controls" the page first: the shell HTML of trip, trip-edit and dashboard is precached,
 * their JS is not (it is cached the first time a page is opened). So offline the HTML opens and its module cannot.
 */

// The real worker is the point of this spec: opt back in (the mobile project blocks it on WebKit, see playwright.config.ts).
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'allow' });

/** Budget from the acceptance of WP-02: a specific message within 4 s of opening the page offline. */
const MESSAGE_BUDGET_MS = 4000;

const COLD_PAGES = [
  { path: 'trip.html?tripId=11', entry: 'trip' },
  { path: 'trip-edit.html?tripId=11', entry: 'trip-edit' },
  { path: 'dashboard.html', entry: 'dashboard' },
] as const;

async function isProdBuild(page: Page): Promise<boolean> {
  const res = await page.request.get('sw.js');
  const body = await res.text();
  return res.ok() && !body.includes('__BUILD_VERSION__');
}

/** Resolves when this page is controlled by the worker (reloading once if it registered after load). */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => {
      if (await page.evaluate(() => !!navigator.serviceWorker.controller)) return true;
      await page.reload();
      return page.evaluate(() => !!navigator.serviceWorker.controller);
    }, { timeout: 20_000 })
    .toBe(true);
}

/** Every URL in every cache of this origin. */
async function cachedUrls(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) out.push(...(await (await caches.open(name)).keys()).map((r) => r.url));
    return out;
  });
}

/** Open the landing page, wait for the worker to control it and for the install to store the shell pages. */
async function installWorker(page: Page): Promise<void> {
  await mockApi(page);
  await mockKeycloakLoggedOut(page);
  await page.goto('index.html');
  await controlled(page);
  await expect
    .poll(async () => (await cachedUrls(page)).filter((u) => /\/(dashboard|trip|trip-edit|profile)\.html$/.test(u)).length)
    .toBe(4);
}

/**
 * Build the D-04 precondition instead of racing the worker. The worker stores a page's own JS and CSS at runtime
 * (cache-first), and speculation rules or a slow runner can have it done before the test goes offline; then the page
 * opens offline and no guard is needed. Evict exactly the page's own chunks (never the HTML shell, never what the
 * landing page needs) and wait until none is left, twice in a row so a late cache.put cannot sneak back in.
 */
const OWN_CHUNKS: Record<string, string[]> = {
  // The page's script is named after src/pages/tripDetail.ts since the handoff imports it lazily too (it used to be `trip-*`).
  trip: ['trip(Detail)?-[^/]*\\.js', 'trip(-view|Detail)-[^/]*\\.css'],
  'trip-edit': ['trip-edit-[^/]*\\.(js|css)'],
  dashboard: ['dashboard-[^/]*\\.(js|css)'],
};

async function evictOwnChunks(page: Page, entry: keyof typeof OWN_CHUNKS | string): Promise<void> {
  const patterns = OWN_CHUNKS[entry]!;
  let quiet = 0;
  await expect
    .poll(async () => {
      const left = await page.evaluate(async (sources) => {
        const res = sources.map((src) => new RegExp(`/assets/${src}$`));
        let remaining = 0;
        for (const name of await caches.keys()) {
          const cache = await caches.open(name);
          for (const req of await cache.keys()) {
            if (res.some((re) => re.test(new URL(req.url).pathname))) {
              await cache.delete(req, { ignoreVary: true });
              remaining++;
            }
          }
        }
        return remaining;
      }, patterns);
      quiet = left === 0 ? quiet + 1 : 0;
      return quiet;
    }, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(2);
}


/**
 * Offline for real. `context.setOffline(true)` does not reach the service worker's own network requests in every
 * Chromium build (CI trace: the worker's no-cache fetch of the page chunks was answered 200 by the server while the
 * context was "offline", so the page started and the guard had nothing to say). Also fail every script and stylesheet
 * request that is not answered from a cache, which is what a missing connection does.
 */
const ASSET_REQUESTS = /\/assets\/[^/]+\.(js|css)(\?.*)?$/;
const failRequest = (route: Route) => route.abort('internetdisconnected');
async function goOffline(context: BrowserContext): Promise<void> {
  await context.setOffline(true);
  await context.route(ASSET_REQUESTS, failRequest);
}
async function goOnline(context: BrowserContext): Promise<void> {
  await context.unroute(ASSET_REQUESTS, failRequest);
  await context.setOffline(false);
}

/** Second page of the same context: the worker already controls it from the first request. */
async function signedInPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await mockKeycloakLoggedIn(page);
  await mockApi(page);
  await stubMapThirdParty(page);
  await routeOwnerTrip(page, japanTrip(), {});
  return page;
}

test.describe('never-opened pages, offline, worker in control', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.fixme(browserName === 'webkit', 'Playwright WebKit cannot emulate offline for a worker-served page: setOffline + goto/reload fails with an internal WebKit error even for the precached shell (DEVICE-CHECKLIST: offline on Safari)');
    const prod = await isProdBuild(page);
    test.fixme(!prod && !process.env.CI, 'needs a production build (npm run build && npm run preview)');
    expect(prod, 'sw.js must be the built service worker').toBe(true);
  });

  for (const { path, entry } of COLD_PAGES) {
    test(`${path}: says it is not available offline within 4 s, with Try again and Back to home`, async ({ page, context }, info) => {
      await installWorker(page);
      // The precondition of the whole spec, built on purpose: this page's own script is not in the cache.
      await goOffline(context); // first: with no network the worker cannot put the chunks back
      await evictOwnChunks(page, entry);
      const started = Date.now();
      await page.goto(path);
      const guard = page.locator('#boot-guard');
      await expect(guard).toBeVisible({ timeout: MESSAGE_BUDGET_MS });
      const elapsed = Date.now() - started;
      info.annotations.push({ type: 'time-to-message-ms', description: String(elapsed) });
      expect(elapsed).toBeLessThan(MESSAGE_BUDGET_MS);

      await expect(guard).toHaveAttribute('lang', 'en');
      await expect(guard.getByRole('alert')).toContainText('No connection');
      await expect(guard).toContainText('This page is not available offline because it was not opened before.');
      await expect(guard.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(guard.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', 'index.html');
      // The skeleton and the "Loading..." title are not left behind it.
      await expect(page.locator('#main-content > :not(#boot-guard):visible')).toHaveCount(0);
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    });
  }

  test('slow-runner timing: chunks the worker already stored are evicted, and the guard still comes up', async ({ page, context }) => {
    await installWorker(page);
    const second = await context.newPage();
    await mockKeycloakLoggedOut(second);
    await mockApi(second);
    await second.goto('dashboard.html');
    await expect(second.locator('#dashboard-login-prompt')).toBeVisible();
    // Wait for the real signal that the worker finished its background caching, as it does on a slow CI runner.
    await expect.poll(async () => (await cachedUrls(second)).some((u) => /\/assets\/dashboard-[^/]*\.js$/.test(u))).toBe(true);

    await goOffline(context); // first: with no network the worker cannot put the chunks back
    await evictOwnChunks(second, 'dashboard');
    await second.reload();
    await expect(second.locator('#boot-guard')).toBeVisible({ timeout: MESSAGE_BUDGET_MS });
    await expect(second.locator('#boot-guard-retry')).toBeVisible();
    await expect(second.locator('#boot-guard-home')).toHaveAttribute('href', 'index.html');
  });

  test('the message follows the saved language (Spanish, with the Argentine register)', async ({ page, context }) => {
    await installWorker(page);
    await page.addInitScript(() => window.localStorage.setItem('travelmap.locale', 'es'));
    await goOffline(context); // first: with no network the worker cannot put the chunks back
    await evictOwnChunks(page, 'trip');
    await page.goto('trip.html?tripId=11');
    const guard = page.locator('#boot-guard');
    await expect(guard).toBeVisible({ timeout: MESSAGE_BUDGET_MS });
    await expect(guard).toHaveAttribute('lang', 'es');
    await expect(guard).toContainText('Sin conexión');
    await expect(guard).toContainText('Esta página no está disponible sin conexión porque no la abriste antes.');
    await expect(guard.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(guard.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', 'index.html');
  });

  test('Back to home opens the landing page from the cache', async ({ page, context }) => {
    await installWorker(page);
    await goOffline(context); // first: with no network the worker cannot put the chunks back
    await evictOwnChunks(page, 'trip-edit');
    await page.goto('trip-edit.html?tripId=11');
    await page.locator('#boot-guard-home').click();
    await expect(page).toHaveURL(/index\.html$|\/$/);
    await expect(page.locator('#landing-hero, h1').first()).toBeVisible();
    await expect(page.locator('#boot-guard')).toHaveCount(0);
  });

  test('(d) back online, Try again loads the page for real', async ({ page, context }) => {
    await installWorker(page);
    const second = await signedInPage(context);
    await goOffline(context); // first: with no network the worker cannot put the chunks back
    await evictOwnChunks(page, 'trip');
    await second.goto('trip.html?tripId=11');
    await expect(second.locator('#boot-guard')).toBeVisible({ timeout: MESSAGE_BUDGET_MS });

    await goOnline(context);
    await second.locator('#boot-guard-retry').click();
    await expect(second.locator('#overview-cities .city-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(second.locator('#boot-guard')).toHaveCount(0);
    await expect(second.locator('#trip-title')).toHaveText('Japan 2027');
  });
});

test.describe('pages opened once with the worker in control, offline', () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.fixme(browserName === 'webkit', 'Playwright WebKit cannot emulate offline for a worker-served page: setOffline + goto/reload fails with an internal WebKit error even for the precached shell (DEVICE-CHECKLIST: offline on Safari)');
    const prod = await isProdBuild(page);
    test.fixme(!prod && !process.env.CI, 'needs a production build (npm run build && npm run preview)');
    expect(prod, 'sw.js must be the built service worker').toBe(true);
  });

  test('(b) trip view reloads offline with its real content from the saved copy, no guard', async ({ page, context }) => {
    await installWorker(page);
    const second = await signedInPage(context);
    await second.goto('trip.html?tripId=11');
    await expect(second.locator('#overview-cities .city-card')).toHaveCount(5);
    // The page's own chunk is now cached, which is what the guard relies on to stay out of the way.
    await expect.poll(async () => (await cachedUrls(second)).some((u) => /\/assets\/trip(Detail)?-[^/]*\.js$/.test(u))).toBe(true);
    // The mock API answers ids as numbers, which the offline copy rejects; store the record the way the page does
    // for the real API (string id) so the offline path has a copy to show.
    await second.evaluate(async (trip) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('travelmap-trip-cache', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('trips', { keyPath: 'key' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('trips', 'readwrite');
        tx.objectStore('trips').put({ key: 'test-user-id/11', sub: 'test-user-id', tripId: '11', savedAt: Date.now(), trip: { ...trip, id: '11' } });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }, japanTrip());

    await context.setOffline(true);
    await second.reload();
    await expect(second.locator('#trip-offline-banner')).toBeVisible({ timeout: 10_000 });
    await expect(second.locator('#overview-cities .city-card')).toHaveCount(5);
    await expect(second.locator('#trip-title')).toHaveText('Japan 2027');
    await expect(second.locator('#boot-guard')).toHaveCount(0);
    await context.setOffline(false);
  });

  test('editor opened once reloads offline with its own message and a way home, no guard', async ({ page, context }) => {
    await installWorker(page);
    const second = await signedInPage(context);
    await second.goto('trip-edit.html?tripId=11');
    await expect(second.locator('#te-workspace')).toBeVisible();
    // The real signal that the worker stored the page's own script, not a pause.
    await expect.poll(async () => (await cachedUrls(second)).some((u) => /\/assets\/trip-edit-[^/]*\.js$/.test(u))).toBe(true);

    await context.setOffline(true);
    await second.reload();
    const state = second.locator('#auth-unavailable');
    await expect(state).toBeVisible({ timeout: MESSAGE_BUDGET_MS });
    await expect(second.locator('#auth-unavailable-retry')).toBeVisible();
    await expect(state.getByRole('link', { name: 'Back to home' })).toBeVisible();
    await expect(second.locator('#boot-guard')).toHaveCount(0);
  });

  test('(c) dashboard reloads offline with its own message and Retry, no guard', async ({ page, context }) => {
    await installWorker(page);
    const second = await context.newPage();
    await mockKeycloakLoggedOut(second);
    await mockApi(second);
    await second.goto('dashboard.html');
    await expect(second.locator('#dashboard-login-prompt')).toBeVisible();
    await expect.poll(async () => (await cachedUrls(second)).some((u) => /\/assets\/dashboard-[^/]*\.js$/.test(u))).toBe(true);

    await context.setOffline(true);
    await second.reload();
    const state = second.locator('#auth-unavailable');
    await expect(state).toBeVisible({ timeout: MESSAGE_BUDGET_MS });
    await expect(state).toContainText("You're offline"); // offline says so itself, not "can't reach the sign-in service"
    await expect(second.locator('#auth-unavailable-retry')).toBeVisible();
    await expect(state.getByRole('link', { name: 'Back to home' })).toBeVisible();
    await expect(second.locator('#boot-guard')).toHaveCount(0);
  });
});

test.describe('the guard stays out of the way', () => {
  test('a healthy load never shows it, even after its timers have run', async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await mockApi(page);
    await stubMapThirdParty(page);
    await routeOwnerTrip(page, japanTrip(), {});
    await page.clock.install();
    await page.goto('trip.html?tripId=11');
    await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
    await expect(page.locator('body.ready')).toHaveCount(1);
    await page.clock.runFor(20_000);
    await expect(page.locator('#boot-guard')).toHaveCount(0);
    await expect(page.locator('#boot-guard-css')).toHaveCount(0);
    await expect(page.locator('main[data-boot-guard]')).toHaveCount(0);
  });

  test('online but slow: a status block above the skeleton, gone as soon as the page starts', async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await mockApi(page);
    await stubMapThirdParty(page);
    await routeOwnerTrip(page, japanTrip(), {});
    // Hold the page's own script, like a very slow network.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/assets\/trip(Detail)?-[^/]*\.js$/, async (route) => { await gate; await route.continue(); });
    await page.clock.install();
    await page.goto('trip.html?tripId=11', { waitUntil: 'commit' });
    // The HTML (and with it the guard's timers) is in place while the held module keeps the load unfinished.
    await expect(page.locator('#trip-skeleton')).toBeVisible();
    await page.clock.runFor(9_000);
    const guard = page.locator('#boot-guard');
    await expect(guard).toBeVisible();
    await expect(guard.getByRole('status')).toContainText('This is taking longer than usual');
    await expect(guard.getByRole('button', { name: 'Try again' })).toBeVisible();
    // Online: the skeleton stays, nothing is hidden behind the message.
    await expect(page.locator('#trip-skeleton')).toBeVisible();
    await expect(page.locator('main[data-boot-guard]')).toHaveCount(0);

    release();
    await expect(page.locator('#overview-cities .city-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#boot-guard')).toHaveCount(0);
  });
});
