import { test, expect } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';

/**
 * The footer language selector (I18N-01): a real <select> labelled "Language / Idioma", 44 px, square, that saves the
 * choice and reloads. OUTLINE: written against mocked Keycloak and tiles only, and not run in CI yet (the owner runs it).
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
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await select.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('0px');
    await select.focus();
    await page.keyboard.press('ArrowDown'); // native select: changes the value, and the page reloads in Spanish
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('present on profile.html and dashboard.html too (TODO: needs mockKeycloakLoggedIn and mockApi)', async () => {
    test.fixme(true, 'outline: add once the owner confirms the footer placement');
  });

  test('login redirect carries ui_locales (TODO: needs a Keycloak authorize-URL capture)', async () => {
    test.fixme(true, 'outline: click Sign in with es chosen and assert ui_locales=es on the authorize request');
  });
});
