import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockSessionIdp } from './fixtures/mockSessionIdp';
import { mockTrip } from './fixtures/mockTrip';
import { routeTripList } from './fixtures/mockTripView';

/**
 * WP-01 (mobile UX phase 2, D-01, D-02, D-11): a useful and stable load, on the phone projects.
 *
 *  - The dashboard and the trip page paint their placeholders from the HTML alone: with every script blocked the
 *    placeholders are on screen at the first contentful paint (the "skeleton at FCP" criterion), static and square.
 *  - The first placeholder card has the height of the first real card, and the room of the "Upcoming" card is held
 *    (and released from the second visit on when the last list had none).
 *  - "Checking sign-in" and "taking longer than usual" are status chips out of the flow: they appear above the
 *    bottom bar without moving the page, and they never both show (nothing repeated on screen).
 *
 * The layout-shift numbers themselves (3G + 4x CPU, slow 4G) are in perf-cls-signed-in.spec.ts (the `perf` project).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-stable-load --project=mobile --project=mobile-android
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: 'pnk_session-user-1', value: '1', domain: 'localhost', path: '/' }]);
});

/** No script of the app runs: what is on screen is what the HTML and the stylesheets alone paint. */
async function withoutScripts(page: Page): Promise<void> {
  await page.route(/\.js(\?.*)?$/, (route) => route.abort());
}

async function firstContentfulPaint(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length), { timeout: 15_000 })
    .toBe(1);
}

test.describe('placeholders at the first paint, with no script', () => {
  test('dashboard: two static square cards and the room of the Upcoming card are on screen at FCP', async ({ page }) => {
    await withoutScripts(page);
    await page.goto('dashboard.html', { waitUntil: 'domcontentloaded' });
    await firstContentfulPaint(page);

    await expect(page.locator('body')).not.toHaveClass(/\bready\b/); // the page module never ran
    const cards = page.locator('#trips-grid .trip-card--skeleton');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toBeVisible();
    await expect(page.locator('#today-widget .skeleton-today')).toBeVisible();

    // The first placeholder is as tall as the first real card (measured at 390 px with the mocks: 209 px on a phone, 88 px
    // cover, description, dates and counts, no action row since V4-02; 249 px from 481 px).
    const box = (await cards.first().boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(box.height).toBeGreaterThanOrEqual(width <= 480 ? 209 : 249);

    // Static and square: nothing animates, no rounded corner.
    const styles = await page.locator('.skeleton').evaluateAll((els) =>
      els.map((el) => {
        const cs = getComputedStyle(el);
        return { animation: cs.animationName, transition: cs.transitionProperty, radius: cs.borderTopLeftRadius };
      }),
    );
    expect(styles.length).toBeGreaterThan(4);
    for (const s of styles) {
      expect(s.animation).toBe('none');
      expect(parseFloat(s.radius)).toBe(0);
    }
    // Decorative: nothing for a screen reader to read in them.
    await expect(cards.first()).toHaveAttribute('aria-hidden', 'true');
  });

  test('dashboard: the room for the Upcoming card is not held when the last list in this browser had none', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('travelmap.dash.today', '0'));
    await withoutScripts(page);
    await page.goto('dashboard.html', { waitUntil: 'domcontentloaded' });
    await firstContentfulPaint(page);
    await expect(page.locator('#trips-grid .trip-card--skeleton')).toHaveCount(2);
    await expect(page.locator('#today-widget .skeleton-today')).toBeHidden();
  });

  test('trip page: the skeleton is on screen at FCP, with the title as a word, static and square', async ({ page }) => {
    await withoutScripts(page);
    await page.goto('trip.html?tripId=11', { waitUntil: 'domcontentloaded' });
    await firstContentfulPaint(page);
    await expect(page.locator('body')).not.toHaveClass(/\bready\b/);
    await expect(page.locator('#trip-skeleton')).toBeVisible();
    await expect(page.locator('#trip-title')).toHaveText(/Loading trip/);
    const styles = await page.locator('#trip-skeleton .skeleton').evaluateAll((els) =>
      els.map((el) => ({ animation: getComputedStyle(el).animationName, radius: getComputedStyle(el).borderTopLeftRadius })),
    );
    expect(styles.length).toBeGreaterThan(0);
    for (const s of styles) {
      expect(s.animation).toBe('none');
      expect(parseFloat(s.radius)).toBe(0);
    }
  });
});

test.describe('status chips: above the bottom bar, out of the flow, never repeated', () => {
  test('dashboard, slow sign-in check: "Checking sign-in" shows above the bottom bar and moves nothing', async ({ page, context }) => {
    await mockSessionIdp(context, { alive: true, authLatencyMs: 2000 });
    await mockApi(page, { trips: [mockTrip] });
    await page.goto('dashboard.html', { waitUntil: 'commit' });

    const card = page.locator('.page-card');
    await expect(card).toBeVisible();
    const before = (await card.boundingBox())!;
    const chip = page.locator('#auth-pending');
    await expect(chip).toBeVisible({ timeout: 5_000 });

    const after = (await card.boundingBox())!;
    expect(after.y).toBe(before.y); // the page did not move down for the line
    const placeholders = page.locator('#trips-grid .trip-card--skeleton');
    await expect(placeholders.first()).toBeVisible();

    await expectAboveBottomBar(page, chip);

    await expect(chip).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(mockTrip.name).first()).toBeVisible();
  });

  test('dashboard, trips still loading after 8 s: one "taking longer than usual" notice with Try again, and no second line', async ({ page, context }) => {
    // The list answers after the 8 s budget: the notice (8 s after the page started) has its window.
    await mockSessionIdp(context, { alive: true });
    await mockApi(page, { trips: [mockTrip] });
    await routeTripList(page, [mockTrip], { delayMs: 9500 });
    await page.goto('dashboard.html', { waitUntil: 'commit' });

    const card = page.locator('.page-card');
    await expect(card).toBeVisible();
    const before = (await card.boundingBox())!;
    const notice = page.locator('#trips-slow');
    await expect(notice).toBeVisible({ timeout: 10_000 });
    // D-12 (WP-05): the dashboard's single status region says it; the notice itself is not a live region.
    await expect(notice).not.toHaveAttribute('role', /.*/);
    await expect(page.locator('#trips-status')).toContainText('taking longer than usual');

    expect((await card.boundingBox())!.y).toBe(before.y);
    await expect(page.locator('#auth-pending')).toBeHidden(); // the notice says it; the sign-in line steps aside
    const retry = notice.getByRole('button', { name: 'Try again' });
    expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectAboveBottomBar(page, notice);
    await expect(page.locator('#trips-grid .trip-card--skeleton').first()).toBeVisible();

    await expect(page.getByText(mockTrip.name).first()).toBeVisible({ timeout: 15_000 });
    await expect(notice).toHaveCount(0);
    await expect(page.locator('#trips-grid .trip-card--skeleton')).toHaveCount(0);
  });

  test('trip page, slow sign-in check: the line does not push the card down or back', async ({ page, context }) => {
    await mockSessionIdp(context, { alive: true, authLatencyMs: 2000 });
    await mockApi(page, { trips: [mockTrip] });
    await page.goto('trip.html?tripId=1', { waitUntil: 'commit' });

    const card = page.locator('#trip-card');
    await expect(card).toBeVisible();
    const before = (await card.boundingBox())!;
    const chip = page.locator('#auth-pending');
    await expect(chip).toBeVisible({ timeout: 5_000 });
    expect((await card.boundingBox())!.y).toBe(before.y);
    await expectAboveBottomBar(page, chip);
    await expect(chip).toHaveCount(0, { timeout: 15_000 });
  });
});

/** The chip sits inside the viewport and ends above the top edge of the fixed bottom bar (nothing repeated or covered). */
async function expectAboveBottomBar(page: Page, chip: ReturnType<Page['locator']>): Promise<void> {
  const nav = await page.locator('bottom-nav').boundingBox();
  const box = (await chip.boundingBox())!;
  const viewportHeight = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual((nav?.y ?? viewportHeight) + 0.5);
}
