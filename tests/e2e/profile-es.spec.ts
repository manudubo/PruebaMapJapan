import { test, expect, type Browser, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows } from './fixtures/mockAuthFlows';

/**
 * The profile page, the account deletion dialogs, the nav bar and the search bar in Spanish (I18N-01): only a
 * context created here asks for Spanish; the projects of playwright.config.ts stay on en-US and the other specs
 * keep asserting English. Hermetic (mocked Keycloak + API).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test profile-es --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const ENGLISH_ANCHORS = [
  'My Profile', 'Account Information', 'Change password', 'Add passkey', 'Your data', 'Download my data',
  'Delete my account', 'Sign out', 'Session', 'Skip to main content', 'Privacy', 'Loading passkeys',
];

async function spanishPage(browser: Browser, locale = 'es-AR', viewport?: { width: number; height: number }) {
  const context = await browser.newContext({ locale, storageState: { cookies: [], origins: [] }, ...(viewport ? { viewport } : {}) });
  const page = await context.newPage();
  return { page, close: () => context.close() };
}

async function openProfile(page: Page): Promise<void> {
  await mockKeycloakLoggedIn(page);
  await mockAccountCredentials(page, { passkeys: 1, passwords: 1 });
  await mockApi(page, {});
  await mockAuthFlows(page, {});
  await page.goto('profile.html');
  await expect(page.locator('#profile-email')).toHaveText('test@example.com');
  await expect(page.locator('#btn-delete-account')).toBeEnabled();
}

test.describe('profile in Spanish', () => {
  test('lang, title, sections, passkey list and no English left in the page body', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await openProfile(page);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page).toHaveTitle('Mi perfil');
      await expect(page.getByRole('heading', { name: 'Información de la cuenta' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible();
      await expect(page.locator('#btn-export')).toHaveText('Descargar mis datos');
      await expect(page.locator('#btn-delete-account')).toHaveText('Eliminar mi cuenta…');
      await expect(page.locator('#passkey-list .passkey-item [data-passkey-delete]').first()).toHaveText('Eliminar');
      const body = await page.locator('#main-content, .skip-link, .site-footer').allInnerTexts();
      for (const word of ENGLISH_ANCHORS) expect(body.join('\n'), `"${word}" is still English`).not.toMatch(new RegExp(`\\b${word}\\b`));
    } finally {
      await close();
    }
  });

  test('the nav bar and the search bar speak Spanish and declare it', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await openProfile(page);
      const nav = page.locator('travel-nav');
      await expect(nav).toHaveAttribute('lang', 'es');
      await expect(nav.getByRole('link', { name: 'Mis viajes' })).toBeVisible();
      await expect(nav.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
      await expect(nav.getByRole('button', { name: /^Cambiar al modo (oscuro|claro)$/ })).toBeVisible();
      await expect(page.locator('search-bar')).toHaveAttribute('lang', 'es');
      await expect(page.locator('search-bar input.search-input')).toHaveAttribute('placeholder', /^Buscá en /);
    } finally {
      await close();
    }
  });

  test('the delete dialogs are Spanish and leave nothing deleted when cancelled', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await openProfile(page);
      await page.locator('#btn-delete-account').click();
      const dialog = page.getByRole('alertdialog', { name: '¿Eliminar tu cuenta?' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Descargar mis datos (JSON)' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Continuar y volver a iniciar sesión' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await close();
    }
  });

  test('320 px: Spanish text does not overflow horizontally', async ({ browser }) => {
    const { page, close } = await spanishPage(browser, 'es-ES', { width: 320, height: 700 });
    try {
      await openProfile(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    } finally {
      await close();
    }
  });
});

test.describe('account-deleted page in Spanish', () => {
  test('heading, both states', async ({ browser }) => {
    const { page, close } = await spanishPage(browser);
    try {
      await page.goto('account-deleted.html');
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('#deleted-title')).toHaveText('Tu cuenta fue eliminada');
      await expect(page.locator('#deleted-done')).toBeVisible();
      await page.goto('account-deleted.html?pending=1');
      await expect(page.locator('#deleted-pending')).toContainText('Tu cuenta se cerró');
    } finally {
      await close();
    }
  });
});

test.describe('profile keeps English by default', () => {
  test('an en-US browser gets lang="en", English text and an English nav bar', async ({ browser }) => {
    const { page, close } = await spanishPage(browser, 'en-US');
    try {
      await openProfile(page);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('#btn-delete-account')).toHaveText('Delete my account…');
      await expect(page.locator('travel-nav').getByRole('link', { name: 'My Trips' })).toBeVisible();
      await expect(page.locator('travel-nav')).toHaveAttribute('lang', 'en');
    } finally {
      await close();
    }
  });
});
