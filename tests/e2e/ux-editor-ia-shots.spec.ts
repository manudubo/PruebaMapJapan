import { test, expect } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { layoutQuiet } from './fixtures/mobile';

// Evidence for docs/design/ux-redesign-v2/09-editor-ia.md: the editor at 1280x800 (two panes) and at 320 / 195 px, with the
// reflow check. Run the same file on the base build to get the "before" shots (files named by SHOTS_PREFIX).
//   SHOTS_DIR=../docs/design/ux-redesign-v2/editor-ia SHOTS_PREFIX=after SKIP_REAL_AUTH=1 npx playwright test ux-editor-ia-shots --project=chromium
test.use({ storageState: { cookies: [], origins: [] } });
const OUT = process.env['SHOTS_DIR'] ?? '/tmp/shots';
const PREFIX = process.env['SHOTS_PREFIX'] ?? 'after';

for (const [w, h] of [[1280, 800], [320, 640], [195, 422]] as const) {
  for (const hash of ['#route', '#city/11']) {
    test(`${hash} ${w}x${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openEditorAt(page, hash, mobileTrip());
      await layoutQuiet(page, 300);
      await page.screenshot({ path: `${OUT}/${PREFIX}-${hash.slice(1).split('/')[0]}-${w}x${h}.png` });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow at ${w}`).toBeLessThanOrEqual(0);
    });
  }
}
