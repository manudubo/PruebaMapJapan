import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { DATA, fold, openBudget } from './fixtures/budgetHelpers';

/**
 * @qa-noauth A11Y-02 for the Budget step: axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa) on the main-currency
 * question, the step with data and its folds closed, and the step with every fold open (add-expense form with the
 * "Different currency?" part, exchange rates, the pattern-filled chart and its table); light and dark, phone and
 * desktop widths. Session, trip API and budget API are mocked.
 *
 * Same contract as editor-a11y.spec.ts: axe-core is not a dependency of tests/ (CI installs it with
 * `npm i --no-save axe-core` and sets AXE_CORE_PATH); without it the specs are marked fixme instead of passing.
 *
 *   cd tests && SKIP_REAL_AUTH=1 AXE_CORE_PATH=<axe.min.js> npx playwright test budget-a11y --project=chromium
 */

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

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

const STATES: State[] = [
  {
    name: 'currency-question',
    open: async (page) => {
      await openBudget(page, { base: null });
      await expect(page.locator('#budget-base')).toBeVisible();
    },
  },
  {
    name: 'with-data-folds-closed',
    open: async (page) => {
      await openBudget(page, DATA);
      await expect(page.locator('#expense-list .bd-item')).toHaveCount(6);
    },
  },
  {
    name: 'all-folds-open',
    open: async (page) => {
      await openBudget(page, DATA);
      for (const id of ['budget-add', 'budget-rates', 'budget-breakdown']) await fold(page, id).locator('summary').click();
      await page.locator('#expense-foreign-toggle').click();
      await expect(page.locator('#budget-table')).toBeVisible();
      await expect(page.locator('#expense-currency')).toBeVisible();
    },
  },
];

test.describe('@qa-noauth budget accessibility (axe)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.fixme(!AXE, 'axe-core is not installed: `npm i --no-save axe-core`, or set AXE_CORE_PATH');

  for (const state of STATES) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const width of [375, 1280] as const) {
        test(`${state.name} ${scheme} ${width}px: 0 violations`, async ({ page }) => {
          await page.setViewportSize({ width, height: width === 375 ? 740 : 800 });
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
          await state.open(page);

          await page.evaluate(AXE!);
          const violations = await page.evaluate(async (tags) => {
            const axe = (window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: Array<{ id: string; impact: string; help: string; nodes: Array<{ target: string[]; any: Array<{ message: string }> }> }> }> } }).axe;
            const res = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
            return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.any[0]?.message ?? ''}`) }));
          }, TAGS);
          expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
        });
      }
    }
  }
});
