import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { frames } from './fixtures/mobile';
import { SCREENS } from './fixtures/mobileScreens';
import { activeTrip, japanTrip, routeOwnerTrip, trip, undatedTrip, upcomingTrip } from './fixtures/mockTripView';

/**
 * V4-02: the saved-trip page and the dashboard on a phone (docs/design/ux-redesign-v4/V4-02-trip-dashboard.md).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test v4-02-trip-dashboard --project=chromium
 *
 * Numbers at 390x844: the first itinerary row is on the first screen; nothing under 44 px on the trip page; the dashboard has no floating
 * button and every cover is a generated, deterministic one. Desktop keeps its row of actions.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const BOTTOM_BAR = 56;

async function openTrip(page: Page, width: number, height: number, theme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
  const t = japanTrip();
  await mockApi(page, { trips: [t] });
  await routeOwnerTrip(page, t);
  await page.goto('trip.html?tripId=11&destIndex=1');
  await expect(page.locator('#view-city .legend-item').first()).toBeVisible();
  await expect(page.locator('#trip-more-btn, #copy-link-btn').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

test.describe('trip page at 390x844', () => {
  test('the first itinerary row is on the first screen, above the bottom bar, with the map after the list', async ({ page }) => {
    await openTrip(page, 390, 844);
    await expect(page.locator('#trip-more-btn')).toBeVisible();
    const m = await page.evaluate(() => {
      const row = document.querySelector('#view-city .day-activities > .legend-item')!.getBoundingClientRect();
      const map = document.querySelector('#city-map-slot')!.getBoundingClientRect();
      const list = document.querySelector('#view-city .legend')!.getBoundingClientRect();
      return { rowTop: row.top, rowBottom: row.bottom, mapTop: map.top + scrollY, listBottom: list.bottom + scrollY };
    });
    expect(m.rowBottom, 'the whole first row is above the bottom bar').toBeLessThanOrEqual(844 - BOTTOM_BAR);
    expect(m.mapTop, 'the map starts after the list').toBeGreaterThanOrEqual(m.listBottom - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // The three header actions are out of the page (and out of the accessibility tree) until More opens them.
    for (const id of ['#copy-link-btn', '#trip-edit-link', '#calendar-panel']) await expect(page.locator(id)).toBeHidden();
  });

  test('More is a 44 px button on the back link row that opens a sheet with Edit, Copy public link and Add to calendar; Escape gives the focus back', async ({ page }) => {
    await openTrip(page, 390, 844);
    const more = page.locator('#trip-more-btn');
    const box = (await more.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y, 'on the first row, not under the title').toBeLessThan(60);
    await expect(more).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(more).toHaveAccessibleName('More actions');
    await more.click();
    const sheet = page.getByRole('dialog', { name: 'Trip actions' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('link', { name: 'Edit trip' })).toHaveAttribute('href', 'trip-edit.html?tripId=11');
    await expect(sheet.getByRole('button', { name: 'Copy public link' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Add to calendar' })).toBeVisible();
    for (const item of await sheet.locator('.trip-more-action, .calendar-toggle').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
    // The calendar panel went back to the header (hidden there on a phone), not lost.
    await expect(page.locator('.trip-actions > #calendar-panel')).toBeAttached();
  });

  test('Copy public link in the sheet presses the real control and says so in the sheet', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
    });
    await openTrip(page, 390, 844);
    await page.locator('#trip-more-btn').click();
    const copy = page.getByRole('dialog', { name: 'Trip actions' }).getByRole('button', { name: /copy public link|copied|could not copy/i });
    await copy.click();
    await expect(copy).toHaveText(/copied|could not copy/i);
  });

  test('Add to calendar opens inside the sheet and keeps its own states', async ({ page }) => {
    await openTrip(page, 390, 844);
    await page.locator('#trip-more-btn').click();
    const sheet = page.getByRole('dialog', { name: 'Trip actions' });
    await sheet.getByRole('button', { name: 'Add to calendar' }).click();
    await expect(sheet.locator('#calendar-body')).toBeVisible();
  });

  test('no box under 44 px on the page: the number chips, the hotel chip and the hotel button are full targets with the same look', async ({ page }) => {
    await openTrip(page, 390, 844);
    await frames(page);
    const small = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('#view-city .legend-marker, #view-city .hotel-info .marker, #hotel-btn, #trip-more-btn, #view-city .day-btn, #view-city .dest-tab, #view-city .legend-map-jump'))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) bad.push(`${el.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return bad;
    });
    expect(small).toEqual([]);
    // The paint did not grow: the chip still draws 28 px (the box is padding around it) and rows did not get taller.
    const paint = await page.evaluate(() => {
      const chip = document.querySelector<HTMLElement>('#view-city .legend-marker')!;
      const cs = getComputedStyle(chip);
      return { clip: cs.backgroundClip, pad: parseFloat(cs.paddingTop), row: chip.closest('.legend-item')!.getBoundingClientRect().height };
    });
    expect(paint.clip).toBe('content-box');
    expect(paint.pad).toBe(8);
    expect(paint.row, 'a one-line row stays about 60 px, as before').toBeLessThanOrEqual(64);
  });

  test('the jump link goes to the map; from 1024 px it is not shown (the map is beside the list)', async ({ page }) => {
    await openTrip(page, 390, 844);
    await page.locator('#legend-map-jump').click();
    await expect.poll(() => page.evaluate(() => document.querySelector('#city-map-slot')!.getBoundingClientRect().top)).toBeLessThan(400);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('#legend-map-jump')).toBeHidden();
  });

  test('dark mode: same first screen', async ({ page }) => {
    await openTrip(page, 390, 844, 'dark');
    const rowBottom = await page.evaluate(() => document.querySelector('#view-city .day-activities > .legend-item')!.getBoundingClientRect().bottom);
    expect(rowBottom).toBeLessThanOrEqual(844 - BOTTOM_BAR);
    await expect(page.locator('#trip-more-btn')).toBeVisible();
  });
});

test.describe('trip page on a desktop keeps its row', () => {
  test('1280 px: Edit, Copy public link and the calendar panel are in the header, there is no More button, the map is the right pane', async ({ page }) => {
    await openTrip(page, 1280, 900);
    await expect(page.locator('#trip-more-btn')).toBeHidden();
    await expect(page.locator('#copy-link-btn')).toBeVisible();
    await expect(page.locator('#trip-edit-link')).toBeVisible();
    await expect(page.locator('#calendar-panel')).toBeVisible();
    const m = await page.evaluate(() => {
      const list = document.querySelector('#view-city .legend')!.getBoundingClientRect();
      const map = document.querySelector('#city-map-slot')!.getBoundingClientRect();
      return { listRight: list.right, mapLeft: map.left, mapTop: map.top, listTop: list.top };
    });
    expect(m.mapLeft, 'two panes: the map is beside the list, with a gap').toBeGreaterThan(m.listRight);
  });
});

test.describe('the Share panel checkbox', () => {
  test('"Make this trip public" is a full-height row on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await SCREENS.find((s) => s.name === 'editor-share')!.open(page);
    const label = page.locator('label.checkbox-label', { hasText: 'Make this trip public' });
    await expect(label).toBeVisible();
    const box = (await label.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    // A tap on the words toggles the box (the row is the target).
    const input = label.locator('input[type="checkbox"]');
    const before = await input.isChecked();
    await label.getByText('Make this trip public').click({ position: { x: 20, y: 10 } });
    await expect.poll(() => input.isChecked()).toBe(!before);
  });
});

test.describe('dashboard at 390x844', () => {
  async function openDashboard(page: Page, theme: 'light' | 'dark' = 'light'): Promise<void> {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
    await mockKeycloakLoggedIn(page);
    await mockApi(page, { trips: [activeTrip, upcomingTrip(5), undatedTrip, japanTrip(), trip({ id: 31, name: 'Lisboa y Oporto' }, [])] });
    await page.goto('dashboard.html');
    await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)')).toHaveCount(4);
    await expect(page.locator('#new-trip-btn')).toBeVisible();
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: New Trip is in the header (nothing fixed), every card has one overflow button, one dates line, and a generated cover`, async ({ page }) => {
      await openDashboard(page, theme);
      expect(await page.locator('#new-trip-btn').evaluate((el) => getComputedStyle(el).position)).toBe('static');
      // No fixed or sticky button anywhere over the list.
      expect(await page.evaluate(() => Array.from(document.querySelectorAll('button, a')).filter((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && !e.closest('bottom-nav, travel-nav')).length)).toBe(0);

      const cards = page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)');
      for (const card of await cards.all()) {
        const more = card.locator('.trip-card-more');
        await expect(more).toHaveCount(1);
        const b = (await more.boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
        await expect(card.locator('.trip-card-actions')).toHaveCount(0);
        expect(await card.locator('.trip-card-dates').count(), 'at most one dates line').toBeLessThanOrEqual(1);
      }

      // The "No dates yet" message is said once: the heading says it, the card does not repeat it.
      const undated = cards.filter({ hasText: 'Someday' });
      await expect(undated.locator('.trip-card-dates')).toHaveCount(0);
      await expect(page.locator('#trips-grid h2', { hasText: 'No dates yet' })).toHaveCount(1);

      // The cover is generated: a tint and a composition, not one flat colour, and not a letter.
      const art = await cards.evaluateAll((els) => els.map((c) => {
        const cover = c.querySelector<HTMLElement>('.trip-card-cover')!;
        const cs = getComputedStyle(cover);
        return { shape: cover.dataset['art'], tint: cover.dataset['tint'], image: cs.backgroundImage, color: cs.backgroundColor, radius: cs.borderRadius, text: Array.from(cover.querySelectorAll('li')).map((l) => (l.textContent ?? '').length) };
      }));
      for (const a of art) {
        expect(a.image, 'a composition is drawn').not.toBe('none');
        expect(a.radius).toBe('0px');
        expect(a.text.every((n) => n === 0 || n > 1), 'the route is names, not initials').toBe(true);
      }
      expect(new Set(art.map((a) => `${a.shape}${a.tint}`)).size, 'different names, different covers').toBeGreaterThan(1);
    });
  }

  test('the cover is the same for the same name after a reload', async ({ page }) => {
    await openDashboard(page);
    const read = (): Promise<string[]> => page.locator('#trips-grid .trip-card:not(.trip-card--skeleton) .trip-card-cover').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset['art']}:${(e as HTMLElement).dataset['tint']}:${(e as HTMLElement).style.getPropertyValue('--cx')}`));
    const first = await read();
    await page.reload();
    await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)')).toHaveCount(4);
    expect(await read()).toEqual(first);
  });

  test('the card is one big link; the overflow button opens the sheet with Edit first', async ({ page }) => {
    await openDashboard(page);
    const card = page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)', { hasText: 'Japan 2027' });
    await card.getByRole('button', { name: 'More actions for Japan 2027' }).click();
    const sheet = page.locator('#manage-trip-sheet');
    await expect(sheet.locator('.manage-action-title')).toHaveText(['Edit', 'Share', 'Duplicate', 'Delete']);
    await expect(sheet.locator('#manage-edit')).toHaveAttribute('href', 'trip-edit.html?tripId=11');
  });
});
