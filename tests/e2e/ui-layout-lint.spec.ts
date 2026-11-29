import { test, expect } from '@playwright/test';
import { PAGES, openThemed } from './fixtures/layoutPages';
import { DIALOGS, openDialogThemed, resizeTo } from './fixtures/layoutDialogs';
import { SCREENS } from './fixtures/mobileScreens';
import { DEVICE_WORD_ALLOWLIST } from './fixtures/deviceWordAllowlist';
import {
  LAYOUT_THEMES, LAYOUT_WIDTHS, checkClippedLabels, checkControlGroups, checkDeviceWords, checkDialogs, checkEdges,
  checkMultilineEdges, checkNoHorizontalOverflow, checkRowRhythm, checkSelects, checkStickyAndOverlap,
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
        failures.push(...await checkMultilineEdges(page));
        failures.push(...await checkRowRhythm(page));
        if (theme === 'light') failures.push(...await checkDeviceWords(page, DEVICE_WORD_ALLOWLIST));
        expect(failures, `${pc.name} at ${width}px, ${theme}:\n${failures.join('\n')}`).toEqual([]);
      });
    }
  }
}

// Dialogs, sheets and confirmations: opened through the real UI once per theme, then measured at every width (the sheet is a
// bottom sheet below 640 px and a capped card above, both by CSS, so a resize re-lays it out without reopening it).
for (const dc of DIALOGS) {
  for (const theme of LAYOUT_THEMES) {
    test(`dialog "${dc.name}", ${theme}: layout lint at every width`, async ({ page }) => {
      await openDialogThemed(page, dc, theme);
      const failures: string[] = [];
      for (const width of LAYOUT_WIDTHS) {
        await resizeTo(page, width);
        const here: string[] = [];
        here.push(...await checkDialogs(page));
        here.push(...await checkMultilineEdges(page));
        here.push(...await checkRowRhythm(page));
        here.push(...await checkClippedLabels(page));
        here.push(...await checkSelects(page));
        here.push(...await checkNoHorizontalOverflow(page, `${dc.name} ${width}px ${theme}`));
        failures.push(...here.map((f) => `[${width}px] ${f}`));
      }
      expect(failures, `${dc.name}, ${theme}:\n${failures.join('\n')}`).toEqual([]);
    });
  }
}

// RTL: start alignment flips. The manage sheet's buttons start on the right edge in dir=rtl and the checks (which read the start
// edge from the element's direction) still pass; a dialog's close button moves to the other side with its overhang.
test('manage sheet in dir=rtl: text starts on the right edge, same edge for all three buttons', async ({ page }) => {
  const dc = DIALOGS.find((d) => d.name === 'manage trip sheet')!;
  await openDialogThemed(page, dc, 'light');
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  const failures: string[] = [];
  for (const width of LAYOUT_WIDTHS) {
    await resizeTo(page, width);
    failures.push(...(await checkMultilineEdges(page)).map((f) => `[${width}px] ${f}`), ...(await checkDialogs(page)).map((f) => `[${width}px] ${f}`));
  }
  expect(failures, failures.join('\n')).toEqual([]);
  const edges = await page.evaluate(() => {
    const panel = document.querySelector('#manage-trip-sheet .jp-sheet__panel')!.getBoundingClientRect();
    return {
      panelRight: panel.right,
      titles: Array.from(document.querySelectorAll('#manage-trip-sheet .manage-action-title')).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }),
    };
  });
  const spread = Math.max(...edges.titles) - Math.min(...edges.titles);
  expect(spread, 'three titles share one right edge in rtl').toBeLessThanOrEqual(1);
  expect(edges.panelRight - edges.titles[0]!, 'the titles start near the right edge of the panel (inset = body padding + button padding)').toBeLessThan(48);
});

// The checks guard themselves: each one must flag the markup of the bug it exists for and pass the fixed markup. Without this a
// refactor of a check could turn it into a no-op and every page would still be "clean".
test.describe('the new checks catch what they are for', () => {
  const CSS = `*{box-sizing:border-box;font:14px sans-serif} body{margin:0;padding:16px;width:360px}
    .btn{display:inline-flex;align-items:center;justify-content:center;border:1px solid #888;padding:12px 16px;background:#fff}
    .stack{display:grid;gap:8px} .a{display:grid;width:100%;justify-items:start;white-space:normal;text-align:start}`;
  const stack = (fix: boolean) => `<style>${CSS}.a{${fix ? 'grid-template-columns:minmax(0,1fr);justify-content:stretch' : 'justify-content:center'}}</style>
    <div class="stack"><button class="btn a"><span>Share</span><span>Choose who can open this trip.</span></button>
    <button class="btn a"><span>Duplicate</span><span>Make a copy.</span></button></div>`;
  test('MULTILINE: centred two-line buttons fail, a stretched column passes', async ({ page }) => {
    await page.setContent(stack(false));
    expect((await checkMultilineEdges(page)).join('\n')).toContain('MULTILINE');
    await page.setContent(stack(true));
    expect(await checkMultilineEdges(page)).toEqual([]);
  });
  test('ROWRHYTHM: a row with a 36 px and a 44 px control fails, equal heights pass', async ({ page }) => {
    const row = (h: number) => `<style>${CSS}.row{display:flex;gap:8px}.row .btn{padding:0 12px}</style><div class="row"><button class="btn" style="height:36px">A</button><button class="btn" style="height:${h}px">B</button></div>`;
    await page.setContent(row(44));
    expect((await checkRowRhythm(page)).join('\n')).toContain('ROWRHYTHM');
    await page.setContent(row(36));
    expect(await checkRowRhythm(page)).toEqual([]);
  });
  test('DIALOG: a 560 px panel with uneven padding fails, a 520 px even one passes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const dlg = (w: number, padL: number) => `<style>${CSS}body{width:auto}.jp-sheet__panel{width:${w}px;margin:0 auto}.jp-sheet__header{display:flex;align-items:center;padding:12px 16px;justify-content:space-between}
      .jp-sheet__title{margin:0;font-size:18px}.jp-sheet__close{width:44px;height:44px;margin-block:-6px;margin-inline:0 -10px;padding:0}.jp-sheet__body{padding:16px 16px 16px ${padL}px}</style>
      <div class="jp-sheet__panel"><div class="jp-sheet__header"><h2 class="jp-sheet__title">Title</h2><button class="jp-sheet__close">x</button></div><div class="jp-sheet__body">Body</div></div>`;
    await page.setContent(dlg(560, 24));
    expect((await checkDialogs(page)).join('\n')).toContain('DIALOG');
    await page.setContent(dlg(520, 16));
    expect(await checkDialogs(page)).toEqual([]);
  });
});

// Other states (empty list, editor tabs, collaborators, overview, recovery, a static city page): the same width-independent
// checks, one open per theme, then a resize through the widths. Their openers are the ones of mobile-screens.spec.ts, so a
// state changed there is changed here too.
const STATES = ['dashboard-empty', 'profile', 'verify-email', 'editor-trip', 'editor-route', 'editor-city', 'editor-share', 'trip-overview', 'recover', 'city-tokyo'];
for (const name of STATES) {
  const sc = SCREENS.find((x) => x.name === name);
  for (const theme of LAYOUT_THEMES) {
    test(`state "${name}", ${theme}: layout lint at every width`, async ({ page }) => {
      expect(sc, `${name} is no longer a screen of mobileScreens.ts`).toBeTruthy();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await sc!.open(page);
      await page.evaluate(() => document.fonts.ready);
      const failures: string[] = [];
      for (const width of LAYOUT_WIDTHS) {
        await resizeTo(page, width);
        const here: string[] = [];
        here.push(...await checkMultilineEdges(page));
        here.push(...await checkRowRhythm(page));
        here.push(...await checkClippedLabels(page));
        here.push(...await checkSelects(page));
        here.push(...await checkNoHorizontalOverflow(page, `${name} ${width}px ${theme}`));
        failures.push(...here.map((f) => `[${width}px] ${f}`));
      }
      expect(failures, `${name}, ${theme}:\n${failures.join('\n')}`).toEqual([]);
    });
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
