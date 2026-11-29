import { expect, test, type Page } from '@playwright/test';
import { mockKeycloakLoggedOut } from './mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './mockThirdParty';
import { barBoxes, type LayoutTheme } from './layoutAssertions';

/**
 * Opens the styleguide (frontend/dev/styleguide.html) at a width and theme and waits until it is painted and still. Shared by
 * styleguide.spec.ts (layout and axe) and visual.spec.ts (screenshots).
 *
 * The page lives only in a build made with VITE_STYLEGUIDE=1; any other build answers with the SPA fallback (the landing page,
 * status 200), so the page is recognised by its own root element and the test is marked fixme with the reason, not failed.
 */
export const STYLEGUIDE_PATH = 'dev/styleguide.html';

export async function openStyleguide(page: Page, width: number, theme: LayoutTheme): Promise<void> {
  await page.setViewportSize({ width, height: width >= 1280 ? 900 : width >= 768 ? 1024 : 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await page.goto(STYLEGUIDE_PATH);
  const built = (await page.locator('#sg-root').count()) > 0;
  test.fixme(!built, 'this build has no styleguide page: build with VITE_STYLEGUIDE=1 (docs/practices/visual-baselines.md)');
  await expect(page.locator('html')).toHaveAttribute('data-styleguide-ready', '1');
  await page.locator('travel-nav').waitFor({ state: 'attached' });
  await page.locator('#theme-select').waitFor({ state: 'attached' });
  if (width > 640) await expect.poll(async () => (await barBoxes(page).catch(() => [])).length, { timeout: 15000 }).toBeGreaterThan(1);
  await page.evaluate(() => document.fonts.ready);
  const applied = await page.evaluate(() => document.documentElement.getAttribute('data-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  expect(applied, 'the colour scheme was not applied: the dark run would test the light page').toBe(theme);
}
