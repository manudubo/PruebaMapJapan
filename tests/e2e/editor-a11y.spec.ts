import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { openEditor, openNew, addCity, addPlace } from './fixtures/editorHelpers';

/**
 * @qa-noauth A11Y-02: axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa) on the trip editor, which the
 * signed-out scan in scripts/a11y-axe.mjs cannot reach: the new-trip form, the plan with a city and a
 * place added, and the map preview tab; light and dark, phone and desktop widths. Session and API
 * are mocked like the other editor specs.
 *
 * axe-core is not a dependency of tests/ (CI installs it with `npm i --no-save axe-core` and sets
 * AXE_CORE_PATH); without it the specs are marked fixme instead of silently passing.
 *
 *   cd tests && SKIP_REAL_AUTH=1 AXE_CORE_PATH=<axe.min.js> npx playwright test editor-a11y --project=chromium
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
    name: 'new-trip-form',
    open: async (page) => {
      await openNew(page);
    },
  },
  {
    name: 'plan-city-and-place',
    open: async (page) => {
      await openEditor(page, undefined, {}, '#route');
      await addCity(page, 'Kyoto');
      await page.locator('.te-dest-open').first().click();
      await addPlace(page, 'Kinkaku');
    },
  },
  {
    name: 'map-preview',
    open: async (page) => {
      await openEditor(page, undefined, {}, '#route');
      await addCity(page, 'Kyoto');
      // On a phone the map is behind a tab; on a wide screen it sits next to the plan (no tab).
      // The Plan/Map switch hides while a field has focus (it never covers the keyboard): close the keyboard first, as a person does.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const tab = page.locator('#te-tab-preview');
      if (await tab.isVisible()) await tab.click();
      await expect(page.locator('#map.leaflet-container')).toBeVisible();
    },
  },
];

test.describe('@qa-noauth trip editor accessibility (axe)', () => {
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
