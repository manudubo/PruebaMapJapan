import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockSessionIdp } from './fixtures/mockSessionIdp';
import { mockTrip } from './fixtures/mockTrip';

/**
 * @qa-noauth: the "Checking sign-in..." notice (docs/design/SESSION-MANAGEMENT.md section 8).
 * Every page load re-establishes the session, so the notice used to flash on every navigation.
 * Now it appears only when the check takes longer than AUTH_PENDING_DELAY_MS (700 ms): a fast IdP
 * shows nothing at all, a slow one shows it after the threshold and the page then resolves.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test session-checking-notice --project=chromium
 */

const HINT_KEY = 'travelmap.auth.hint';
const PENDING_SEEN_KEY = 'e2e.pendingSeen';

test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: 'pnk_session-user-1', value: '1', domain: 'localhost', path: '/' }]);
});

/** Records, in sessionStorage, every time a #auth-pending element enters any document of the tab. */
const recordPendingNotice = (page: Page) =>
  page.addInitScript((key) => {
    let present = false;
    new MutationObserver(() => {
      const now = document.getElementById('auth-pending') !== null;
      if (now && !present) sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key) ?? 0) + 1));
      present = now;
    }).observe(document, { childList: true, subtree: true });
  }, PENDING_SEEN_KEY);

const noticesSeen = (page: Page) => page.evaluate((k) => Number(sessionStorage.getItem(k) ?? 0), PENDING_SEEN_KEY);

const withHint = (page: Page) =>
  page.addInitScript((k) => {
    if (sessionStorage.getItem('e2e.hintSeeded')) return;
    sessionStorage.setItem('e2e.hintSeeded', '1');
    localStorage.setItem(k, String(Date.now()));
  }, HINT_KEY);

test.describe('@qa-noauth checking-session notice', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('dashboard, fast IdP: signed in and the notice never appeared', async ({ page, context }) => {
    await mockSessionIdp(context, { alive: true, authLatencyMs: 150 });
    await mockApi(page, { trips: [mockTrip] });
    await recordPendingNotice(page);
    await page.goto('dashboard.html');
    await expect(page.locator('travel-nav').getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(mockTrip.name).first()).toBeVisible();
    expect(await noticesSeen(page)).toBe(0);
  });

  test('dashboard, slow IdP: the notice appears after the threshold and then the page resolves', async ({ page, context }) => {
    await mockSessionIdp(context, { alive: true, authLatencyMs: 2000 });
    await mockApi(page, { trips: [mockTrip] });
    await recordPendingNotice(page);
    const started = Date.now();
    // 'commit': the hidden check-sso iframe delays the window load event by the IdP latency.
    await page.goto('dashboard.html', { waitUntil: 'commit' });
    const notice = page.locator('#auth-pending');
    await expect(notice).toBeVisible({ timeout: 5_000 });
    const shownAfter = Date.now() - started;
    expect(shownAfter).toBeGreaterThanOrEqual(600); // never before the threshold (navigation time included)
    await expect(page.locator('travel-nav').getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 15_000 });
    await expect(notice).toHaveCount(0);
    await expect(page.getByText(mockTrip.name).first()).toBeVisible();
    expect(await noticesSeen(page)).toBe(1);
  });

  test('trip detail, fast IdP: no notice; slow IdP: notice, then the trip', async ({ page, context }) => {
    const idp = await mockSessionIdp(context, { alive: true, authLatencyMs: 150 });
    await mockApi(page, { trips: [mockTrip] });
    await recordPendingNotice(page);
    await page.goto('trip.html?tripId=1');
    await expect(page.locator('travel-nav').getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 15_000 });
    expect(await noticesSeen(page)).toBe(0);

    idp.authLatencyMs = 2000;
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('#auth-pending')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('travel-nav').getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#auth-pending')).toHaveCount(0);
    expect(await noticesSeen(page)).toBe(1);
  });

  test('returning user (hint) on a slow IdP sees trip placeholders at once, never account data before the answer', async ({ page, context }) => {
    await mockSessionIdp(context, { alive: true, authLatencyMs: 2000 });
    let tripRequests = 0;
    await mockApi(page, { trips: [mockTrip] });
    page.on('request', (r) => { if (/\/api\/trips/.test(r.url())) tripRequests++; });
    await withHint(page);
    await page.goto('dashboard.html', { waitUntil: 'commit' });
    await expect(page.locator('#trips-grid .trip-card--skeleton').first()).toBeVisible({ timeout: 1_500 });
    expect(tripRequests).toBe(0);
    await expect(page.getByText(mockTrip.name).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#trips-grid .trip-card--skeleton')).toHaveCount(0);
  });

  test('signed-out visitor with a stale hint on a slow IdP: placeholders vanish, sign-in prompt, no loop', async ({ page, context }) => {
    const idp = await mockSessionIdp(context, { alive: false, authLatencyMs: 900 });
    await mockApi(page, { trips: [] });
    await withHint(page);
    await page.goto('dashboard.html');
    await expect(page.locator('#dashboard-login-prompt')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#trips-grid .trip-card--skeleton')).toHaveCount(0);
    await expect(page.locator('#auth-pending')).toHaveCount(0);
    expect(idp.navigations).toEqual(['auth?prompt=none']);
  });
});
