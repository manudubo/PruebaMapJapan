import { test, expect } from '@playwright/test';
import { emptyTrip } from './fixtures/mockTripStore';
import { openEditor, confirmDestDates, saved } from './fixtures/editorHelpers';

test.use({ storageState: { cookies: [], origins: [] } });

// The owner's Argentina trip, saved out of order: CABA 22-24 Oct is order_index 0 although Mendoza
// (18-20) and Bariloche (20-22) come first. Adding Merlo used to suggest 22-24 (the dates of the LAST
// array element), which the API refused with "overlap ... may only share their first/last day".
const stop = (id: number, city: string, start: string, end: string, order: number) => ({
  id, trip_id: 1, city_name: city, country: 'Argentina', start_date: start, end_date: end,
  lat: -34 - id, lng: -58 - id, zoom_level: 12, order_index: order, hotel: null, days: [],
});
const argentina = () => emptyTrip({
  name: 'Argentina', start_date: '2026-10-18', end_date: '2026-11-30',
  destinations: [
    stop(1, 'Ciudad Autónoma de Buenos Aires', '2026-10-22', '2026-10-24', 0),
    stop(2, 'Mendoza', '2026-10-18', '2026-10-20', 1),
    stop(3, 'San Carlos de Bariloche', '2026-10-20', '2026-10-22', 2),
  ],
});

const searchMerlo = async (page: import('@playwright/test').Page) => {
  await page.locator('#dest-search').fill('Merlo');
  await page.locator('#dest-search-list .place-option:not(.place-option--free)').first().click();
  await expect(page.locator('#dest-add-start')).toBeVisible();
};

test.describe('Destinations are chronological and never overlap by more than a day', () => {
  test('a trip stored out of order lists, numbers and maps its stops by date', async ({ page }) => {
    await openEditor(page, argentina());
    await expect(page.locator('#destinations-list .te-dest-name')).toHaveText(['Mendoza', 'San Carlos de Bariloche', 'Ciudad Autónoma de Buenos Aires']);
    await expect(page.locator('#destinations-list .te-num')).toHaveText(['1', '2', '3']);
    await expect(page.locator('#map .numbered-marker')).toHaveText(['1', '2', '3']);
  });

  test('Merlo is suggested after the latest end, added with no red banner, and the order is saved', async ({ page }) => {
    const store = await openEditor(page, argentina());
    await searchMerlo(page);
    await expect(page.locator('#dest-add-start')).toHaveValue('2026-10-24');
    await expect(page.locator('#dest-add-end')).toHaveValue('2026-10-26');
    await expect(page.locator('#dest-add-error')).toBeHidden();
    await confirmDestDates(page);
    await expect(page.locator('#destinations-list .te-dest-name')).toHaveText(['Mendoza', 'San Carlos de Bariloche', 'Ciudad Autónoma de Buenos Aires', 'Merlo']);
    await saved(page);
    await expect(page.locator('#te-banners .te-banner')).toHaveCount(0);
    expect(store.writes('POST').find((c) => c.path.endsWith('/destinations'))?.body).toMatchObject({ city_name: 'Merlo', start_date: '2026-10-24', end_date: '2026-10-26', order_index: 3 });
    const order = Object.fromEntries(store.trips[0]!.destinations.map((d) => [d.city_name, d.order_index]));
    expect(order).toEqual({ 'Mendoza': 0, 'San Carlos de Bariloche': 1, 'Ciudad Autónoma de Buenos Aires': 2, 'Merlo': 3 });
    await page.reload();
    await expect(page.locator('#destinations-list .te-dest-name')).toHaveText(['Mendoza', 'San Carlos de Bariloche', 'Ciudad Autónoma de Buenos Aires', 'Merlo']);
  });

  test('overlapping dates are refused inline, before adding; sharing one day is fine', async ({ page }) => {
    const store = await openEditor(page, argentina());
    await searchMerlo(page);
    const add = page.getByRole('button', { name: 'Add to route' });
    await page.locator('#dest-add-start').fill('2026-10-22');
    await page.locator('#dest-add-end').fill('2026-10-24');
    await expect(page.locator('#dest-add-error')).toBeVisible();
    await expect(page.locator('#dest-add-error')).toContainText('Ciudad Autónoma de Buenos Aires');
    await expect(page.locator('#dest-add-error')).toContainText('first or last day');
    await expect(page.locator('#dest-add-end')).toHaveAttribute('aria-invalid', 'true');
    await expect(add).toBeDisabled();
    await add.click({ force: true });
    expect(store.writes('POST')).toEqual([]);
    await expect(page.locator('#te-banners .te-banner')).toHaveCount(0);

    // One shared day (CABA leaves on the 24th) is accepted.
    await page.locator('#dest-add-start').fill('2026-10-24');
    await page.locator('#dest-add-end').fill('2026-10-25');
    await expect(page.locator('#dest-add-error')).toBeHidden();
    await expect(add).toBeEnabled();
  });

  test('dates outside the trip and an end before the arrival are refused inline', async ({ page }) => {
    await openEditor(page, argentina());
    await searchMerlo(page);
    const add = page.getByRole('button', { name: 'Add to route' });
    await page.locator('#dest-add-start').fill('2026-11-29');
    await page.locator('#dest-add-end').fill('2026-12-02');
    await expect(page.locator('#dest-add-error')).toContainText('trip ends');
    await expect(add).toBeDisabled();
    await page.locator('#dest-add-end').fill('2026-11-28');
    await expect(page.locator('#dest-add-error')).toContainText('on or after');
    await expect(add).toBeDisabled();
  });

  test('stops with dates offer no drag handle or arrows; stops without dates keep them', async ({ page }) => {
    await openEditor(page, emptyTrip({
      start_date: '2026-10-18', end_date: '2026-11-30',
      destinations: [
        stop(1, 'Ciudad Autónoma de Buenos Aires', '2026-10-22', '2026-10-24', 0),
        stop(2, 'Mendoza', '2026-10-18', '2026-10-20', 1),
        { ...stop(3, 'Salta', '2026-10-25', '2026-10-26', 2), start_date: null, end_date: null },
        { ...stop(4, 'Jujuy', '2026-10-25', '2026-10-26', 3), start_date: null, end_date: null },
      ],
    }));
    const rows = page.locator('#destinations-list > li');
    await expect(rows.locator('.te-dest-name')).toHaveText(['Mendoza', 'Ciudad Autónoma de Buenos Aires', 'Salta', 'Jujuy']);
    for (const i of [0, 1]) {
      await expect(rows.nth(i).locator('[data-role="grip"], [data-role="up"], [data-role="down"]')).toHaveCount(0);
    }
    for (const i of [2, 3]) await expect(rows.nth(i).locator('[data-role="grip"]')).toBeVisible();
    await expect(rows.nth(2).locator('[data-role="up"]')).toBeDisabled();
    await expect(rows.nth(3).locator('[data-role="down"]')).toBeDisabled();
    await rows.nth(3).locator('[data-role="up"]').click();
    await expect(rows.locator('.te-dest-name')).toHaveText(['Mendoza', 'Ciudad Autónoma de Buenos Aires', 'Jujuy', 'Salta']);
    await expect(page.locator('#destinations-order-hint')).toContainText('change its dates');
  });

  test('the main action is a word button with its label, 44px and square; Delete is in the More menu', async ({ page }) => {
    await openEditor(page, argentina());
    const row = page.locator('#destinations-list > li').first();
    const btn = row.locator('.te-edit-days-btn');
    await expect(btn).toHaveText('Add places');
    await expect(btn).toHaveAttribute('aria-label', 'Add places to Mendoza');
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await btn.evaluate((e) => getComputedStyle(e).borderTopLeftRadius)).toBe('0px');
    await expect(row.locator('[data-role="delete"]')).toBeHidden();
    await row.locator('[data-role="more"]').click();
    await expect(row.locator('[data-role="delete"]')).toBeVisible();
  });
});
