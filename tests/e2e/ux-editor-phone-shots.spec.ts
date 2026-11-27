import { test, expect, type Page } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { layoutQuiet } from './fixtures/mobile';
import { writeFileSync } from 'node:fs';

// Evidence for docs/design/ux-redesign-v2/12-editor-phone-chrome.md: route home, city list, city list in Reorder mode and Trip
// details open, 390x844 and 1280x800, light and dark; plus the measurement "bottom of the top bar to the first place row".
//   SHOTS_DIR=../docs/design/ux-redesign-v2/editor-phone SHOTS_PREFIX=after SKIP_REAL_AUTH=1 npx playwright test ux-editor-phone-shots --project=chromium
test.use({ storageState: { cookies: [], origins: [] } });
const OUT = process.env['SHOTS_DIR'] ?? '/tmp/shots';
const PREFIX = process.env['SHOTS_PREFIX'] ?? 'after';

async function measure(page: Page, label: string): Promise<void> {
  const m = await page.evaluate(() => {
    const top = (sel: string): number | null => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().top) : null; };
    const nav = document.querySelector('travel-nav');
    const navBottom = nav ? Math.round(nav.getBoundingClientRect().bottom) : 0;
    const controls = [...document.querySelectorAll<HTMLElement>('#main-content button, #main-content a, #main-content input, #main-content select, #main-content summary')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(e).visibility !== 'hidden'; }).length;
    return { navBottom, firstRowTop: top('.te-act'), viewTop: top('#te-view'), controlsOnScreen: controls };
  });
  const gap = m.firstRowTop === null ? null : m.firstRowTop - m.navBottom;
  writeFileSync(`${OUT}/${PREFIX}-${label}.json`, JSON.stringify({ ...m, pxAboveFirstRow: gap }, null, 1));
}

for (const [w, h] of [[390, 844], [1280, 800]] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    const tag = (name: string): string => `${name}-${w}x${h}-${scheme}`;
    test.describe(`${w}x${h} ${scheme}`, () => {
      test.use({ colorScheme: scheme });
      test('route, city, reorder, trip details', async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await openEditorAt(page, '#route', mobileTrip());
        await layoutQuiet(page, 300);
        await page.screenshot({ path: `${OUT}/${PREFIX}-${tag('route')}.png` });

        await page.locator('#trip-details-toggle').click();
        await layoutQuiet(page, 300);
        await page.screenshot({ path: `${OUT}/${PREFIX}-${tag('trip-details')}.png` });

        await page.evaluate(() => { location.hash = '#city/11'; });
        await expect(page.locator('.te-act').first()).toBeVisible();
        await layoutQuiet(page, 300);
        await measure(page, tag('city'));
        await page.screenshot({ path: `${OUT}/${PREFIX}-${tag('city')}.png` });

        await page.locator('#reorder-toggle').click();
        await expect(page.locator('#reorder-bar')).toBeVisible();
        await layoutQuiet(page, 300);
        await page.screenshot({ path: `${OUT}/${PREFIX}-${tag('city-reorder')}.png` });
      });
    });
  }
}
