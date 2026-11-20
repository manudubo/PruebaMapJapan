import { test, expect, type Page, type CDPSession } from '@playwright/test';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore, emptyTrip } from './fixtures/mockTripStore';
import { activityRow, dayRow, destinationRow } from './fixtures/apiRows';
import { phoneViewport, layoutQuiet, audit } from './fixtures/mobile';

/**
 * WP-14, reordering the places of a day on a phone (journey U53; docs/design/mobile-ux-v2/WP-14-reorder.md):
 *   - the handle is a bordered bar of 44 px, and it is the only part of a row that takes a finger for dragging
 *   - one drag of the handle moves a place five positions; near the edge of the screen the page scrolls under the finger
 *   - the Reorder mode: one-line rows with 44 px move up, move down and handle, Undo move, Done; five taps move a place five
 *   - the menu and its buttons stay (WCAG 2.5.7), reflow holds at 320 px and at 200 % zoom (195 px)
 *
 * Raw touches go over the Chromium DevTools protocol, so the drag tests run on Chromium only (as in mobile-touch.spec.ts).
 * Real iOS Safari is not provable here: docs/design/mobile-ux-v2/DEVICE-CHECKLIST.md has the drag row for a device.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-reorder --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

function placesTrip(n: number) {
  return {
    ...emptyTrip(), name: 'Reorder',
    destinations: [{
      ...destinationRow({ id: 11, trip_id: 1, city_name: 'Tokyo', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-26', lat: 35.6768, lng: 139.7638, zoom_level: 12, order_index: 0 }),
      hotel: null,
      days: [{
        ...dayRow({ id: 31, destination_id: 11, date: '2026-02-23', label: 'Day 2', color_hex: '#ff3b30', order_index: 0 }),
        activities: Array.from({ length: n }, (_, i) => activityRow({ id: 100 + i, day_id: 31, name: `Place ${i + 1}`, lat: 35.7 + i * 0.001, lng: 139.79, order_index: i })),
      }],
    }],
  };
}

async function open(page: Page, n: number, width = 390, height?: number): Promise<{ writes: () => string[][] }> {
  await page.setViewportSize(height ? { width, height } : phoneViewport(width));
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  const store = await mockTripStore(page, { trips: [placesTrip(n)] });
  await page.goto('trip-edit.html?tripId=1#city/11');
  await expect(page.locator('.te-act')).toHaveCount(n);
  await layoutQuiet(page, 300);
  return { writes: () => store.writes('POST').filter((c) => c.path.endsWith('/reorder')).map((c) => ((c.body as { ordered_ids: number[] }).ordered_ids).map(String)) };
}

const order = (page: Page): Promise<string[]> => page.locator('.te-act .te-act-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
const row = (page: Page, i: number) => page.locator('.te-act').nth(i);
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `Place ${i + 1}`);
const center = async (loc: ReturnType<typeof row>): Promise<{ x: number; y: number }> => {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

async function enterMode(page: Page): Promise<void> {
  await page.locator('#reorder-toggle').tap();
  await expect(page.locator('#activity-list')).toHaveClass(/is-reordering/);
  await expect(page.locator('#reorder-bar')).toBeVisible();
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x: number, y: number) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }] });

test.describe('the handle', () => {
  test('is a bordered bar of 44 px with a name that says how to use it, and only it blocks touch scrolling', async ({ page }) => {
    await open(page, 6);
    const grip = row(page, 1).locator('[data-role="grip"]');
    const box = (await grip.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(grip).toHaveAttribute('aria-label', /^Reorder Place 2\..*Space/);
    const style = await grip.evaluate((e) => { const s = getComputedStyle(e); return { border: s.borderTopWidth, touch: s.touchAction, radius: s.borderTopLeftRadius }; });
    expect(style.border).toBe('1px');
    expect(style.touch).toBe('none');
    expect(style.radius).toBe('0px');
    // nothing else of the row stops the page from scrolling under a finger
    const rest = await row(page, 1).evaluate((li) => [...li.querySelectorAll<HTMLElement>('.te-act-name, .te-num, .te-act-time')].map((e) => getComputedStyle(e).touchAction));
    for (const t of rest) expect(t).not.toBe('none');
  });

  test('a swipe that starts on the name of a place scrolls the page; it does not drag the place', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await open(page, 14, 390, 700);
    const before = await order(page);
    const cdp = await page.context().newCDPSession(page);
    const from = await center(row(page, 2).locator('.te-act-time'));
    await touch(cdp, 'touchStart', from.x, from.y + 200);
    for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', from.x, from.y + 200 - i * 40);
    await touch(cdp, 'touchEnd', from.x, from.y);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    expect(await order(page)).toEqual(before);
  });

  test('one drag of the handle moves a place five positions (1 gesture, no mode)', async ({ page, browserName }, testInfo) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    const probe = await open(page, 8, 390, 1500); // every row on screen: raw touches cannot scroll
    const cdp = await page.context().newCDPSession(page);
    const g = await center(row(page, 0).locator('[data-role="grip"]'));
    const target = (await row(page, 5).boundingBox())!;
    await touch(cdp, 'touchStart', g.x, g.y);
    for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', g.x, g.y + ((target.y + target.height - 4 - g.y) * i) / 8);
    await touch(cdp, 'touchEnd', g.x, g.y);
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 4', 'Place 5', 'Place 6', 'Place 1', 'Place 7', 'Place 8']);
    testInfo.annotations.push({ type: 'taps-for-5-positions', description: 'drag: 1 gesture (measured, Chromium touch events); buttons outside the mode: 10 taps (measured by the other specs); in the mode: 5 taps + 1 to enter + 1 for Done (measured below)' });
    await expect.poll(() => probe.writes().length).toBeGreaterThan(0);
    expect(probe.writes().at(-1)).toEqual(['101', '102', '103', '104', '105', '100', '106', '107']);
  });

  test('a touch that is cancelled (the browser took it for a scroll or a call came in) moves nothing', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await open(page, 8, 390, 1500);
    const cdp = await page.context().newCDPSession(page);
    const g = await center(row(page, 0).locator('[data-role="grip"]'));
    await touch(cdp, 'touchStart', g.x, g.y);
    for (let i = 1; i <= 4; i++) await touch(cdp, 'touchMove', g.x, g.y + i * 60);
    await touch(cdp, 'touchCancel', g.x, g.y);
    await expect(page.locator('.te-act.is-dragging')).toHaveCount(0);
    expect(await order(page)).toEqual(names(8));
  });
});

test.describe('the Reorder mode', () => {
  test('five taps move a place five positions; the rows are one line with 44 px targets and no More needed', async ({ page }, testInfo) => {
    const probe = await open(page, 8);
    await expect(page.locator('#reorder-toggle')).toBeVisible();
    await enterMode(page); // tap 1
    const r = row(page, 0);
    await expect(r.locator('[data-role="more"]')).toBeHidden();
    for (const role of ['grip', 'up', 'down']) {
      const b = (await r.locator(`[data-role="${role}"]`).boundingBox())!;
      expect(b.width, role).toBeGreaterThanOrEqual(44);
      expect(b.height, role).toBeGreaterThanOrEqual(44);
    }
    expect((await r.boundingBox())!.height).toBeLessThanOrEqual(56); // one line (the compact row is 94 px)
    let taps = 1;
    for (let i = 0; i < 5; i++) {
      await row(page, i).locator('[data-role="down"]').tap(); // taps 2 to 6: the place follows itself down
      taps += 1;
      await expect.poll(async () => (await order(page)).indexOf('Place 1')).toBe(i + 1); // as a person does: look, then tap the next one
    }
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 4', 'Place 5', 'Place 6', 'Place 1', 'Place 7', 'Place 8']);
    await page.locator('#reorder-done').tap();
    taps += 1;
    await expect(page.locator('#activity-list')).not.toHaveClass(/is-reordering/);
    testInfo.annotations.push({ type: 'taps', description: `measured: ${taps} taps in all (1 to enter, 5 moves, 1 for Done); the moves alone are 5, were 10 (More, Move down) per 5 positions` });
    expect(taps).toBe(7);
    await expect.poll(() => probe.writes().at(-1)).toEqual(['101', '102', '103', '104', '105', '100', '106', '107']);
  });

  test('Undo move takes moves back one at a time; Done restores the rows, focus returns to the toggle', async ({ page }) => {
    await open(page, 5);
    await enterMode(page);
    await expect(page.locator('#reorder-undo')).toBeDisabled();
    await row(page, 0).locator('[data-role="down"]').tap();
    await row(page, 3).locator('[data-role="up"]').tap();
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 1', 'Place 4', 'Place 3', 'Place 5']);
    const undo = page.locator('#reorder-undo');
    await expect(undo).toBeEnabled();
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await undo.tap();
    await undo.tap();
    await expect.poll(() => order(page)).toEqual(names(5));
    await expect(undo).toBeDisabled();
    await expect(page.locator('#reorder-done')).toBeFocused();
    await page.locator('#reorder-done').tap();
    await expect(page.locator('#reorder-toggle')).toBeFocused();
    await expect(row(page, 0).locator('.te-act-name')).toBeEditable();
    await expect(row(page, 0).locator('[data-role="more"]')).toBeVisible();
  });

  test('a long drag near the bottom edge scrolls the page under the finger and lands the place far below', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await open(page, 16, 390, 760);
    await enterMode(page);
    const cdp = await page.context().newCDPSession(page);
    const g = await center(row(page, 0).locator('[data-role="grip"]'));
    const vh = 760;
    await touch(cdp, 'touchStart', g.x, g.y);
    for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', g.x, g.y + ((vh - 24 - g.y) * i) / 6);
    // the finger rests at the bottom edge: the page keeps moving (no pointermove arrives while it rests)
    const y0 = await page.evaluate(() => window.scrollY);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 8000 }).toBeGreaterThan(y0 + 200);
    await touch(cdp, 'touchEnd', g.x, vh - 24);
    await expect.poll(async () => (await order(page)).indexOf('Place 1')).toBeGreaterThan(5);
  });

  test('reflows with no horizontal scroll at 320 px and at 200 % zoom (195 px), every target still 44 px', async ({ page }) => {
    for (const width of [320, 195]) {
      await open(page, 5, width, 900);
      await enterMode(page);
      const r = await audit(page);
      expect(r.hscroll, `hscroll at ${width}`).toBeNull();
      const rowBox = (await row(page, 1).boundingBox())!;
      for (const role of ['grip', 'up', 'down']) {
        const b = (await row(page, 1).locator(`[data-role="${role}"]`).boundingBox())!;
        expect(b.height, `${role} at ${width}`).toBeGreaterThanOrEqual(44);
        expect(b.x, `${role} left at ${width}`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${role} right at ${width}`).toBeLessThanOrEqual(width);
      }
      expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(width);
      const bar = (await page.locator('#reorder-bar').boundingBox())!;
      expect(bar.x + bar.width).toBeLessThanOrEqual(width);
      await expect(page.locator('#reorder-done')).toBeVisible();
    }
  });

  test('in light and in dark the handle, the bar and the buttons read (contrast, targets, no overflow)', async ({ page }) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, 5);
      await enterMode(page);
      const r = await audit(page, { deep: true });
      expect(r.hscroll, scheme).toBeNull();
      expect(r.lowContrast.filter((o) => /reorder|te-grip|te-reorder/.test(o.el)), `${scheme} contrast`).toEqual([]);
      expect(r.smallTargets.filter((o) => /reorder|te-grip|data-role|te-icon-btn/.test(o.el)), `${scheme} targets`).toEqual([]);
    }
  });

  test('the bar rides above the bottom bar and stays on screen while the list scrolls', async ({ page }) => {
    await open(page, 16);
    await enterMode(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await page.evaluate(() => {
      const bar = document.getElementById('reorder-bar')!.getBoundingClientRect();
      const nav = document.querySelector('bottom-nav')!.getBoundingClientRect();
      return { barBottom: bar.bottom, navTop: nav.top, vh: window.innerHeight };
    });
    expect(m.barBottom).toBeLessThanOrEqual(m.navTop);
    expect(m.barBottom).toBeGreaterThan(m.navTop - 24);
  });
});

test.describe('moves are animated with a View Transition, or not at all', () => {
  const SPY = `(() => { window.__vt = 0; const o = document.startViewTransition; if (typeof o === 'function') document.startViewTransition = function (cb) { window.__vt += 1; return o.call(document, cb); }; })();`;
  const vtCount = (page: Page) => page.evaluate(() => (window as unknown as { __vt: number }).__vt);

  /** One touch drag of the first handle down to the third row, released there. */
  async function dragFirstDown(page: Page): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const g = await center(row(page, 0).locator('[data-role="grip"]'));
    const target = (await row(page, 2).boundingBox())!;
    await touch(cdp, 'touchStart', g.x, g.y);
    for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', g.x, g.y + ((target.y + target.height - 4 - g.y) * i) / 6);
    await touch(cdp, 'touchEnd', g.x, g.y);
  }

  test('a drag dropped in the mode starts one, and the page is released when it ends', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await page.addInitScript(SPY);
    await open(page, 5, 390, 1200);
    test.fixme(!(await page.evaluate(() => typeof document.startViewTransition === 'function')), 'this engine has no View Transitions');
    await enterMode(page);
    await dragFirstDown(page);
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 1', 'Place 4', 'Place 5']);
    expect(await vtCount(page)).toBe(1);
    await expect(page.locator('html')).not.toHaveClass(/te-vt/);
  });

  test('a tap on Move down does not start one (a transition would swallow the next tap)', async ({ page }) => {
    await page.addInitScript(SPY);
    await open(page, 5);
    await enterMode(page);
    await row(page, 0).locator('[data-role="down"]').tap();
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 1', 'Place 3', 'Place 4', 'Place 5']);
    await expect(row(page, 1).locator('[data-role="down"]')).toBeFocused();
    expect(await vtCount(page)).toBe(0);
  });

  test('with reduced motion a dropped drag does not start one either, and the move is still made', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await page.addInitScript(SPY);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 5, 390, 1200);
    await enterMode(page);
    await dragFirstDown(page);
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 1', 'Place 4', 'Place 5']);
    expect(await vtCount(page)).toBe(0);
  });

  test('taps in quick succession all land (the page is not blocked while a move is animated)', async ({ page, browserName }) => {
    test.fixme(browserName !== 'chromium', 'raw touch events need the Chromium DevTools protocol');
    await open(page, 8, 390, 1500); // every row on screen, none under the pinned bar: raw touches cannot scroll
    await enterMode(page);
    const cdp = await page.context().newCDPSession(page);
    // four real touches, one frame apart, on the down buttons of rows 1, 3, 5 and 7: independent swaps, so a tap that the
    // page dropped while an earlier move was animating leaves its pair as it was
    for (const i of [0, 2, 4, 6]) {
      const b = (await row(page, i).locator('[data-role="down"]').boundingBox())!;
      await touch(cdp, 'touchStart', b.x + b.width / 2, b.y + b.height / 2);
      await touch(cdp, 'touchEnd', 0, 0);
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    }
    await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 1', 'Place 4', 'Place 3', 'Place 6', 'Place 5', 'Place 8', 'Place 7']);
  });
});
