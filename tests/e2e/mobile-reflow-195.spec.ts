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
 * KNOWN DEFECTS. A screen that overflows today carries `test.fail(true, ...)`: the suite is green now and the test turns
 * RED the day WP-05 fixes it, which forces WP-05 to delete that annotation and keep the guard. A screen that already
 * reflows has no annotation: it is a regression guard. Do not skip or loosen these tests.
 *
 * Hermetic: fake Keycloak, fake API (the screens of fixtures/mobileScreens.ts).
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-reflow-195 --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 195, height: 422 }, deviceScaleFactor: 2 });

/** The main screens of the trip: public, account and editor. Names are those of mobileScreens.ts. */
const MAIN = [
  'landing', 'city-tokyo', 'dashboard', 'trip-overview', 'trip-city', 'profile',
  'editor-trip', 'editor-route', 'editor-city', 'editor-share',
] as const;

/**
 * Screens that overflow at 195 px today (measured on `main` at 122dc40, build as CI). The value is the width the
 * page forced on the viewport then, for the annotation only.
 */
const OVERFLOWS_TODAY: Record<string, string> = {
  landing: '227 px', 'city-tokyo': '227 px', dashboard: '223 px', 'trip-overview': '223 px', 'trip-city': '223 px',
  profile: '268 px', 'editor-trip': '199 px', 'editor-route': '245 px', 'editor-city': '215 px', 'editor-share': '199 px',
};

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
    const defect = OVERFLOWS_TODAY[name];
    if (defect) test.fail(true, `known defect D-10 (${defect}); WP-05 removes this line`);

    await screen.open(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Entrance fades and the bottom bar render after layout; measure the settled page.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    const o = await overflow(page);
    expect(o.width, `${name}: content ${o.width} px in a ${VIEWPORT} px viewport; past the edge: ${o.wide.join(', ')}`).toBeLessThanOrEqual(VIEWPORT + 1);
  });
}
