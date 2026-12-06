import { test, expect } from '@playwright/test';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';

/**
 * V4-05: navigating between pages (cross-document view transitions) and switching in-page views must not leave an
 * unhandled promise rejection or an uncaught error in the console. Production showed "InvalidStateError / AbortError:
 * Transition was skipped" on navigation.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test no-unhandled-rejections --project=chromium
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('navigating between pages raises no pageerror and no unhandled rejection', async ({ page }) => {
  await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`${e.name}: ${e.message}`));
  // The log survives navigations in sessionStorage; each document appends what it saw.
  await page.addInitScript(() => {
    window.addEventListener('unhandledrejection', (ev) => {
      const r = ev.reason as { name?: string; message?: string } | undefined;
      try {
        const prev = JSON.parse(sessionStorage.getItem('__rej') ?? '[]') as string[];
        prev.push(`${r?.name ?? 'rejection'}: ${r?.message ?? String(ev.reason)}`);
        sessionStorage.setItem('__rej', JSON.stringify(prev));
      } catch { /* storage unavailable */ }
    });
  });
  for (const path of ['tokyo.html', 'kyoto.html', 'osaka.html', 'tokyo.html']) {
    await page.goto(path);
    await expect(page.locator('#map.leaflet-container')).toBeVisible();
  }
  await page.goBack();
  await page.goForward();
  const seen = await page.evaluate(() => sessionStorage.getItem('__rej'));
  if (seen) problems.push(...(JSON.parse(seen) as string[]));
  expect(problems).toEqual([]);
});
