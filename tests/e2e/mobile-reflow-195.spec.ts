import { test, expect, type Page } from '@playwright/test';
import { SCREENS } from './fixtures/mobileScreens';

/**
 * Reflow at 195 x 422 CSS px (DPR 2): a 390 px phone zoomed to 200 %, or the OS "larger display" setting. WCAG 1.4.10
 * asks for reflow at 320 px and the app meets it (mobile-layout.spec.ts); 195 px is the stricter, real case of a person
 * who magnifies. docs/design/mobile-ux-v2/research/04, D-10 (owner: WP-05): on `main` the page scrolled sideways on
 * landing, city, dashboard, trip, editor and profile (215 to 268 px of content in a 195 px viewport).
 *
 * The assertion is the plain one: the document is not wider than the viewport. No horizontal scroll, on every main screen.
 *
 * D-10 is fixed (WP-05): 0 screens overflow, so the expected-failure annotation is gone and every screen is a regression
 * guard. Do not skip or loosen these tests; fix the CSS (`min-width: 0`, `flex-wrap`), not the test.
 *
 * Hermetic: fake Keycloak, fake API (the screens of fixtures/mobileScreens.ts).
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-reflow-195 --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 195, height: 422 }, deviceScaleFactor: 2 });

/**
 * Every screen of mobileScreens.ts that is a page of its own (the weather-card variants of the city view, the create-trip
 * dialog and the verify-email modal are the same page as one listed here). WP-05 took the first 10 from 10 overflowing to 0;
 * the others joined as regression guards.
 */
const MAIN = SCREENS.map((s) => s.name);

const VIEWPORT = 195;

/**
 * Widest thing the page makes the viewport carry. On a phone (isMobile) content wider than the screen does not only
 * scroll: the browser widens the LAYOUT viewport to fit it (`window.innerWidth` grows past the 195 px of the screen,
 * the same 227 / 223 / 268 px figures D-10 reports), so both numbers are read and the larger one counts.
 */
async function overflow(page: Page): Promise<{ width: number; wide: string[] }> {
  return page.evaluate((vw) => {
    const root = document.scrollingElement!;
    const wide: string[] = [];
    // Elements the page reads past the right edge (what to fix), outside scrollers that clip them on purpose.
    const clipped = (e: Element) => {
      for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden') return true;
      }
      return false;
    };
    for (const e of Array.from(document.querySelectorAll('body *'))) {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.right <= vw + 1 || clipped(e)) continue;
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
      const id = (e as HTMLElement).id ? `#${(e as HTMLElement).id}` : '';
      const cls = typeof (e as HTMLElement).className === 'string' && (e as HTMLElement).className ? `.${(e as HTMLElement).className.trim().split(/\s+/)[0]}` : '';
      wide.push(`${e.tagName.toLowerCase()}${id}${cls} right=${Math.round(r.right)}`);
      if (wide.length >= 6) break;
    }
    return { width: Math.max(root.scrollWidth, window.innerWidth), wide };
  }, VIEWPORT);
}

for (const name of MAIN) {
  const screen = SCREENS.find((s) => s.name === name);
  test(`${name}: no horizontal overflow at 195x422 (DPR 2)`, async ({ page }) => {
    if (!screen) throw new Error(`no screen named ${name} in fixtures/mobileScreens.ts`);

    await screen.open(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Entrance fades and the bottom bar render after layout; measure the settled page.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    const o = await overflow(page);
    expect(o.width, `${name}: content ${o.width} px in a ${VIEWPORT} px viewport; past the edge: ${o.wide.join(', ')}`).toBeLessThanOrEqual(VIEWPORT + 1);
  });
}
