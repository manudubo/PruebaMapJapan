import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  LAYOUT_THEMES, LAYOUT_WIDTHS, checkClippedLabels, checkControlGroups, checkEdges, checkNoHorizontalOverflow, checkSelects,
  checkStickyAndOverlap, barBoxes, type LayoutTheme,
} from './fixtures/layoutAssertions';
import { openStyleguide } from './fixtures/styleguidePage';

/**
 * The styleguide page (frontend/dev/styleguide.html, docs/practices/visual-baselines.md) renders every control kind and state
 * of docs/practices/controls.md with the real components and styles. This spec opens it at 390, 768, 1280 and 1920 px, light
 * and dark, runs the shared layout assertions (fixtures/layoutAssertions.ts) plus control checks of its own, and axe. One page
 * covers the control system; a regression in `.btn`, a select, the dialog shell or a card shows up here whatever the page.
 *
 * The page exists only in a build made with VITE_STYLEGUIDE=1 (CI's `e2e` job sets it). On any other build the specs are marked
 * fixme with the reason instead of failing or passing silently. axe-core is not a dependency of tests/ (CI installs it with
 * `npm i --no-save axe-core@4.12.1`); without it the axe specs are fixme too, like the other a11y specs.
 *
 *   cd frontend && VITE_STYLEGUIDE=1 <CI build env> npx vite build && npx vite preview --port 5173 --strictPort
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test styleguide --project=chromium
 */
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });

function loadAxe(): string | null {
  const candidates: string[] = [];
  if (process.env['AXE_CORE_PATH']) candidates.push(process.env['AXE_CORE_PATH']);
  try {
    candidates.push(require.resolve('axe-core/axe.min.js'));
  } catch {
    // not installed
  }
  for (const file of candidates) {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      // try the next
    }
  }
  return null;
}
const AXE = loadAxe();
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/** Controls the page must show; a missing one means the page (or a component) lost a kind or state. */
const EXPECTED = ['.btn-primary', '.btn-secondary', '.btn-danger', '.btn-link', '.btn-icon', 'select', 'textarea', '.manage-action', '.jp-sheet__panel', '.trip-card', '.today-widget', '.offline-banner', '.toast--error', '.toast--success', '.toast--info', '.trips-empty', '.failure', '.skeleton', '.ai-chip', '.te-country-pill'];

/** Control rules the shared helpers do not cover, measured on the page's own controls. */
async function checkStyleguideControls(page: Page): Promise<string[]> {
  return page.evaluate((expected) => {
    const out: string[] = [];
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const name = (el: Element): string => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
    for (const sel of expected) if (!document.querySelector(sel)) out.push(`PAGE: no ${sel} on the styleguide (a control kind or state is missing)`);
    // One control height token: every ordinary button is --jp-control-h (44), the small one is the declared exception.
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('#sg-root .btn:not(.btn-small):not(.manage-action):not(.sg-wrap)'))) {
      if (!visible(el)) continue;
      const h = el.getBoundingClientRect().height;
      if (Math.abs(h - 44) > 1) out.push(`BUTTON-HEIGHT: ${name(el)} is ${h.toFixed(1)}px tall, expected 44 (--jp-control-h)`);
    }
    // Multi-line actions: same width and a label plus help, never clipped by their own box.
    const actions = Array.from(document.querySelectorAll<HTMLElement>('.manage-action')).filter(visible);
    const widths = new Set(actions.map((a) => Math.round(a.getBoundingClientRect().width)));
    if (widths.size > 1) out.push(`MULTILINE: the Manage trip actions have different widths: ${[...widths].join(', ')}`);
    for (const a of actions) if (a.scrollWidth > a.clientWidth + 1) out.push(`MULTILINE: ${name(a)} overflows its own box (${a.scrollWidth} > ${a.clientWidth})`);
    // Square corners (docs/practices/ui-standards.md), measured on what is painted, not read from the CSS.
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('#sg-root .btn, #sg-root input:not([type=checkbox]), #sg-root select, #sg-root textarea, #sg-root .toast, #sg-root .jp-sheet__panel, #sg-root .trip-card, #sg-root .today-widget'))) {
      const r = getComputedStyle(el).borderTopLeftRadius;
      if (visible(el) && r !== '0px') out.push(`CORNERS: ${name(el)} has border-radius ${r}`);
    }
    // The static dialog shells stay inside the viewport column.
    for (const p of Array.from(document.querySelectorAll<HTMLElement>('.jp-sheet__panel'))) {
      const r = p.getBoundingClientRect();
      if (r.right > document.documentElement.clientWidth + 1 || r.left < -1) out.push(`DIALOG: ${name(p)} leaves the viewport (${Math.round(r.left)}..${Math.round(r.right)})`);
    }
    return out;
  }, EXPECTED);
}

async function lint(page: Page, label: string): Promise<string[]> {
  const failures: string[] = [];
  failures.push(...await checkEdges(page, ['.sg-section']));
  failures.push(...await checkControlGroups(page, (page.viewportSize()?.width ?? 0) > 640 && (await barBoxes(page)).length > 0));
  failures.push(...await checkSelects(page));
  failures.push(...await checkNoHorizontalOverflow(page, label));
  failures.push(...await checkClippedLabels(page));
  failures.push(...await checkStickyAndOverlap(page));
  failures.push(...await checkStyleguideControls(page));
  return failures;
}

for (const width of LAYOUT_WIDTHS) {
  for (const theme of LAYOUT_THEMES) {
    test(`styleguide at ${width}px, ${theme}: layout lint`, async ({ page }) => {
      await openStyleguide(page, width, theme);
      const failures = await lint(page, `styleguide ${width}px ${theme}`);
      expect(failures, `styleguide at ${width}px, ${theme}:\n${failures.join('\n')}`).toEqual([]);
    });
  }
}

test.describe('Spanish', () => {
  test.use({ locale: 'es-ES' });
  for (const width of [390, 1280]) {
    test(`styleguide at ${width}px in Spanish: layout lint`, async ({ page }) => {
      await openStyleguide(page, width, 'light');
      test.fixme((await page.locator('html').getAttribute('lang')) !== 'es', 'build without VITE_SPANISH_UI=true: Spanish is off');
      const failures = await lint(page, `styleguide ${width}px es`);
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});

for (const width of [390, 1280]) {
  for (const theme of LAYOUT_THEMES as readonly LayoutTheme[]) {
    test(`styleguide at ${width}px, ${theme}: axe`, async ({ page }) => {
      test.fixme(!AXE, 'axe-core is not installed (npm i --no-save axe-core@4.12.1 in the repo root)');
      await openStyleguide(page, width, theme);
      await page.evaluate(AXE as string);
      const violations = await page.evaluate(async (tags) => {
        const axe = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
        const res = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
        return res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
      }, TAGS);
      expect(violations, violations.join('\n')).toEqual([]);
    });
  }
}
