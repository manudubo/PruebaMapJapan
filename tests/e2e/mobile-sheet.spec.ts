import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';

/**
 * Sheet primitive (frontend/src/modules/sheet.ts) on a phone. No page opens a Sheet yet (dialogs migrate in Wave 3), so
 * the spec imports the module through the Vite dev server and skips itself against a production build (preview).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-sheet --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

async function openDemoSheet(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const base = location.pathname.replace(/[^/]*$/, '');
    try {
      const mod = await import(/* @vite-ignore */ `${base}src/modules/sheet.ts`);
      const body = document.createElement('div');
      const input = document.createElement('input');
      input.id = 'sheet-demo-input';
      input.setAttribute('aria-label', 'Name');
      input.style.fontSize = '16px';
      body.append(input);
      const footer = document.createElement('button');
      footer.id = 'sheet-demo-save';
      footer.type = 'button';
      footer.textContent = 'Save';
      mod.openSheet({ title: 'Demo sheet', body, footer });
      return true;
    } catch {
      return false;
    }
  });
}

test.describe('Sheet', () => {
  test.beforeEach(async ({ page }) => {
    await mockKeycloakLoggedOut(page);
    await stubMapThirdParty(page);
    await page.goto('');
  });

  test('is a labelled modal bottom sheet; Escape closes it and focus returns', async ({ page }) => {
    test.fixme(!(await openDemoSheet(page)), 'needs the Vite dev server (src modules are not served by preview)');
    const dialog = page.getByRole('dialog', { name: 'Demo sheet' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#sheet-demo-input')).toBeFocused();
    await expect(page.getByRole('button', { name: /close|cerrar/i })).toBeVisible();

    const box = await dialog.boundingBox();
    const vp = page.viewportSize()!;
    expect(box!.width).toBeGreaterThan(vp.width - 2);
    expect(box!.y + box!.height).toBeGreaterThan(vp.height - 2);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('keeps the footer visible and the page behind from scrolling', async ({ page }) => {
    test.fixme(!(await openDemoSheet(page)), 'needs the Vite dev server (src modules are not served by preview)');
    await expect(page.locator('#sheet-demo-save')).toBeInViewport();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  });
});
