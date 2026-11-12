import { test, expect, type Page } from '@playwright/test';
import { mockTripStore, emptyTrip, type TripStore } from './fixtures/mockTripStore';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { expectNoSideScroll } from './fixtures/sideScroll';

/**
 * Delete a trip (TRIP-DEL-01): "Danger zone" on step 1 of the trip editor, confirmation dialog,
 * every server answer, double click, keyboard, and the dashboard afterwards. Hermetic (mocked
 * Keycloak + stateful trip store).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test trip-delete --project=chromium
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test trip-delete --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const trip = () => emptyTrip({
  destinations: [{
    id: 12, trip_id: 1, city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-24', end_date: '2026-02-26',
    lat: 35.0116, lng: 135.7681, zoom_level: 12, order_index: 0, hotel: null,
    days: [{
      id: 21, date: '2026-02-25', label: null, color_hex: '#ff9500', order_index: 0,
      activities: [{ id: 31, name: 'Kinkaku-ji', lat: 35.0394, lng: 135.7292, notes: null, time: null, maps_url: null, is_optional: false, is_generic: false, order_index: 0 }],
    }],
  }],
});

async function open(page: Page, options: Parameters<typeof mockTripStore>[1] = {}): Promise<TripStore> {
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  const store = await mockTripStore(page, { trips: [trip()], ...options });
  await page.goto('trip-edit.html?tripId=1#trip');
  await expect(page.locator('#te-workspace')).toBeVisible();
  return store;
}

const deleteCalls = (store: TripStore) => store.writes('DELETE').filter((c) => c.path === '/trips/1');
const dialog = (page: Page) => page.getByRole('alertdialog', { name: 'Delete this trip?' });

async function openDialog(page: Page): Promise<void> {
  await page.locator('#delete-trip-btn').click();
  await expect(dialog(page)).toBeVisible();
}

test.describe('the Danger zone', () => {
  test('an existing trip shows a separated, labelled Danger zone with a 44 px button', async ({ page }) => {
    await open(page);
    const zone = page.getByRole('region', { name: 'Danger zone' });
    await expect(zone).toBeVisible();
    await expect(zone).toContainText('cannot be undone');
    const box = await page.locator('#delete-trip-btn').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  });

  test('a trip that is not created yet has nothing to delete', async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await stubMapThirdParty(page);
    await mockTripStore(page);
    await page.goto('trip-edit.html?new=1');
    await expect(page.locator('#metadata-form')).toBeVisible();
    await expect(page.locator('#danger-zone')).toHaveCount(0);
    await expect(page.locator('#delete-trip-btn')).toHaveCount(0);
  });

  test("someone else's trip (the API answers 404) never shows the editor or the control", async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await stubMapThirdParty(page);
    const store = await mockTripStore(page, { trips: [] });
    await page.goto('trip-edit.html?tripId=1');
    await expect(page.locator('.toast--error')).toContainText('Could not load trip');
    await expect(page.locator('#te-workspace')).toBeHidden();
    await expect(page.locator('#delete-trip-btn')).toHaveCount(0);
    expect(store.writes('DELETE')).toEqual([]);
  });
});

test.describe('the confirmation dialog', () => {
  test('names the trip and what is lost, with Cancel focused', async ({ page }) => {
    await open(page);
    await openDialog(page);
    const d = dialog(page);
    await expect(d).toContainText('“Japan 2026”');
    await expect(d).toContainText('1 destination, 1 day with plans and 1 place');
    await expect(d).toContainText('cannot be undone');
    await expect(page.locator('#delete-trip-cancel')).toBeFocused();
    await expect(page.locator('#delete-trip-confirm')).toHaveText('Delete trip');
  });

  test('Cancel closes it, sends nothing and gives focus back to the button', async ({ page }) => {
    const store = await open(page);
    await openDialog(page);
    await page.locator('#delete-trip-cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#delete-trip-btn')).toBeFocused();
    expect(store.writes('DELETE')).toEqual([]);
    expect(page.url()).toContain('trip-edit.html');
  });

  test('Escape closes it and focus returns to the opener; Tab stays inside', async ({ page }) => {
    const store = await open(page);
    await page.locator('#delete-trip-btn').focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Tab'); // Cancel -> Delete trip
    await expect(page.locator('#delete-trip-confirm')).toBeFocused();
    await page.keyboard.press('Tab'); // wraps to the Sheet's close button, the first control in the dialog
    await expect(page.locator('#delete-trip-dialog .jp-sheet__close')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#delete-trip-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#delete-trip-btn')).toBeFocused();
    expect(store.writes('DELETE')).toEqual([]);
  });

  test('both buttons are at least 44 px tall', async ({ page }) => {
    await open(page);
    await openDialog(page);
    for (const id of ['#delete-trip-cancel', '#delete-trip-confirm']) {
      const box = await page.locator(id).boundingBox();
      expect(box!.height, id).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('deleting', () => {
  test('confirm sends one DELETE, lands on the dashboard, the card is gone and a notice says so', async ({ page }) => {
    const store = await open(page);
    await openDialog(page);
    await page.locator('#delete-trip-confirm').click();
    await page.waitForURL(/dashboard\.html$/);
    expect(deleteCalls(store)).toHaveLength(1);
    expect(store.trips).toHaveLength(0);
    await expect(page.locator('.toast--success')).toContainText('Trip “Japan 2026” was deleted');
    await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)')).toHaveCount(0);
    await expect(page.getByText('Japan 2026')).toHaveCount(1); // only the notice
    // The editor is not in the history: Back does not return to a trip that is gone.
    await page.goBack().catch(() => undefined);
    await expect(page.locator('#delete-trip-btn')).toHaveCount(0);
  });

  test('a double click sends a single request and disables the button', async ({ page }) => {
    const store = await open(page, { writeDelayMs: 600 });
    await openDialog(page);
    const confirm = page.locator('#delete-trip-confirm');
    await confirm.dblclick();
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveText('Deleting…');
    await page.waitForURL(/dashboard\.html$/);
    expect(deleteCalls(store)).toHaveLength(1);
  });

  test('Enter on the focused Delete button deletes (keyboard only)', async ({ page }) => {
    const store = await open(page);
    await openDialog(page);
    await page.keyboard.press('Tab');
    await expect(page.locator('#delete-trip-confirm')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.waitForURL(/dashboard\.html$/);
    expect(deleteCalls(store)).toHaveLength(1);
  });

  for (const [status, text] of [
    [403, /no longer exists or is not yours/],
    [404, /no longer exists or is not yours/],
    [409, /changed at the same moment/],
  ] as const) {
    test(`a ${status} answer is shown in the dialog, which stays usable; retry then works`, async ({ page }) => {
      const store = await open(page);
      store.failNext(status, 1, /^DELETE \/trips\/1$/);
      await openDialog(page);
      await page.locator('#delete-trip-confirm').click();
      await expect(page.locator('#delete-trip-dialog-error')).toHaveText(text);
      await expect(dialog(page)).toBeVisible();
      await expect(page.locator('#delete-trip-confirm')).toBeEnabled();
      await expect(page.locator('#delete-trip-cancel')).toBeEnabled();
      expect(page.url()).toContain('trip-edit.html');
      expect(deleteCalls(store)).toHaveLength(1); // one attempt, refused: the trip is still there
      expect(store.trips).toHaveLength(1);

      await page.locator('#delete-trip-confirm').click();
      await page.waitForURL(/dashboard\.html$/);
      expect(deleteCalls(store)).toHaveLength(2);
      expect(store.trips).toHaveLength(0);
    });
  }

  test('a network failure is explained and the dialog can be cancelled', async ({ page }) => {
    const store = await open(page);
    store.failNext('abort', 1, /^DELETE \/trips\/1$/);
    await openDialog(page);
    await page.locator('#delete-trip-confirm').click();
    await expect(page.locator('#delete-trip-dialog-error')).toContainText('Could not reach the server');
    await expect(page.locator('#delete-trip-confirm')).toBeEnabled();
    await page.locator('#delete-trip-cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(store.trips).toHaveLength(1);
  });

  test('a 401 keeps the page (no redirect) and tells the user to sign in again', async ({ page }) => {
    const store = await open(page);
    store.failNext(401, 2, /^DELETE \/trips\/1$/);
    await openDialog(page);
    await page.locator('#delete-trip-confirm').click();
    await expect(page.locator('#delete-trip-dialog-error')).toContainText('session has ended');
    await expect(page.locator('#delete-trip-confirm')).toBeEnabled();
    expect(page.url()).toContain('trip-edit.html');
    expect(store.trips).toHaveLength(1);
  });

  test('pending edits do not raise the unsaved-changes prompt on the way out', async ({ page }) => {
    await open(page, { writeDelayMs: 300 });
    page.on('dialog', (d) => { throw new Error(`unexpected native dialog: ${d.type()}`); });
    await page.locator('#trip-name').fill('Japan 2027');
    await openDialog(page);
    await page.locator('#delete-trip-confirm').click();
    await page.waitForURL(/dashboard\.html$/);
  });
});

test.describe('phone width', () => {
  test('390 px: Danger zone and dialog fit, buttons are 44 px, no sideways scroll', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page);
    await page.locator('#danger-zone').scrollIntoViewIfNeeded();
    await expectNoSideScroll(page, testInfo, 'danger zone');
    await openDialog(page);
    await expectNoSideScroll(page, testInfo, 'delete dialog');
    for (const id of ['#delete-trip-cancel', '#delete-trip-confirm']) {
      const box = await page.locator(id).boundingBox();
      expect(box!.height, id).toBeGreaterThanOrEqual(44);
      expect(box!.x, id).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, id).toBeLessThanOrEqual(390);
    }
  });
});
