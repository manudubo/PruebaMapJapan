import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { japanTrip, routeOwnerTrip } from './fixtures/mockTripView';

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
test.use({ storageState: { cookies: [], origins: [] } });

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

test('opening the editor from the trip page does not check the session again', async ({ page }) => {
  const { sessionChecks, errors } = await openTrip(page);
  const before = sessionChecks();
  expect(before).toBeGreaterThan(0);
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });

  await page.locator('#trip-edit-link').click();
  await expect(page).toHaveURL(/trip-edit\.html\?tripId=11$/);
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

test('Back from the editor opened this way shows the trip page again', async ({ page }) => {
  await openTrip(page);
  await page.locator('#trip-edit-link').click();
  await expect(page.locator('#te-workspace')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/trip\.html\?tripId=11/);
  await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
  await expect(page.locator('#te-workspace')).toHaveCount(0);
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
