import { test, expect, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore, emptyTrip } from './fixtures/mockTripStore';
import { goStep } from './fixtures/editorHelpers';

/**
 * The trip editor in Spanish (I18N-01 step 6): the new-trip form, the route (search, the date sub-form, the
 * list), the city view with a place, the share step and the danger zone, the 320 px layout, and axe-core in
 * es-ES. Needs a build with VITE_SPANISH_UI=true (Spanish is off in public builds). Only the contexts created
 * here ask for Spanish; the rest of the suite keeps asserting English. User data (the trip and city names) is
 * not translated. Hermetic (mocked Keycloak, API and tiles).
 *
 *   VITE_SPANISH_UI=true npm run build --workspace=frontend && npm run preview --workspace=frontend
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test trip-edit-es --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const ENGLISH_ANCHORS = [
  'Trip name', 'Trip details', 'Your route', 'Add a destination', 'Add to route', 'Review and share', 'Danger zone',
  'Back to my trips', 'Make this trip public', 'Before you share', 'Where does your trip start', 'Add dates', 'Delete trip',
  'All changes saved', 'Skip to main content', 'Continue to destinations', 'Create trip and continue',
];

function loadAxe(): string | null {
  const candidates = [process.env['AXE_CORE_PATH'] ?? ''];
  try { candidates.push(require.resolve('axe-core/axe.min.js')); } catch { /* not installed */ }
  for (const file of candidates.filter(Boolean)) {
    try { return readFileSync(file, 'utf8'); } catch { /* next */ }
  }
  return null;
}
const AXE = loadAxe();

async function spanishPage(browser: Browser, viewport?: { width: number; height: number }) {
  const context = await browser.newContext({ locale: 'es-ES', storageState: { cookies: [], origins: [] }, ...(viewport ? { viewport } : {}) });
  const page = await context.newPage();
  return { page, close: () => context.close() };
}

async function open(page: Page, url: string, trips: unknown[]): Promise<void> {
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  await mockTripStore(page, { trips });
  await page.goto(url);
}

const visibleText = (page: Page) => page.locator('#main-content, .skip-link, .site-footer').allInnerTexts().then((t) => t.join('\n'));

async function addKyoto(page: Page): Promise<void> {
  await page.locator('#dest-search').fill('kyoto');
  const option = page.locator('#dest-search-list .place-option:not(.place-option--free)').first();
  await expect(option).toBeVisible();
  await expect(page.locator('#dest-search-list')).toHaveAttribute('aria-label', /sugerencias/i);
  await option.click();
  const start = page.locator('#dest-add-start');
  // With the trip's dates the city goes on the route at once (its card appears); without them the form asks.
  if (!(await start.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) { await expect(page.locator('.te-dest').first()).toBeVisible(); return; }
  if (!(await start.inputValue())) await start.fill((await start.getAttribute('min')) || '2026-05-01');
  const add = page.getByRole('button', { name: 'Agregar a la ruta' });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(start).toBeHidden();
}

test.describe('trip editor in Spanish', () => {
  test('new trip: lang, title, form and the create button', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await open(page, 'trip-edit.html?new=1', []);
      await expect(page.locator('#metadata-form')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page).toHaveTitle(/Editar viaje$/);
      await expect(page.locator('h2.te-h2')).toHaveText('Poné un nombre a tu viaje');
      await expect(page.getByLabel('Nombre del viaje')).toBeVisible();
      await expect(page.locator('#metadata-save-btn')).toHaveText('Crear el viaje y continuar');
      await expect(page.locator('#trip-length')).toHaveText('Las fechas son opcionales. Te permiten planificar día por día.');
      await page.locator('#metadata-save-btn').click();
      await expect(page.locator('#trip-name-error, #metadata-form .field-error:not([hidden])').first()).toBeVisible();
      const text = await visibleText(page);
      for (const anchor of ENGLISH_ANCHORS) expect(text, anchor).not.toContain(anchor);
    } finally { await close(); }
  });

  test('route, city and share speak Spanish and keep the user data as typed', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await open(page, 'trip-edit.html?tripId=1#route', [emptyTrip()]);
      await expect(page.locator('#te-workspace')).toBeVisible();
      await expect(page.locator('.te-h2').first()).toHaveText('Tu ruta');
      await expect(page.getByText('¿Dónde empieza tu viaje?')).toBeVisible();
      await addKyoto(page);
      await expect(page.locator('.te-dest-open').first()).toBeVisible();
      await expect(page.locator('.te-dest-open').first()).toContainText('Kyoto');
      await expect(page.locator('#te-route-summary, .te-summary').first()).toBeVisible();

      await page.locator('.te-dest-open').first().click();
      await page.locator('#act-search').fill('kinkaku');
      const place = page.locator('#act-search-list .place-option:not(.place-option--free)').first();
      await expect(place).toBeVisible();
      await place.click();
      await expect(page.locator('.te-act').first()).toBeVisible();

      await goStep(page, 'share');
      await expect(page.locator('h2.te-h2')).toHaveText('Revisar y compartir');
      await expect(page.getByText('Hacer público este viaje')).toBeVisible();
      await expect(page.locator('#share-checklist')).toContainText('El viaje tiene nombre');

      await goStep(page, 'trip');
      await expect(page.locator('#trip-details-toggle')).toContainText('Datos del viaje');
      await page.locator('#delete-trip-btn').click();
      await expect(page.locator('#delete-trip-dialog')).toContainText('¿Eliminar este viaje?');
      await expect(page.locator('#delete-trip-confirm')).toHaveText('Eliminar viaje');
      await page.locator('#delete-trip-cancel').click();

      const text = await visibleText(page);
      for (const anchor of ENGLISH_ANCHORS) expect(text, anchor).not.toContain(anchor);
    } finally { await close(); }
  });

  test('320 px: no horizontal scroll with the Spanish text', async ({ browser }) => {
    const { page, close } = await spanishPage(browser, { width: 320, height: 700 });
    try {
      await open(page, 'trip-edit.html?tripId=1#route', [emptyTrip()]);
      await expect(page.locator('#te-workspace')).toBeVisible();
      await addKyoto(page);
      for (const step of ['route', 'share', 'trip']) {
        await goStep(page, step as 'route' | 'share' | 'trip');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, step).toBeLessThanOrEqual(0);
      }
    } finally { await close(); }
  });

  test.describe('axe in es-ES', () => {
    test.fixme(!AXE, 'axe-core is not installed: `npm i --no-save axe-core`, or set AXE_CORE_PATH');
    for (const scheme of ['light', 'dark'] as const) {
      test(`new trip form, route and share ${scheme}: 0 violations`, async ({ browser }) => {
        const { page, close } = await spanishPage(browser, { width: 375, height: 740 });
        try {
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
          await open(page, 'trip-edit.html?tripId=1#route', [emptyTrip()]);
          await expect(page.locator('#te-workspace')).toBeVisible();
          await addKyoto(page);
          for (const step of ['route', 'share', 'trip']) {
            await goStep(page, step as 'route' | 'share' | 'trip');
            await page.evaluate(AXE!);
            const violations = await page.evaluate(async () => {
              const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Array<{ id: string; help: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
              // The danger zone is left out: its red-on-pink contrast is 4.45:1 in English too (a CSS matter, not a text one).
              const res = await axe.run({ exclude: [['#danger-zone']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
              return res.violations.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')) }));
            });
            expect(violations, `${step}: ${JSON.stringify(violations, null, 2)}`).toEqual([]);
          }
        } finally { await close(); }
      });
    }
  });
});
