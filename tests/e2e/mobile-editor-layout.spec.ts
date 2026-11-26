import { test, expect } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { phoneViewport, LANDSCAPE, TABLETS, frames, layoutQuiet, KEYBOARD_INIT, setKeyboard } from './fixtures/mobile';

/**
 * WP-05, the trip editor on a phone and a tablet:
 *   - under 640px the Plan | Map tabs stay; a place row is compact (<= 96px at 390px, was ~165px)
 *   - 640px+ in landscape (667x375) and 960px+ in portrait: plan and map side by side
 *   - 640-959px portrait: the map sticks on top and the plan scrolls under it
 *   - the undo snackbar rides above the on-screen keyboard (--jp-kb)
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-editor-layout --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

// A row is two lines (title; handle, number, time, Details, More) = 94px, plus a third line for its chips when it has any (UX redesign v2,
// docs/design/ux-redesign-v2/06-editor.md): the title no longer shares its line with the controls and has the whole card width.
const MAX_ROW = 96;
const MAX_ROW_WITH_CHIPS = 124;

test.describe('compact place row', () => {
  test('a place row is at most 96px high at 390px (124px when it carries chips on a third line), with a long name', async ({ page }, testInfo) => {
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    const rows = page.locator('.te-act');
    await expect(rows).toHaveCount(3);
    await layoutQuiet(page, 300);
    const heights: number[] = [];
    for (let i = 0; i < 3; i++) heights.push(Math.round((await rows.nth(i).boundingBox())!.height));
    testInfo.annotations.push({ type: 'row-heights', description: heights.join(', ') });
    const chips = await rows.evaluateAll((els) => els.map((e) => e.querySelectorAll('.te-tag').length));
    heights.forEach((h, i) => expect(h, `row ${i}`).toBeLessThanOrEqual(chips[i]! > 0 ? MAX_ROW_WITH_CHIPS : MAX_ROW));
  });

  test('every action of a row is a button reachable with a finger: More opens up, down, move to day and delete', async ({ page }) => {
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    const row = page.locator('.te-act').nth(1);
    await expect(row.locator('[data-role="up"]')).toBeHidden();
    await row.locator('[data-role="more"]').tap();
    await expect(row.locator('[data-role="more"]')).toHaveAttribute('aria-expanded', 'true');
    for (const role of ['up', 'down', 'delete', 'move-day']) {
      const box = (await row.locator(`[data-role="${role}"]`).boundingBox())!;
      expect(box.height, role).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, role).toBeLessThanOrEqual(390);
    }
    // up and down carry words, not only a glyph
    await expect(row.locator('[data-role="up"] .te-btn-text')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(row.locator('[data-role="up"]')).toBeHidden();
  });

  test('the menu is not clipped and closes with a press elsewhere', async ({ page }) => {
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    const row = page.locator('.te-act').nth(2);
    await row.locator('[data-role="more"]').tap();
    const menu = (await row.locator('.te-act-extra').boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(390);
    await page.locator('#te-view .te-h2').first().tap();
    await expect(row.locator('.te-act-extra')).toBeHidden();
  });
});

test.describe('panes', () => {
  test('667x375 landscape: the map and the plan are on screen together', async ({ page }, testInfo) => {
    await page.setViewportSize(LANDSCAPE);
    await openEditorAt(page, '#city/11');
    await expect(page.locator('.te-tabs')).toBeHidden();
    const plan = (await page.locator('#te-plan').boundingBox())!;
    const map = (await page.locator('#map').boundingBox())!;
    testInfo.annotations.push({ type: 'panes-667x375', description: `plan ${Math.round(plan.width)}x${Math.round(plan.height)}, map ${Math.round(map.width)}x${Math.round(map.height)}` });
    expect(plan.width).toBeGreaterThanOrEqual(280);
    expect(map.width).toBeGreaterThanOrEqual(240);
    expect(map.height).toBeGreaterThanOrEqual(220);
    expect(plan.x + plan.width).toBeLessThanOrEqual(map.x + 1); // side by side, not stacked
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator('#map .leaflet-marker-icon').first()).toBeVisible();
  });

  test('portrait phone: tabs stay under 640px', async ({ page }) => {
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    await expect(page.locator('.te-tabs')).toBeVisible();
    await expect(page.locator('#te-preview')).toBeHidden();
  });

  test(`${TABLETS[0]}px portrait: the map is pinned above the plan while the plan scrolls`, async ({ page }) => {
    await page.setViewportSize({ width: TABLETS[0], height: 1024 });
    await openEditorAt(page, '#city/11');
    await expect(page.locator('.te-tabs')).toBeHidden();
    const map = (await page.locator('#map').boundingBox())!;
    const plan = (await page.locator('#te-plan').boundingBox())!;
    expect(map.y + map.height).toBeLessThanOrEqual(plan.y + 1);
    // make the page long enough to scroll, then check the map stays at the top
    await page.evaluate(() => { document.body.style.minHeight = '3000px'; });
    await page.evaluate(() => window.scrollTo(0, 400));
    await frames(page);
    const pinned = (await page.locator('#te-preview').boundingBox())!;
    expect(pinned.y).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('1024px landscape keeps the two panes', async ({ page }) => {
    await page.setViewportSize({ width: TABLETS[1], height: 768 });
    await openEditorAt(page, '#city/11');
    await expect(page.locator('.te-tabs')).toBeHidden();
    await expect(page.locator('#te-plan')).toBeVisible();
    await expect(page.locator('#te-preview')).toBeVisible();
  });
});

test.describe('keyboard and bottom edge', () => {
  test('a 300px keyboard lifts the undo snackbar above it', async ({ page }) => {
    await page.addInitScript(KEYBOARD_INIT);
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    const row = page.locator('.te-act').nth(2);
    await row.locator('[data-role="more"]').tap();
    await row.locator('[data-role="delete"]').tap();
    const bar = page.locator('#te-snackbar');
    await expect(bar).toBeVisible();
    await setKeyboard(page, 300);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe('300px');
    await frames(page);
    const vp = page.viewportSize()!;
    const box = (await bar.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height - 300 + 1);
    await setKeyboard(page, 0);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe('0px');
  });

  test('text fields ask the keyboard for the right layout', async ({ page }) => {
    await page.setViewportSize(phoneViewport(390));
    await openEditorAt(page, '#city/11');
    const name = page.locator('.te-act-name').first();
    await expect(name).toHaveAttribute('autocapitalize', 'words');
    await expect(name).toHaveAttribute('enterkeyhint', 'next');
    await expect(page.locator('#act-search')).toHaveAttribute('enterkeyhint', 'search');
  });
});

test.describe('long names', () => {
  const LONG = ['Shinjuku Gyoen National Garden', 'Ramen somewhere near the station', 'Hotel Gracery Shinjuku Kabukicho Tower'];
  const longTrip = () => {
    const trip = mobileTrip();
    const day = trip.destinations[0]!.days[0]!;
    day.activities.forEach((a, i) => { a.name = LONG[i] ?? a.name; });
    trip.destinations[0]!.hotel!.name = LONG[2]!;
    return trip;
  };

  for (const width of [320, 360, 390, 430]) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${width}px ${scheme}: a long place or hotel name is not cut without a trace`, async ({ page }, testInfo) => {
        await page.setViewportSize(phoneViewport(width));
        await page.emulateMedia({ colorScheme: scheme });
        await openEditorAt(page, '#city/11', longTrip());
        await layoutQuiet(page, 300);
        const report: string[] = [];
        const inputs = page.locator('.te-act-name, #hotel-name');
        const n = await inputs.count();
        expect(n).toBe(4);
        for (let i = 0; i < n; i++) {
          const m = await inputs.nth(i).evaluate((el) => {
            const f = el as HTMLInputElement;
            return { fits: f.scrollWidth <= f.clientWidth, w: Math.round(f.clientWidth), ellipsis: getComputedStyle(f).textOverflow === 'ellipsis', title: f.title, value: f.value };
          });
          report.push(`${m.value.slice(0, 14)}: ${m.w}px ${m.fits ? 'fits' : 'ellipsis'}`);
          // whole, or ending in an ellipsis with the full name one touch away (title); never a silent cut
          if (!m.fits) {
            expect(m.ellipsis, m.value).toBe(true);
            expect(m.title, m.value).toBe(m.value);
          }
          expect(m.w, m.value).toBeGreaterThanOrEqual(140);
        }
        testInfo.annotations.push({ type: 'name-widths', description: report.join(' | ') });
        const rows = page.locator('.te-act');
        for (let i = 0; i < 3; i++) expect((await rows.nth(i).boundingBox())!.height).toBeLessThanOrEqual(120);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const remove = (await page.locator('#hotel-remove').boundingBox())!;
        expect(remove.height).toBeGreaterThanOrEqual(44);
        expect(remove.x + remove.width).toBeLessThanOrEqual(width);
      });
    }
  }
});

test.describe('place-row chips', () => {
  for (const width of [320, 360, 390, 430]) {
    for (const theme of ['light', 'dark'] as const) {
      test(`at ${width}px (${theme}) a chip that does not fit ends in an ellipsis, never cut mid-letter or over a button`, async ({ page }) => {
        await page.setViewportSize(phoneViewport(width));
        await openEditorAt(page, '#city/11');
        await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
        const rows = page.locator('.te-act');
        await expect(rows).toHaveCount(3);
        await layoutQuiet(page, 300);
        for (let i = 0; i < 3; i++) {
          const row = rows.nth(i);
          expect((await row.boundingBox())!.height, `row ${i}`).toBeLessThanOrEqual(120);
          const chips = await row.locator('.te-tag').evaluateAll((els) =>
            els.map((e) => {
              const cs = getComputedStyle(e);
              const r = e.getBoundingClientRect();
              return {
                text: e.textContent ?? '',
                title: (e as HTMLElement).title,
                clipped: e.scrollWidth > e.clientWidth + 1,
                ellipsis: cs.textOverflow === 'ellipsis' && cs.overflow === 'hidden',
                right: r.right,
              };
            }),
          );
          const detailsLeft = (await row.locator('[data-role="toggle"]').boundingBox())!.x;
          for (const c of chips) {
            expect(c.title, 'full text in the title').toBe(c.text);
            if (c.clipped) expect(c.ellipsis, `"${c.text}" is cut without an ellipsis`).toBe(true);
            expect(c.right, `"${c.text}" runs under the Details button`).toBeLessThanOrEqual(detailsLeft + 1);
          }
          for (const role of ['more', 'toggle']) {
            expect((await row.locator(`[data-role="${role}"]`).boundingBox())!.height, role).toBeGreaterThanOrEqual(44);
          }
        }
      });
    }
  }
});
