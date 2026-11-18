import { test, expect, type Page, type Request } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockSessionIdp } from './fixtures/mockSessionIdp';

/**
 * @qa-noauth: load-time session recovery (docs/design/SESSION-MANAGEMENT.md, G7). A browser that
 * blocks third-party cookies/iframes answers "anonymous" to the hidden check-sso iframe although
 * the Keycloak session is alive; with the recent-session hint the app asks once, top-level, with
 * prompt=none. Against the stateful fake IdP (fixtures/mockSessionIdp.ts, `silentCheckBlind`).
 *
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 \
 *   VITE_KEYCLOAK_REALM=japan-trip VITE_KEYCLOAK_CLIENT_ID=japan-trip-frontend npm run build
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test session-recovery --project=chromium
 */

const HINT_KEY = 'travelmap.auth.hint';
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: '390px phone', width: 390, height: 844 },
];

const isAuthorizeNavigation = (r: Request) =>
  r.isNavigationRequest() && r.frame() === r.frame().page().mainFrame() && r.url().includes('/protocol/openid-connect/auth');

// The fake user's id: a returning user already has the per-device passkey campaign cookie, so the
// dashboard does not send them to Keycloak's passkey enrolment.
test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: 'pnk_session-user-1', value: '1', domain: 'localhost', path: '/' }]);
});

/** "This browser had a signed-in session lately", seeded once so the app is the one to clear it. */
const withHint = (page: Page) =>
  page.addInitScript((k) => {
    if (sessionStorage.getItem('e2e.hintSeeded')) return;
    sessionStorage.setItem('e2e.hintSeeded', '1');
    localStorage.setItem(k, String(Date.now()));
  }, HINT_KEY);

const hintOf = (page: Page) => page.evaluate((k) => localStorage.getItem(k), HINT_KEY);

/**
 * Where the signed-in / signed-out state shows depends on the layout (WP-18, no duplicated controls):
 * phones carry it once, in the fixed bottom bar (Account / Sign in) and keep Sign out on the account
 * page; the desktop top bar keeps Sign in and Sign out.
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 640;
const signedInMarker = (page: Page) =>
  isPhone(page)
    ? page.locator('bottom-nav').getByRole('link', { name: 'Account' })
    : page.locator('travel-nav').getByRole('button', { name: 'Sign out' });
const signInControl = (page: Page) =>
  isPhone(page)
    ? page.locator('bottom-nav').getByRole('button', { name: 'Sign in' })
    : page.locator('travel-nav').getByRole('button', { name: 'Sign in' });
const signOutNow = async (page: Page, idp: { navigations: string[] }) => {
  if (isPhone(page)) {
    // A new document: the blind iframe makes it ask once more (prompt=none) before it is signed in.
    // Wait for that round trip to finish, otherwise the click lands on a page that is being replaced.
    const before = idp.navigations.length;
    await page.goto('profile.html');
    await expect.poll(() => idp.navigations.length).toBe(before + 1);
    await expect(signedInMarker(page)).toBeVisible({ timeout: 15_000 });
    await page.locator('#btn-logout').click();
  } else {
    await page.locator('travel-nav').getByRole('button', { name: 'Sign out' }).click();
  }
};

for (const viewport of VIEWPORTS) {
  test.describe(`@qa-noauth load-time recovery, ${viewport.name}`, () => {
    test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: viewport.width, height: viewport.height } });

    test('iframe blocked, session alive: one prompt=none and the user ends signed in on the page they opened', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: true, silentCheckBlind: true, webkitNeedsServer: true });
      await mockApi(page, { trips: [] });
      await withHint(page);

      await page.goto('dashboard.html?recovered=1');
      await expect(signedInMarker(page)).toBeVisible({ timeout: 15_000 });
      // return-to preserved: the registered page was only the redirect URI
      await expect(page).toHaveURL(/\/PruebaMapJapan\/dashboard\.html\?recovered=1(#.*)?$/);
      await expect.poll(() => idp.navigations).toEqual(['auth?prompt=none']); // one extra redirect, nothing else
      await expect(page.locator('#session-ended-notice')).toHaveCount(0);
      await expect(page.locator('#mock-kc')).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      // A successful recovery clears the attempt marker (PR #66, docs/audits/mobile-session-passkey-2026-10-19.md),
      // so a reload in the same tab recovers again and the user stays signed in: one prompt=none per
      // document, never a loop (the marker is set again before each attempt).
      await page.reload();
      await expect(signedInMarker(page)).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/PruebaMapJapan\/dashboard\.html\?recovered=1(#.*)?$/);
      await expect.poll(() => idp.navigations).toEqual(['auth?prompt=none', 'auth?prompt=none']);
    });

    test('hint but the session is dead: one attempt, then anonymous without error and without a loop', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: false });
      const authorizations: string[] = [];
      page.on('request', (r) => { if (isAuthorizeNavigation(r)) authorizations.push(r.url()); });
      await mockApi(page, { trips: [] });
      await withHint(page);

      await page.goto('dashboard.html');
      await expect(page.locator('#dashboard-login-prompt')).toBeVisible({ timeout: 15_000 });
      await expect(signInControl(page)).toBeVisible();
      expect(new URL(page.url()).pathname).toBe('/PruebaMapJapan/dashboard.html');
      expect(page.url()).not.toContain('error=');
      await expect(page.locator('#session-ended-notice')).toHaveCount(0);
      await expect(page.locator('#auth-unavailable')).toBeHidden();
      expect(await hintOf(page)).toBeNull(); // learned: no session

      await page.reload();
      await expect(page.locator('#dashboard-login-prompt')).toBeVisible();
      await page.goto('profile.html');
      await expect(page.locator('travel-nav')).toBeVisible();
      expect(authorizations.length).toBeLessThanOrEqual(1);
      expect(idp.navigations).toEqual(['auth?prompt=none']);
    });

    test('the attempt marker alone stops the loop: even with the hint back, the same tab does not ask twice', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: false });
      await mockApi(page, { trips: [] });
      await withHint(page);
      await page.goto('dashboard.html');
      await expect(page.locator('#dashboard-login-prompt')).toBeVisible({ timeout: 15_000 });

      await page.evaluate((k) => localStorage.setItem(k, String(Date.now())), HINT_KEY); // e.g. another tab signed in
      await page.reload();
      await expect(page.locator('#dashboard-login-prompt')).toBeVisible();
      expect(idp.navigations).toEqual(['auth?prompt=none']);
    });

    test('no hint: no recovery, the anonymous visitor is not redirected', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: true, silentCheckBlind: true, webkitNeedsServer: true });
      await mockApi(page, { trips: [] });
      await page.goto('dashboard.html');
      await expect(page.locator('#dashboard-login-prompt')).toBeVisible({ timeout: 15_000 });
      expect(idp.navigations).toEqual([]);
    });

    test('a public demo page never recovers, even with the hint', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: true, silentCheckBlind: true, webkitNeedsServer: true });
      await withHint(page);
      await page.goto('tokyo.html');
      await expect(page.locator('#map')).toBeVisible();
      await expect(page.locator('travel-nav')).toBeVisible(); // app bootstrap done (networkidle never settles with live tiles)
      expect(idp.navigations).toEqual([]);
      expect(new URL(page.url()).pathname).toBe('/PruebaMapJapan/tokyo.html');
    });

    test('Sign out then reload: no recovery, the user stays signed out', async ({ page, context }) => {
      const idp = await mockSessionIdp(context, { alive: true, silentCheckBlind: true, webkitNeedsServer: true });
      await mockApi(page, { trips: [] });
      await withHint(page);
      await page.goto('dashboard.html');
      await expect(signedInMarker(page)).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => idp.navigations).toEqual(['auth?prompt=none']);

      // phones sign out from the account page, the desktop from the top bar
      await signOutNow(page, idp);
      await page.waitForURL(/\/PruebaMapJapan\/index\.html/);
      expect(idp.alive).toBe(false);
      await expect(signInControl(page)).toBeVisible();

      // If some other tab put the hint back, the recovery marker no longer blocks (it is cleared after
      // a successful recovery, PR #66): the reload makes at most ONE prompt=none probe, Keycloak has no
      // session any more (login_required), and the user stays signed out without a loop.
      await page.evaluate((k) => localStorage.setItem(k, String(Date.now())), HINT_KEY);
      await page.reload();
      await expect(signInControl(page)).toBeVisible();
      expect(idp.alive).toBe(false);
      // The signed-out page is drawn BEFORE the probe is sent, so wait for it (WebKit is slower
      // here than Chromium) and then make sure nothing more follows.
      // phones load the account page first, which asks once more before the sign out
      const probe = 'auth?prompt=none';
      const expected = isPhone(page) ? [probe, probe, 'logout', probe] : [probe, 'logout', probe];
      await expect.poll(() => idp.navigations).toEqual(expected);
      await expect(signInControl(page)).toBeVisible();
      expect(idp.navigations).toHaveLength(expected.length);
      await expect.poll(() => hintOf(page)).toBeNull(); // the probe learned there is no session
    });
  });
}
