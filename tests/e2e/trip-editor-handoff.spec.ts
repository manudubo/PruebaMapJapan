import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { japanTrip, routeOwnerTrip, trip, isoFromToday } from './fixtures/mockTripView';

/**
 * Trip page -> editor inside the same document (frontend/src/modules/appRouter.ts, CL3 of
 * docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md): no second Keycloak session check, the same editor on screen.
 *
 * Needs a frontend built with the switch ON (it is off by default), served by `vite preview`:
 *   cd frontend && VITE_FEATURE_INDOC_HANDOFF=true CSP_ALLOW_MISSING_ORIGINS=true npx vite build && npx vite preview --port 5173
 *   cd tests && HANDOFF_BUILD=1 SKIP_REAL_AUTH=1 npx playwright test trip-editor-handoff --project=chromium
 * Without HANDOFF_BUILD=1 the spec is marked fixme, so a normal build never runs it against the switch being off.
 */
test.fixme(process.env.HANDOFF_BUILD !== '1', 'needs a build with VITE_FEATURE_INDOC_HANDOFF=true');
// No service worker: page.route cannot see a request the worker answers, and the abort below must reach the page's fetch.
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

async function openTrip(page: Page): Promise<{ sessionChecks: () => number; errors: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let checks = 0;
  // Each session check starts by loading keycloak-js's third-party-cookie iframe: one per document that checks.
  page.on('request', (r) => { if (r.url().includes('/3p-cookies/step1.html')) checks += 1; });
  await mockKeycloakLoggedIn(page);
  await mockApi(page);
  await stubMapThirdParty(page);
  await routeOwnerTrip(page, japanTrip());
  await page.goto('trip.html?tripId=11');
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  await expect(page.locator('html[data-handoff="ready"]')).toHaveCount(1); // the router is listening
  return { sessionChecks: () => checks, errors };
}

/** What the visitor sees of the editor's frame: where things are and how they are drawn. */
async function frame(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const sels = ['.te-bar', '.te-back', '.te-title', '#save-status', '#te-tools', '.te-tabs', '.te-layout', '#te-plan', '#te-preview', '#map', '.site-footer'];
    return sels.map((s) => {
      const el = document.querySelector(s);
      if (!el) return [s, null];
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return [s, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), font: cs.fontFamily, size: cs.fontSize, color: cs.color, bg: cs.backgroundColor, display: cs.display }];
    });
  });
}

/** The trip page's frame: where its parts are and how they are drawn. */
async function tripFrame(page: Page): Promise<unknown> {
  // Settled first: the header's last control and the fonts are in, so a difference is the page's, not the clock's.
  await expect(page.locator('#trip-cover-edit')).toBeVisible();
  await expect(page.locator('#map.leaflet-container .leaflet-marker-icon.custom-marker')).toHaveCount(5); // the lazy map, with its styles
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const sels = ['.trip-header', '#trip-title', '.trip-actions', '#view-overview', '#overview-cities', '#map', '.site-footer'];
    return sels.map((s) => {
      const el = document.querySelector(s);
      if (!el) return [s, null];
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return [s, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), font: cs.fontFamily, size: cs.fontSize, color: cs.color, bg: cs.backgroundColor, display: cs.display }];
    });
  });
}

test('opening the editor from the trip page does not check the session again', async ({ page }) => {
  const { sessionChecks, errors } = await openTrip(page);
  const before = sessionChecks();
  expect(before).toBeGreaterThan(0);
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });

  await page.locator('#trip-edit-link').click();
  await expect(page).toHaveURL(/trip-edit\.html\?tripId=11(#route)?$/);
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#trip-name-heading')).toHaveText(/Japan/);

  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1); // same document
  expect(sessionChecks()).toBe(before);
  await expect(page.locator('#trip-card')).toHaveCount(0);
  await expect(page).toHaveTitle(/Edit trip/);
  expect(errors).toEqual([]);
});

test('the editor reached this way looks and lays out like the one opened directly', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTrip(page);
  await page.locator('#trip-edit-link').click();
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#te-view')).not.toBeEmpty();
  const viaHandoff = await frame(page);

  await page.goto('trip-edit.html?tripId=11'); // a full load of the same address
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#te-view')).not.toBeEmpty();
  expect(viaHandoff).toEqual(await frame(page));
});

test('Back and Forward between the two pages swap in the same document, with no new session check', async ({ page }) => {
  const { sessionChecks, errors } = await openTrip(page);
  const before = sessionChecks();
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
  await page.locator('#trip-edit-link').click();
  await expect(page.locator('#te-workspace')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/trip\.html\?tripId=11/);
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  await expect(page.locator('#markers-ok, #map .leaflet-marker-icon.custom-marker')).toHaveCount(5);
  await expect(page.locator('#te-workspace')).toHaveCount(0);

  await page.goForward();
  await expect(page).toHaveURL(/trip-edit\.html\?tripId=11/);
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#te-view')).not.toBeEmpty();

  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(sessionChecks()).toBe(before);
  expect(errors).toEqual([]);
});

test('"View trip" in the editor opens the trip page in the same document, and it looks like a direct load', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { sessionChecks, errors } = await openTrip(page);
  const before = sessionChecks();
  await page.locator('#trip-edit-link').click();
  await expect(page.locator('#te-view-link')).toBeVisible();
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
  await page.locator('#te-view-link').click();
  await expect(page).toHaveURL(/trip\.html\?tripId=11/);
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(sessionChecks()).toBe(before);
  const viaHandoff = await tripFrame(page);
  const titleViaHandoff = await page.title();

  await page.goto('trip.html?tripId=11'); // a full load of the same address
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  const direct = (await tripFrame(page)) as Array<[string, unknown]>;
  (viaHandoff as Array<[string, unknown]>).forEach(([sel, box], i) => { expect(box, sel).toEqual(direct[i]![1]); });
  expect(titleViaHandoff).toBe(await page.title());
  expect(errors).toEqual([]);
});

test('opening the editor directly, "View trip" still reaches the trip page without a second check', async ({ page }) => {
  let checks = 0;
  page.on('request', (r) => { if (r.url().includes('/3p-cookies/step1.html')) checks += 1; });
  await mockKeycloakLoggedIn(page);
  await mockApi(page);
  await stubMapThirdParty(page);
  await routeOwnerTrip(page, japanTrip());
  await page.goto('trip-edit.html?tripId=11');
  await expect(page.locator('#te-view-link')).toBeVisible();
  await expect(page.locator('html[data-handoff="ready"]')).toHaveCount(1);
  const before = checks;
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
  await page.locator('#te-view-link').click();
  await expect(page).toHaveURL(/trip\.html\?tripId=11/);
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(checks).toBe(before);
});

test('if the editor page cannot be fetched, the link is the normal navigation', async ({ page }) => {
  await openTrip(page);
  await page.route(/trip-edit\.html$/, (route) => (route.request().resourceType() === 'fetch' ? route.abort() : route.fallback()));
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
  await page.locator('#trip-edit-link').click();
  await expect(page).toHaveURL(/trip-edit\.html\?tripId=11/);
  await expect(page.locator('#te-workspace')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBeUndefined(); // a real load
});

test('a click with a modifier key still opens the editor the browser way (new tab)', async ({ page, context }) => {
  await openTrip(page);
  const popup = context.waitForEvent('page');
  await page.locator('#trip-edit-link').click({ modifiers: ['Control'] });
  const tab = await popup;
  await expect(tab).toHaveURL(/trip-edit\.html\?tripId=11/);
  await expect(page).toHaveURL(/trip\.html/);
});

/** The dashboard's frame, and the top bar (drawn from the address, inside its shadow root). */
async function dashboardFrame(page: Page): Promise<unknown> {
  await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const sels = ['#dashboard-greeting', '.dashboard-actions', '#trips-grid', '.site-footer'];
    const boxes = sels.map((s) => {
      const el = document.querySelector(s);
      if (!el) return [s, null];
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return [s, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), font: cs.fontFamily, color: cs.color, bg: cs.backgroundColor }];
    });
    const nav = document.querySelector('travel-nav')?.shadowRoot?.querySelector('.top-nav')?.innerHTML ?? null;
    return { boxes, nav };
  });
}

test('trips <-> trip <-> editor <-> dashboard in one document: one session check, the dashboard and the top bar as on a direct load', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let checks = 0;
  page.on('request', (r) => { if (r.url().includes('/3p-cookies/step1.html')) checks += 1; });
  // The trip that starts soonest is drawn in the "Upcoming" card; a nearer one keeps the Japan card in the grid.
  const soon = trip({ id: 90, name: 'Banner', start_date: isoFromToday(1), end_date: isoFromToday(2) }, []);
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [soon, japanTrip()] });
  await stubMapThirdParty(page);
  await routeOwnerTrip(page, japanTrip());
  await page.goto('dashboard.html');
  await expect(page.locator('html[data-handoff="ready"]')).toHaveCount(1);
  const direct = await dashboardFrame(page);
  const before = checks;
  expect(before).toBeGreaterThan(0);
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });

  await page.locator('#trips-grid .trip-card a[href*="tripId=11"]').first().click();
  await expect(page).toHaveURL(/trip\.html\?tripId=11/);
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  const kept = () => page.evaluate(() => (window as unknown as { __kept?: number }).__kept);
  expect(await kept(), 'dashboard -> trip').toBe(1);
  await page.locator('#trip-edit-link').click();
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('.te-back')).toBeVisible();
  expect(await kept(), 'trip -> editor').toBe(1);
  await page.locator('.te-back').click();
  await expect(page).toHaveURL(/dashboard\.html/);
  await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').first()).toBeVisible();
  expect(await kept(), 'editor -> dashboard').toBe(1);

  expect(await dashboardFrame(page)).toEqual(direct);
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(checks).toBe(before);

  await page.goBack(); // editor again, no reload
  await expect(page.locator('#te-workspace')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  expect(errors).toEqual([]);
});

test('creating a trip on the dashboard opens its editor in the same document, with no new session check', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let checks = 0;
  page.on('request', (r) => { if (r.url().includes('/3p-cookies/step1.html')) checks += 1; });
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [] });
  await stubMapThirdParty(page);
  await routeOwnerTrip(page, { ...japanTrip(), id: 99 });
  await page.goto('dashboard.html');
  await expect(page.locator('html[data-handoff="ready"]')).toHaveCount(1);
  const before = checks;
  expect(before).toBeGreaterThan(0);
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });

  // With no trips the dashboard shows one action ("Create your first trip") and keeps the header button hidden.
  await page.getByRole('button', { name: /^create your first trip$/i }).click();
  await expect(page.locator('#create-trip-overlay')).toBeVisible();
  await page.locator('#trip-name').fill('Brand new');
  await page.locator('#create-trip-form [type="submit"]').click();
  await expect(page).toHaveURL(/trip-edit\.html\?tripId=99/);
  await expect(page.locator('#te-workspace')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept), 'dashboard -> editor').toBe(1);
  expect(checks).toBe(before);
  expect(await page.locator('#create-trip-overlay').count()).toBe(0); // the dashboard's dialog went with it
  expect(errors).toEqual([]);
});
