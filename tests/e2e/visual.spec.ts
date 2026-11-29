import { test, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PAGES, openThemed, type PageCase } from './fixtures/layoutPages';
import type { LayoutTheme } from './fixtures/layoutAssertions';
import { openStyleguide } from './fixtures/styleguidePage';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { activeTrip, upcomingTrip, undatedTrip } from './fixtures/mockTripView';

/**
 * Visual snapshots (docs/practices/visual-baselines.md): the styleguide plus six key screens at 390 and 1280 px, light and dark,
 * compared with `toHaveScreenshot` (tolerances and stylePath: expect.toHaveScreenshot in playwright.config.ts).
 *
 * NOT part of any per-PR job: the `visual` project exists only with VISUAL=1. Baselines must be generated on the CI runner (fonts
 * and anti-aliasing differ per machine), so none are committed from a developer machine: the manual workflow
 * `.github/workflows/visual-baselines.yml` writes them (VISUAL_UPDATE=1 + --update-snapshots) and uploads them as an artifact
 * to commit under tests/e2e/visual.spec.ts-snapshots/. Until a baseline exists for a picture, that test is `fixme` with the reason
 * (never a failure, never a silent skip); with VISUAL_UPDATE=1 it runs and writes the file.
 *
 *   cd tests && VISUAL=1 SKIP_REAL_AUTH=1 npx playwright test --project=visual            (compare)
 *   cd tests && VISUAL=1 VISUAL_UPDATE=1 SKIP_REAL_AUTH=1 npx playwright test --project=visual --update-snapshots
 */
test.use({ storageState: { cookies: [], origins: [] } });

const WIDTHS = [390, 1280] as const;
const THEMES: readonly LayoutTheme[] = ['light', 'dark'];
const UPDATING = process.env['VISUAL_UPDATE'] === '1';
const SNAPSHOT_DIR = resolve(__dirname, 'visual.spec.ts-snapshots');
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Playwright's default file name for `toHaveScreenshot('<name>.png')` in the `visual` project on this platform. */
const baselineExists = (name: string): boolean => existsSync(resolve(SNAPSHOT_DIR, `${name}-visual-${process.platform}.png`));

/** Pictures shift under a still page only by what the stylesheet in fixtures/visual.css hides; also stop motion and focus. */
async function still(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur?.(); window.scrollTo(0, 0); });
}

function shot(name: string, body: (page: Page) => Promise<void>, options: { fullPage?: boolean } = {}): void {
  test(name, async ({ page }) => {
    test.fixme(!UPDATING && !baselineExists(name), `no baseline for ${name} yet: generate it on the CI runner (docs/practices/visual-baselines.md)`);
    await body(page);
    await still(page);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: options.fullPage ?? false });
  });
}

// The five product screens of ui-layout-lint (same fixtures and preconditions) plus the styleguide.
const SCREENS: Array<{ pc: PageCase; label: string }> = [
  { pc: PAGES[0]!, label: 'landing' },
  { pc: PAGES[1]!, label: 'dashboard' },
  { pc: PAGES[2]!, label: 'trip-city' },
  { pc: PAGES[3]!, label: 'profile' },
  { pc: PAGES[4]!, label: 'editor-route' },
];

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    for (const { pc, label } of SCREENS) {
      shot(`${label}-${width}-${theme}`, (page) => openThemed(page, pc, width, theme));
    }

    // One dialog: the create-trip form over the dashboard (the real modal, opened by a click).
    shot(`dialog-create-trip-${width}-${theme}`, async (page) => {
      const dashboard: PageCase = {
        name: 'dashboard for the dialog',
        signedIn: true,
        edges: () => [],
        open: async (p) => {
          await mockKeycloakLoggedIn(p);
          await stubMapThirdParty(p);
          await stubWidgetApis(p);
          await mockOpenMeteo(p);
          await mockApi(p, { trips: [activeTrip, upcomingTrip(5), undatedTrip] });
          await p.goto('dashboard.html');
          await expect(p.locator('#new-trip-btn')).toBeVisible();
        },
      };
      await openThemed(page, dashboard, width, theme);
      await page.locator('#new-trip-btn').click();
      await expect(page.locator('#create-trip-form')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
    });

    // The whole page: it is deterministic (fixed dates, no network) and dense, so one picture covers every control kind.
    shot(`styleguide-${width}-${theme}`, (page) => openStyleguide(page, width, theme), { fullPage: true });
  }
}
