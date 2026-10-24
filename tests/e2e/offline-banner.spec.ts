import { test, expect } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';

/**
 * OFFLINE-01: the shared offline banner (frontend/src/modules/offlineBanner.ts) says it in words, with the reason,
 * on every page that boots the shared bootstrap, and goes away when the connection is back.
 *
 * WRITTEN WITHOUT RUNNING (no browser stack in the session that added it): treat the first run as the check.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test offline-banner --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const PAGES = ['index.html', 'tokyo.html', 'recover.html'];

for (const path of PAGES) {
  test(`${path}: offline shows text and a reason in a status region, online hides it`, async ({ page, context }) => {
    await mockApi(page);
    await mockKeycloakLoggedOut(page);
    await page.goto(path);

    const banner = page.locator('#offline-banner');
    await expect(banner).toHaveAttribute('role', 'status');
    await expect(banner).toBeHidden(); // empty while online

    await context.setOffline(true);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('You are offline');
    await expect(banner).toContainText('no internet connection');
    // Not colour alone: an icon plus words.
    await expect(banner.locator('svg[aria-hidden="true"]')).toHaveCount(1);

    await context.setOffline(false);
    await expect(banner).toBeHidden();
  });
}
