import { test, expect } from '@playwright/test';
import { openEditor, addCity, addPlace } from './fixtures/editorHelpers';
import { expectNoSideScroll, settleMap } from './fixtures/sideScroll';

/**
 * The trip editor must not scroll sideways on a phone after a city (and a place) is added, on
 * either tab (plan / map preview). The check is the document's own scrollWidth, with nothing
 * excluded; on failure the report names every element that ends beyond the viewport and the
 * ancestors that did not clip it (fixtures/sideScroll.ts). Leaflet's own panes are translated
 * outside the visible map while it pans and zooms; leaflet.css clips them in .leaflet-container.
 */

const WIDTHS = [320, 375, 390];

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`editor after adding a city @ ${width}px ${scheme}: no horizontal page scroll`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: Math.round(width * 2.05) });
      await page.emulateMedia({ colorScheme: scheme });
      await openEditor(page, undefined, {}, '#route');
      await addCity(page, 'Kyoto');
      await expect(page.locator('.te-dest-open').first()).toBeVisible();
      await expectNoSideScroll(page, testInfo, 'plan, city added');

      await page.locator('.te-dest-open').first().click();
      await addPlace(page, 'Kinkaku');
      await addPlace(page, 'Fushimi');
      await expectNoSideScroll(page, testInfo, 'plan, place added');

      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // close the keyboard: the Plan/Map switch hides while a field has focus
      await page.locator('#te-tab-preview').click();
      await expect(page.locator('#map.leaflet-container')).toBeVisible();
      await expect(page.locator('#map .leaflet-tile-loaded').first()).toBeAttached();
      await settleMap(page);
      await expectNoSideScroll(page, testInfo, 'map preview');
    });
  }
}
