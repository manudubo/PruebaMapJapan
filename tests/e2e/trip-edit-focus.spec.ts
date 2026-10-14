import { test, expect } from '@playwright/test';
import { openNew, addCity } from './fixtures/editorHelpers';

/**
 * Opening a city moves focus to its heading on the next animation frame (screen-reader
 * announcement). That frame must not take focus away from a field the person already started
 * typing in: the blur closed the place-search suggestion list ("present but not visible"), which
 * made a fast paste right after opening a city flaky (seen on CI at 390 px, real-stack journey 2).
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('typing in the city\'s place search right after opening the city keeps its suggestions open', async ({ page }) => {
  await openNew(page);
  await page.locator('#trip-name').fill('Japan');
  await page.locator('#trip-start-date').fill('2026-02-22');
  await page.locator('#trip-end-date').fill('2026-03-02');
  await page.locator('#metadata-save-btn').click();
  await expect(page).toHaveURL(/tripId=\d+/);
  await addCity(page, 'Tokyo');

  // Open the city and paste a Google Maps link in the same task, before the heading-focus frame runs.
  await page.evaluate(() => {
    (document.querySelector('.te-dest-open') as HTMLElement).click();
    const input = document.querySelector<HTMLInputElement>('#act-search')!;
    input.focus();
    input.value = 'https://www.google.com/maps/place/Senso-ji+Temple/@35.7148,139.7967,17z';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const option = page.locator('#act-search-list .place-option').first();
  await expect(option).toBeVisible();
  await expect(page.locator('#act-search')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#act-search')).toBeFocused();
});

test('opening a city still announces it: focus lands on the heading when nothing else has focus', async ({ page }) => {
  await openNew(page);
  await page.locator('#trip-name').fill('Japan');
  await page.locator('#trip-start-date').fill('2026-02-22');
  await page.locator('#trip-end-date').fill('2026-03-02');
  await page.locator('#metadata-save-btn').click();
  await expect(page).toHaveURL(/tripId=\d+/);
  await addCity(page, 'Tokyo');
  await page.locator('.te-dest-open').first().click();
  await expect(page.locator('#city-title')).toBeFocused();
});
