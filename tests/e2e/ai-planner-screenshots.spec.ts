import { test } from '@playwright/test';
import { mkdirSync } from 'fs';
import { openPlanner, walk } from './fixtures/aiPlannerHelpers';

/**
 * Opt-in visual tool, not an assertion: with AI_UI_SHOTS=<directory> it walks the redesigned "Plan with AI"
 * flow against the fake Gemini and saves one PNG per stage at 390x844 and 1280x800, light and dark.
 *
 *   cd tests && SKIP_REAL_AUTH=1 AI_UI_SHOTS=/some/dir npx playwright test ai-planner-screenshots --project=chromium
 */

const DIR = process.env['AI_UI_SHOTS'];
test.fixme(!DIR, 'opt-in: set AI_UI_SHOTS to a directory to write the screenshots');
test.use({ storageState: { cookies: [], origins: [] } });

for (const scheme of ['light', 'dark'] as const) {
  for (const [name, width, height] of [['mobile-390x844', 390, 844], ['desktop-1280x800', 1280, 800]] as const) {
    test(`screenshots ${name} ${scheme}`, async ({ page }) => {
      mkdirSync(DIR!, { recursive: true });
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openPlanner(page);
      let n = 0;
      await walk(page, async (stage) => {
        n += 1;
        await page.screenshot({ path: `${DIR}/${String(n).padStart(2, '0')}-${stage}-${name}-${scheme}.png` });
      });
    });
  }
}
