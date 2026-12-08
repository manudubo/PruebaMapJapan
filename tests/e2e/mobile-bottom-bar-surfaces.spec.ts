import { test, expect, type Page } from '@playwright/test';
import { mobileTrip } from './fixtures/mobileScreens';
import { activityRow } from './fixtures/apiRows';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore } from './fixtures/mockTripStore';
import { phoneViewport } from './fixtures/mobile';

/**
 * WP-04, surfaces that collide with the fixed bottom bar (D-05, D-08, F10):
 *   - the row "More" menu is fully above the bottom bar when the button is low on the screen, and Delete is 8px
 *     from Move down
 *   - the undo bar pauses while the user is on it (focus, touch), lasts 8 s (10 s for a city) and has no "Dismiss"
 *   - deleting a city is one tap, no dialog, and its undo bar is on screen
 * Positions are measured, never slept for: gates, expect.poll and Playwright's fake clock.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-bottom-bar-surfaces --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

/** Third-party hosts are not part of what is tested (same as fixtures/mobileScreens.ts). */
async function blockExternal(page: Page): Promise<void> {
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)(?!tile\.openstreetmap\.org)/, (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.request().url())) return r.abort();
    return r.fallback();
  });
}

/** The Tokyo day with 14 places, so the page scrolls far enough to put any row's More button low on the screen. */
function longTrip() {
  const trip = mobileTrip();
  const day = trip.destinations[0]!.days[0]!;
  const extra = Array.from({ length: 11 }, (_, i) => activityRow({ id: 50 + i, day_id: 31, name: `Place ${i + 4}`, lat: 35.68, lng: 139.76, order_index: 3 + i }));
  day.activities.push(...extra);
  return trip;
}

async function open(page: Page, hash: string, size: { width: number; height: number }, clock = false) {
  await page.setViewportSize(size);
  if (clock) await page.clock.install();
  await blockExternal(page);
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  const store = await mockTripStore(page, { trips: [longTrip()] });
  await page.goto(`trip-edit.html?tripId=1${hash}`);
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#te-view')).not.toBeEmpty();
  // Time stands still from here: the undo window only moves with page.clock.runFor.
  if (clock) await page.clock.pauseAt(Date.now() + 1000);
  return store;
}

/** Top edge of whatever covers the bottom of the page (the bottom bar), measured. */
const barTop = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector('bottom-nav');
  const r = bar?.getBoundingClientRect();
  return r && r.height > 0 ? r.top : window.innerHeight;
});

const SIZES = [
  { name: '390x844', width: 390, height: 844 },
  { name: '360x740', width: 360, height: 740 },
];

test.describe('More menu above the bottom bar', () => {
  for (const size of SIZES) {
    test(`${size.name}: with More low on the screen every item is above the bar and Delete is 8px from Move down`, async ({ page }, testInfo) => {
      await open(page, '#city/11', size);
      const rows = page.locator('.te-act');
      await expect(rows).toHaveCount(14);
      const row = rows.nth(5);
      const more = row.locator('[data-role="more"]');
      // Put More where the research measured the defect: 204px above the bottom edge (y=640 of 844).
      const target = size.height - 204;
      await more.evaluate((el, y) => window.scrollBy(0, el.getBoundingClientRect().top - y), target);
      await expect.poll(async () => Math.round((await more.boundingBox())!.y)).toBe(target);
      await more.tap();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      const top = await barTop(page);
      expect(top).toBeLessThan(size.height); // there is a bottom bar to collide with
      const roles = ['move-day', 'up', 'down', 'delete'];
      // The page scrolls to bring the menu up: wait for the last item to settle above the bar.
      await expect.poll(async () => { const b = (await row.locator('[data-role="delete"]').boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(top);
      const box: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const r of roles) box[r] = (await row.locator(`[data-role="${r}"]`).boundingBox())!;
      for (const r of roles) {
        expect(box[r]!.y, `${r} top`).toBeGreaterThanOrEqual(0);
        expect(box[r]!.y + box[r]!.height, `${r} bottom above the bar`).toBeLessThanOrEqual(top);
        expect(box[r]!.height, `${r} tap target`).toBeGreaterThanOrEqual(44);
        expect(box[r]!.x + box[r]!.width, `${r} inside the width`).toBeLessThanOrEqual(size.width);
      }
      const gap = box.delete!.y - (box.down!.y + box.down!.height);
      expect(gap, 'Delete is 8px from Move down').toBeGreaterThanOrEqual(8);
      // Visible means reachable: the centre of Delete hits Delete, not the bar.
      const hit = await row.locator('[data-role="delete"]').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return at === el || el.contains(at);
      });
      expect(hit).toBe(true);
      testInfo.annotations.push({ type: `menu-${size.name}`, description: `More y=${target}; items bottom=${Math.round(box.delete!.y + box.delete!.height)} bar top=${Math.round(top)}; Delete-Move down gap=${Math.round(gap)}px` });
    });
  }

  test('Escape, a press elsewhere and moving focus away still close the menu', async ({ page }) => {
    await open(page, '#city/11', SIZES[0]!);
    const row = page.locator('.te-act').nth(5);
    const more = row.locator('[data-role="more"]');
    await more.tap();
    await expect(row.locator('[data-role="up"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(row.locator('[data-role="up"]')).toBeHidden();
    await expect(more).toBeFocused();
    await more.tap();
    await page.locator('#te-view .te-h2').first().tap();
    await expect(row.locator('[data-role="up"]')).toBeHidden();
  });
});

test.describe('undo bar', () => {
  async function deletePlace(page: Page) {
    const row = page.locator('.te-act').nth(1);
    await row.locator('[data-role="more"]').tap();
    await row.locator('[data-role="delete"]').tap();
    await expect(page.locator('#te-snackbar')).toBeVisible();
  }

  test('has Undo only (no Dismiss to hit by accident), 44px tall, above the bottom bar', async ({ page }) => {
    await open(page, '#city/11', SIZES[0]!);
    await deletePlace(page);
    await expect(page.locator('#snackbar-dismiss')).toHaveCount(0);
    await expect(page.locator('#te-snackbar button')).toHaveCount(1);
    const undo = (await page.locator('#undo-btn').boundingBox())!;
    expect(undo.height).toBeGreaterThanOrEqual(44);
    expect(undo.width).toBeGreaterThanOrEqual(44);
    const bar = (await page.locator('#te-snackbar').boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(await barTop(page));
    await expect(page.locator('#te-snackbar-msg')).toHaveAttribute('role', 'status'); // "Deleted ... Undo is available." stays announced
  });

  test('keyboard focus on the bar pauses it; leaving restarts a full 8 s window', async ({ page }) => {
    const store = await open(page, '#city/11', SIZES[0]!, true);
    await deletePlace(page);
    await page.clock.runFor(7000);
    await expect(page.locator('#te-snackbar')).toBeVisible(); // still open at 7 s: the window is at least 7 s
    await page.locator('#undo-btn').focus();
    await page.clock.runFor(60_000);
    await expect(page.locator('#te-snackbar')).toBeVisible();
    expect(store.writes('DELETE')).toEqual([]);
    await page.locator('#undo-btn').blur();
    await page.clock.runFor(7900);
    await expect(page.locator('#te-snackbar')).toBeVisible();
    await page.clock.runFor(200);
    await expect(page.locator('#te-snackbar')).toBeHidden();
    await expect.poll(() => store.writes('DELETE').length).toBe(1);
  });

  test('a finger on the bar pauses it; lifting restarts the window', async ({ page }) => {
    const store = await open(page, '#city/11', SIZES[0]!, true);
    await deletePlace(page);
    const msg = (await page.locator('#te-snackbar-msg').boundingBox())!;
    const x = msg.x + msg.width / 2;
    const y = msg.y + msg.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.clock.runFor(60_000);
    await expect(page.locator('#te-snackbar')).toBeVisible();
    expect(store.writes('DELETE')).toEqual([]);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.clock.runFor(7900);
    await expect(page.locator('#te-snackbar')).toBeVisible();
    await page.clock.runFor(200);
    await expect(page.locator('#te-snackbar')).toBeHidden();
  });
});

test.describe('deleting a city', () => {
  test('is one tap with no dialog, the undo bar is on screen, lasts 10 s and Undo brings it back', async ({ page }) => {
    const store = await open(page, '#route', SIZES[0]!, true);
    const rows = page.locator('#destinations-list > li');
    await expect(rows).toHaveCount(2);
    await rows.nth(1).locator('[data-role="more"]').tap();
    await rows.nth(1).locator('[data-role="delete"]').tap();
    await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    const bar = page.locator('#te-snackbar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Kyoto');
    const box = (await bar.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(await barTop(page));
    await page.clock.runFor(9500);
    await expect(bar).toBeVisible(); // 10 s, not 8
    expect(store.writes('DELETE')).toEqual([]);
    await page.locator('#undo-btn').tap();
    await expect(rows).toHaveCount(2);
    await expect(bar).toBeHidden();
  });

  test('without Undo the city is deleted once, after 10 s', async ({ page }) => {
    const store = await open(page, '#route', SIZES[0]!, true);
    await page.locator('#destinations-list > li').nth(1).locator('[data-role="more"]').tap();
    await page.locator('#destinations-list > li').nth(1).locator('[data-role="delete"]').tap();
    await expect(page.locator('#te-snackbar')).toBeVisible();
    await page.clock.runFor(10_500);
    await expect(page.locator('#te-snackbar')).toBeHidden();
    await expect.poll(() => store.writes('DELETE').length).toBe(1);
  });
});

test.describe('no horizontal overflow with the surfaces open', () => {
  for (const width of [320, 195]) {
    test(`${width}px: the menu and the undo bar stay inside the viewport`, async ({ page }, testInfo) => {
      await open(page, '#city/11', phoneViewport(width));
      const row = page.locator('.te-act').nth(1);
      await row.locator('[data-role="more"]').scrollIntoViewIfNeeded();
      await row.locator('[data-role="more"]').tap();
      const menu = (await row.locator('.te-act-extra').boundingBox())!;
      expect(menu.x).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width).toBeLessThanOrEqual(width);
      await row.locator('[data-role="delete"]').tap();
      await expect(page.locator('#te-snackbar')).toBeVisible();
      const bar = (await page.locator('#te-snackbar').boundingBox())!;
      expect(bar.x).toBeGreaterThanOrEqual(0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(width);
      const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
      testInfo.annotations.push({ type: `page-scrollWidth-${width}`, description: String(scrollW) });
      if (width >= 320) expect(scrollW).toBeLessThanOrEqual(width);
    });
  }
});
