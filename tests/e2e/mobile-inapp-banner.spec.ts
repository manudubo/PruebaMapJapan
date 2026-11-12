import { test, expect } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { IN_APP_USER_AGENTS } from './fixtures/compat';
import { phoneViewport } from './fixtures/mobile';

/**
 * Package J: the in-app browser notice. Informative only: it never blocks the page or the sign-in link, copy and
 * dismiss work, and the dismissal sticks across a reload.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-inapp-banner --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] }, userAgent: IN_APP_USER_AGENTS.instagramIos });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phoneViewport(390));
  await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
});

const banner = (page: import('@playwright/test').Page) => page.locator('[data-testid="inapp-banner"]');

test('the notice is a status region with accessible 44px actions and square corners', async ({ page }) => {
  await page.goto('index.html');
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toHaveAttribute('role', 'status');
  await expect(banner(page)).toContainText('Open this link in your browser');
  expect(await banner(page).evaluate((el) => getComputedStyle(el).borderRadius)).toBe('0px');
  for (const b of await banner(page).getByRole('button').all()) {
    const box = await b.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('it does not block the page: the navigation is still usable', async ({ page }) => {
  await page.goto('index.html');
  await expect(banner(page)).toBeVisible();
  await expect(page.locator('travel-nav')).toBeVisible();
});

test('Copy link reports the result in words', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await page.goto('index.html');
  await banner(page).getByRole('button', { name: 'Copy link' }).click();
  await expect(banner(page)).toContainText(/Link copied|Could not copy the link/);
});

test('Dismiss removes the notice and it stays away after a reload', async ({ page }) => {
  await page.goto('index.html');
  await banner(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('travel-nav')).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test.describe('regular mobile Safari', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
  test('gets no notice', async ({ page }) => {
    await page.goto('index.html');
    await expect(page.locator('travel-nav')).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });
});
