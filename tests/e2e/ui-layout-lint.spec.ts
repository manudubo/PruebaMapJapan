import { test, expect } from '@playwright/test';
import { PAGES, openThemed } from './fixtures/layoutPages';
import { DEVICE_WORD_ALLOWLIST } from './fixtures/deviceWordAllowlist';
import {
  LAYOUT_THEMES, LAYOUT_WIDTHS, checkClippedLabels, checkControlGroups, checkDeviceWords, checkEdges,
  checkNoHorizontalOverflow, checkSelects, checkStickyAndOverlap,
} from './fixtures/layoutAssertions';

/**
 * UI layout lint (docs/practices/ui-layout-review.md). The visual bugs of the v2 redesign passed every spec because no spec
 * compared geometry across widths. This one loads each main page at 390, 768, 1280 and 1920 px, light and dark, and checks:
 *  (i) nothing sticky or fixed paints over content, no gap above a stuck bar, anchors clear the bars (checkStickyAndOverlap),
 *  (ii) every top-level section shares one left and right edge, (iii) controls of the top bar and footer share one height and
 *  centre line, (iv) selects keep room for their arrow, (v) no sideways page scroll, (vi) no device word in copy at >= 1024 px
 *  in English and Spanish (allow-list: fixtures/deviceWordAllowlist.ts), (vii) no button label overflowing its box.
 * Hermetic: Keycloak, API, tiles and weather are mocked. The fixtures use dates relative to today so the dashboard always
 * has a banner trip and card trips; the precondition of each page is asserted so a drifting fixture fails loudly instead of
 * silently testing a different screen. Spanish needs a build with VITE_SPANISH_UI=true (CI has it).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test ui-layout-lint --project=chromium
 */
test.use({ storageState: { cookies: [], origins: [] } });

for (const pc of PAGES) {
  for (const width of LAYOUT_WIDTHS) {
    for (const theme of LAYOUT_THEMES) {
      test(`${pc.name} at ${width}px, ${theme}: layout lint`, async ({ page }) => {
        await openThemed(page, pc, width, theme);
        const failures: string[] = [];
        failures.push(...await checkEdges(page, pc.edges(width)));
        const right = pc.rightEdges?.(width);
        if (right) failures.push(...await checkEdges(page, right, 1, 'right'));
        failures.push(...await checkControlGroups(page, true));
        failures.push(...await checkSelects(page));
        failures.push(...await checkNoHorizontalOverflow(page, `${pc.name} ${width}px ${theme}`));
        failures.push(...await checkClippedLabels(page));
        failures.push(...await checkStickyAndOverlap(page));
        if (theme === 'light') failures.push(...await checkDeviceWords(page, DEVICE_WORD_ALLOWLIST));
        expect(failures, `${pc.name} at ${width}px, ${theme}:\n${failures.join('\n')}`).toEqual([]);
      });
    }
  }
}

// Spanish copy: the app follows the browser language; only these contexts ask for it (the rest of the suite keeps English).
test.describe('Spanish copy by viewport', () => {
  test.use({ locale: 'es-ES' });
  for (const pc of PAGES.filter((p) => p.name !== 'editor, route view')) {
    for (const width of [1280, 1920]) {
      test(`${pc.name} at ${width}px: no device word in Spanish`, async ({ page }) => {
        await openThemed(page, pc, width, 'light');
        test.fixme((await page.locator('html').getAttribute('lang')) !== 'es', 'build without VITE_SPANISH_UI=true: Spanish is off');
        const failures = await checkDeviceWords(page, DEVICE_WORD_ALLOWLIST);
        expect(failures, failures.join('\n')).toEqual([]);
      });
    }
  }
});
