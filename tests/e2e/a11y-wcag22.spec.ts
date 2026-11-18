import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { frames, HARD_MIN_TARGET, layoutQuiet } from './fixtures/mobile';

/**
 * WCAG 2.2 AA probes on the search (P6): 2.5.8 target size (24px floor), 1.4.10 reflow at 320px and 2.4.11
 * focus not obscured. Self-contained: sets its own viewport, no touch assumptions.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test a11y-wcag22 --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const input = (page: Page) => page.locator('search-bar input.search-input');
const firstResult = (page: Page) => page.locator('search-bar .search-result').first();

/** Opens the search the way a user can: the bottom bar's Search item on phones (the header field is hidden there), the field itself elsewhere. */
async function openSearch(page: Page): Promise<void> {
  const barItem = page.locator('bottom-nav .search-btn');
  if (await barItem.isVisible()) await barItem.click();
  else await input(page).click();
}

/** Size of every visible interactive control inside <search-bar> (its shadow DOM included). */
async function searchTargets(page: Page): Promise<Array<{ el: string; w: number; h: number }>> {
  return page.evaluate(() => {
    const host = document.querySelector('search-bar');
    const out: Array<{ el: string; w: number; h: number }> = [];
    for (const e of Array.from(host?.shadowRoot?.querySelectorAll('input, button, a[href]') ?? [])) {
      const cs = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      out.push({ el: `${e.tagName.toLowerCase()}.${e.className}`, w: Math.round(r.width), h: Math.round(r.height) });
    }
    return out;
  });
}

for (const width of [320, 360, 1024]) {
  test.describe(`search at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 640 : 768 });
      await mockKeycloakLoggedOut(page);
      await stubMapThirdParty(page);
      await page.goto('index.html');
      await layoutQuiet(page, 500, 8000);
    });

    test('every control is at least 24x24 CSS px (2.5.8)', async ({ page }) => {
      await openSearch(page);
      await expect(firstResult(page)).toBeVisible();
      const small = (await searchTargets(page)).filter((t) => t.w < HARD_MIN_TARGET || t.h < HARD_MIN_TARGET);
      expect(small.map((t) => `${t.el} ${t.w}x${t.h}`)).toEqual([]);
    });

    test('no horizontal scrolling when the search is open (1.4.10)', async ({ page }) => {
      await openSearch(page);
      await expect(firstResult(page)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test('the focused control is not hidden behind other content, and Tab out closes the results (2.4.11)', async ({ page }) => {
      // Baseline found by this probe: the results hung under the page content (hero, map) because the <travel-nav>
      // host is a stacking context (view-transition-name) with z-index auto. core.css now gives the host the nav
      // layer from 600px up; phones use the top-layer popover.
      await openSearch(page);
      await expect(firstResult(page)).toBeVisible();
      // Walk the focus through the field, its controls and the first rows: each must be the topmost thing at its centre.
      const hidden: string[] = [];
      for (let i = 0; i < 6; i++) {
        const state = await page.evaluate(() => {
          let el: Element | null = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          let top: Element | null = document.elementFromPoint(x, y);
          for (let guard = 0; guard < 5 && top?.shadowRoot; guard++) {
            const inner: Element | null = top.shadowRoot.elementFromPoint(x, y);
            if (!inner || inner === top) break;
            top = inner;
          }
          return { el: `${el.tagName.toLowerCase()}.${el.className}`, covered: !!top && top !== el && !el.contains(top) && !top.contains(el) };
        });
        if (state?.covered) hidden.push(state.el);
        await page.keyboard.press('Tab');
        await frames(page);
      }
      expect(hidden).toEqual([]);
      // Tabbing past the results folds the panel: it never stays open over the next control.
      for (let i = 0; i < 40 && (await page.locator('search-bar .search-dropdown.open').count()) > 0; i++) {
        await page.keyboard.press('Tab');
        await frames(page);
      }
      await expect(page.locator('search-bar .search-dropdown.open')).toHaveCount(0);
    });
  });
}
