import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore, emptyTrip } from './fixtures/mockTripStore';
import { activityRow, dayRow, destinationRow } from './fixtures/apiRows';

/**
 * WP-14 with a keyboard and a mouse (desktop; the phone side is mobile-reorder.spec.ts): the handle picks a place up with Space,
 * the arrows move it with each position spoken in the live region, Space drops it, Escape puts it back; the Reorder mode is
 * reachable and leaves with the keyboard; a mouse drag works in the mode and still near the old way outside it.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test trip-edit-reorder --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

async function open(page: Page, n = 6): Promise<void> {
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  await mockTripStore(page, {
    trips: [{
      ...emptyTrip(), name: 'Reorder',
      destinations: [{
        ...destinationRow({ id: 11, trip_id: 1, city_name: 'Tokyo', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-26', lat: 35.6768, lng: 139.7638, zoom_level: 12, order_index: 0 }),
        hotel: null,
        days: [{
          ...dayRow({ id: 31, destination_id: 11, date: '2026-02-23', label: 'Day 2', color_hex: '#ff3b30', order_index: 0 }),
          activities: Array.from({ length: n }, (_, i) => activityRow({ id: 100 + i, day_id: 31, name: `Place ${i + 1}`, lat: 35.7 + i * 0.001, lng: 139.79, order_index: i })),
        }],
      }],
    }],
  });
  await page.goto('trip-edit.html?tripId=1#city/11');
  await expect(page.locator('.te-act')).toHaveCount(n);
}

const order = (page: Page): Promise<string[]> => page.locator('.te-act .te-act-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
const grip = (page: Page, i: number) => page.locator('.te-act').nth(i).locator('[data-role="grip"]');
const live = (page: Page) => page.locator('#te-announcer');

test('Space picks up, the arrows move with each position spoken, Space drops', async ({ page }) => {
  await open(page);
  await grip(page, 1).focus();
  await page.keyboard.press('Space');
  await expect(live(page)).toHaveText('Picked up Place 2, position 2 of 6. Arrow keys move it, Space drops it, Escape cancels.');
  await page.keyboard.press('ArrowDown');
  await expect(live(page)).toHaveText('Place 2 moved to position 3 of 6');
  await expect(grip(page, 2)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(grip(page, 3)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(live(page)).toHaveText('Dropped Place 2 at position 4 of 6.');
  expect(await order(page)).toEqual(['Place 1', 'Place 3', 'Place 4', 'Place 2', 'Place 5', 'Place 6']);
});

test('Escape puts a picked-up place back where it was', async ({ page }) => {
  await open(page);
  await grip(page, 1).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => order(page)).toEqual(['Place 1', 'Place 3', 'Place 4', 'Place 5', 'Place 2', 'Place 6']);
  await page.keyboard.press('Escape');
  await expect.poll(() => order(page)).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 5', 'Place 6']);
  await expect(live(page)).toHaveText('Place 2 is back at position 2 of 6.');
  await expect(grip(page, 1)).toBeFocused();
});

test('the Reorder mode opens and closes with the keyboard, Undo move works, focus goes back to the toggle', async ({ page }) => {
  await open(page);
  await page.locator('#reorder-toggle').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#reorder-bar')).toBeVisible();
  await expect(live(page)).toContainText('Reorder mode is on');
  await expect(grip(page, 0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 1', 'Place 3', 'Place 4', 'Place 5', 'Place 6']);
  await page.locator('#reorder-undo').click();
  await expect.poll(() => order(page)).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 5', 'Place 6']);
  await page.locator('#reorder-done').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#reorder-bar')).toHaveCount(0);
  await expect(page.locator('#reorder-toggle')).toBeFocused();
});

test('a mouse drag of the handle moves a place several positions, in the mode and out of it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1600 }); // every row far from the screen edges: no edge scrolling here
  await open(page);
  const drag = async (from: number, to: number) => {
    // the rows of the last move are still sliding into place (their boxes are mid-animation): wait for them to settle
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    const b = (await grip(page, from).boundingBox())!;
    const t = (await page.locator('.te-act').nth(to).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 4, to > from ? t.y + t.height - 4 : t.y + 4, { steps: 8 });
    await page.mouse.up();
  };
  await drag(0, 3);
  await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 4', 'Place 1', 'Place 5', 'Place 6']);
  await page.locator('#reorder-toggle').click();
  await expect(page.locator('#reorder-bar')).toBeVisible();
  await drag(3, 0);
  await expect.poll(() => order(page)).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 5', 'Place 6']);
  await page.locator('#reorder-undo').click();
  await expect.poll(() => order(page)).toEqual(['Place 2', 'Place 3', 'Place 4', 'Place 1', 'Place 5', 'Place 6']);
});

test('the toggle is not offered for a day with one place', async ({ page }) => {
  await open(page, 1);
  await expect(page.locator('#reorder-toggle')).toBeHidden();
});
