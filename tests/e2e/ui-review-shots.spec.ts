import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PAGES, openThemed } from './fixtures/layoutPages';
import { LAYOUT_THEMES, LAYOUT_WIDTHS } from './fixtures/layoutAssertions';

/**
 * Screenshots for a human (or the ui-review skill) to LOOK at: every page of ui-layout-lint at 390, 768, 1280 and 1920 px, light
 * and dark, at scroll 0, in the middle and at the bottom. Opt-in: it defines no tests and writes nothing unless UI_SHOTS_DIR is set, so
 * CI is unaffected.
 *
 *   cd tests && UI_SHOTS_DIR=/tmp/ui-shots SKIP_REAL_AUTH=1 npx playwright test ui-review-shots --project=chromium
 *
 * Files: <dir>/<page>__<width>__<theme>__<top|mid|bottom>.png (viewport-sized, not full page: that is what a person sees).
 */
test.use({ storageState: { cookies: [], origins: [] } });

const DIR = process.env['UI_SHOTS_DIR'];
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// No UI_SHOTS_DIR: no tests are defined, so CI reports nothing skipped.
for (const pc of DIR ? PAGES : []) {
  for (const width of LAYOUT_WIDTHS) {
    for (const theme of LAYOUT_THEMES) {
      test(`shots: ${pc.name} at ${width}px, ${theme}`, async ({ page }) => {
        const dir = resolve(DIR as string);
        mkdirSync(dir, { recursive: true });
        await openThemed(page, pc, width, theme);
        const maxY = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
        for (const [where, y] of [['top', 0], ['mid', Math.round(maxY / 2)], ['bottom', maxY]] as const) {
          await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' as ScrollBehavior }), y);
          await page.screenshot({ path: resolve(dir, `${slug(pc.name)}__${width}__${theme}__${where}.png`) });
        }
      });
    }
  }
}
