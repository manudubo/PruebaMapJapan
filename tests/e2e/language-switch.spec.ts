import { test, expect, type Request } from '@playwright/test';
import { readFileSync } from 'fs';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows } from './fixtures/mockAuthFlows';
import { stubMapThirdParty } from './fixtures/mockThirdParty';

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

/**
 * The footer language selector (I18N-01): a real <select> labelled "Language / Idioma", 44 px, square, that saves the
 * choice and reloads. Fakes only (mocked Keycloak, API and tiles). The axe test needs axe-core (`npm i --no-save axe-core` in tests/, or AXE_CORE_PATH).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test language-switch --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('language selector', () => {
  test.beforeEach(async ({ page }) => {
    await mockKeycloakLoggedOut(page);
    await stubMapThirdParty(page);
  });

  test('English browser: selector shows English, choosing Español reloads the page in Spanish and survives a reload', async ({ page }) => {
    await page.goto('index.html');
    const select = page.getByLabel('Language / Idioma');
    await expect(select).toHaveValue('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await Promise.all([page.waitForNavigation(), select.selectOption('es')]);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByLabel('Language / Idioma')).toHaveValue('es');
    await expect(page.getByRole('link', { name: 'Privacidad' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('travelmap.locale'))).toBe('es');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('a saved choice beats the browser language', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('travelmap.locale', 'en'));
    await page.goto('index.html'); // run this project with locale es-AR
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('target size, square corners and keyboard', async ({ page }) => {
    await page.goto('index.html');
    const select = page.getByLabel('Language / Idioma');
    const box = await select.boundingBox();
    // --jp-control-h (docs/practices/controls.md): 40px with a mouse, 44px on touch (core.css, pointer: coarse).
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    expect(await select.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('0px');
    await select.focus();
    await page.keyboard.press('ArrowDown'); // native select: changes the value, and the page reloads in Spanish
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('login redirect carries ui_locales of the chosen language, and follows a later choice', async ({ page }) => {
    await mockApi(page, {});
    const isAuthorize = (r: Request) =>
      r.isNavigationRequest() && r.frame() === page.mainFrame() && r.url().includes('/protocol/openid-connect/auth') && !r.url().includes('prompt=none');
    // Seed only the first load: an init script runs on every navigation and would overwrite the later choice.
    await page.addInitScript(() => {
      if (localStorage.getItem('travelmap.locale') === null) localStorage.setItem('travelmap.locale', 'es');
    });
    await page.goto('dashboard.html');
    const es = page.waitForRequest(isAuthorize);
    await page.locator('#auth-login-prompt-btn').click();
    expect(new URL((await es).url()).searchParams.get('ui_locales')).toBe('es');

    // The first click left the app for the Keycloak origin: come back before choosing, so the choice is stored
    // under the app's origin (localStorage is per origin).
    await page.goto('dashboard.html');
    await page.evaluate(() => localStorage.setItem('travelmap.locale', 'en'));
    await page.goto('dashboard.html');
    const en = page.waitForRequest(isAuthorize);
    await page.locator('#auth-login-prompt-btn').click();
    expect(new URL((await en).url()).searchParams.get('ui_locales')).toBe('en');
  });

  test('axe: the selector in the footer has no violations (light and dark)', async ({ page }) => {
    test.fixme(!AXE, 'axe-core is not installed: `npm i --no-save axe-core` in tests/, or set AXE_CORE_PATH');
    await page.goto('index.html');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.evaluate(AXE!);
      const found = await page.evaluate(async (tags) => {
        const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
        const res = await axe.run({ include: [['.language-switch']] }, { runOnly: { type: 'tag', values: tags } });
        return res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      }, TAGS);
      expect(found, `${scheme}: ${found.join('; ')}`).toEqual([]);
    }
  });
});

test.describe('language selector on signed-in pages', () => {
  test.beforeEach(async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await mockAccountCredentials(page, { passkeys: 1, passwords: 1 });
    await mockApi(page, {});
    await mockAuthFlows(page, {});
  });

  test('profile.html: reachable, and choosing Español translates the page and keeps <html lang>', async ({ page }) => {
    await page.goto('profile.html');
    await expect(page.locator('#profile-email')).toHaveText('test@example.com');
    // Two selectors since WP-05 (F13): one in the profile content, one in the footer. Both are labelled the same.
    await expect(page.getByLabel('Language / Idioma')).toHaveCount(2);
    await expect(page.locator('.site-footer').getByLabel('Language / Idioma')).toHaveValue('en');
    const select = page.locator('main').getByLabel('Language / Idioma');
    await expect(select).toHaveValue('en');
    await Promise.all([page.waitForNavigation(), select.selectOption('es')]);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page).toHaveTitle('Mi perfil');
    await expect(page.getByRole('heading', { name: 'Información de la cuenta' })).toBeVisible();
  });

  test('dashboard.html: the same select is in the footer', async ({ page }) => {
    await page.goto('dashboard.html');
    await expect(page.locator('.site-footer').getByLabel('Language / Idioma')).toBeVisible();
  });
});
