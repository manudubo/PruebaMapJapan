import { test, expect, type Page } from '@playwright/test';
import { openEditor, addCity, addPlace } from './fixtures/editorHelpers';

/**
 * The trip editor must not scroll sideways on a phone after a city (and a place) is added, on
 * either tab (plan / map preview). Leaflet's own panes are translated outside the map while it
 * pans and zooms, so the map wrapper has to clip them; elements outside the map are checked one
 * by one so a failure names the culprit.
 */

const WIDTHS = [320, 375, 390];

async function expectNoSideScroll(page: Page, where: string): Promise<void> {
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const wide: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      // Leaflet's transformed panes sit outside the visible map by design; the wrapper clips them,
      // which the scrollWidth check below proves.
      if (el.closest('.leaflet-container') && !el.classList.contains('leaflet-container')) continue;
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.right > vw + 0.5) wide.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).split(' ')[0]} right=${Math.round(b.right)}`);
    }
    return { over: document.documentElement.scrollWidth - vw, wide: wide.slice(0, 6) };
  });
  expect(r.wide, `${where}: elements wider than the viewport`).toEqual([]);
  expect(r.over, `${where}: scrollWidth - innerWidth`).toBeLessThanOrEqual(0);
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`editor after adding a city @ ${width}px ${scheme}: no horizontal page scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height: Math.round(width * 2.05) });
      await page.emulateMedia({ colorScheme: scheme });
      await openEditor(page, undefined, {}, '#route');
      await addCity(page, 'Kyoto');
      await expect(page.locator('.te-dest-open').first()).toBeVisible();
      await expectNoSideScroll(page, 'plan, city added');

      await page.locator('.te-dest-open').first().click();
      await addPlace(page, 'Kinkaku');
      await addPlace(page, 'Fushimi');
      await expectNoSideScroll(page, 'plan, place added');

      await page.locator('#te-tab-preview').click();
      await expect(page.locator('#map.leaflet-container')).toBeVisible();
      await expect(page.locator('#map .leaflet-tile-loaded').first()).toBeAttached();
      await expectNoSideScroll(page, 'map preview');
    });
  }
}
