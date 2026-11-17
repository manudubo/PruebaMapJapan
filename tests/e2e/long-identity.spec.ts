import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockAuthFlows } from './fixtures/mockAuthFlows';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { MIN_TARGET } from './fixtures/mobile';

/**
 * A long identity (e-mail, name or username) must never push "Sign out" off the screen or make the
 * page scroll sideways. The identity comes from the fake IdP's token claims and from GET /users/me, so
 * every place that prints it is exercised at once: the dashboard greeting, the account page (where Sign
 * out lives on phones: the header no longer carries the name or Sign out, WP-18) and the "Verify your
 * email" screen.
 */

const IDENTITIES = {
  'long e-mail (45 chars)': 'firstname.lastname.longer@subdomain.example.com',
  'unbroken string (80 chars)': 'a'.repeat(80),
  'Japanese (40 wide glyphs)': '山田太郎山田太郎山田太郎山田太郎山田太郎山田太郎山田太郎山田太郎山田太郎山田太郎',
};
const WIDTHS = [320, 375, 390];
const SCHEMES = ['light', 'dark'] as const;
const LOCALES = ['en-US', 'es-ES'];

async function signedInAs(page: Page, identity: string, verified: boolean): Promise<void> {
  await mockKeycloakLoggedIn(page, {
    user: { sub: 'long-id-user', name: identity, email: identity, preferred_username: identity },
  });
  await stubMapThirdParty(page);
  await mockApi(page, {
    trips: [],
    me: { name: identity, email: identity },
    ...(verified ? {} : { verification: { verified: false } }),
  });
  // The verification screen asks for a code the moment it opens: POST /auth/email-verify/request.
  await mockAuthFlows(page);
}

async function expectFits(page: Page, signOutSelector: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'document.scrollWidth - innerWidth').toBeLessThanOrEqual(0);
  const signOut = page.locator(signOutSelector);
  await expect(signOut).toBeVisible();
  const box = (await signOut.boundingBox())!;
  const vw = await page.evaluate(() => window.innerWidth);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'Sign out right edge inside the viewport').toBeLessThanOrEqual(vw);
  expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET);
}

for (const locale of LOCALES) {
  test.describe(`long identity (${locale})`, () => {
    test.use({ locale });
    for (const [label, identity] of Object.entries(IDENTITIES)) {
      for (const width of WIDTHS) {
        for (const scheme of SCHEMES) {
          test(`${label} @ ${width}px ${scheme}: Sign out stays on screen on the account page and verify-email keeps its way out`, async ({ page }) => {
            await page.setViewportSize({ width, height: Math.round(width * 2.05) });
            await page.emulateMedia({ colorScheme: scheme });

            await signedInAs(page, identity, true);
            await page.goto('dashboard.html');
            await expect(page.locator('#dashboard-greeting')).toContainText(/Hello|Hola|My Trips|Mis viajes/);
            // The header is the theme button and the brand: no identity label, no Sign out (they live in the bar and on the account page).
            await expect(page.locator('travel-nav .nav-auth-user')).toBeHidden();
            await expect(page.locator('travel-nav .nav-auth-logout')).toBeHidden();
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, 'dashboard: document.scrollWidth - innerWidth').toBeLessThanOrEqual(0);
            // The full text stays available to assistive tech and on hover.
            await expect(page.locator('#dashboard-greeting')).toHaveAttribute('title', /\S/);

            // The account page: the long identity is printed in its header, right above Sign out.
            await page.goto('profile.html');
            await expect(page.locator('#btn-logout')).toBeVisible();
            await expectFits(page, '#btn-logout');

            await page.unrouteAll();
            await signedInAs(page, identity, false);
            await page.goto('dashboard.html');
            const verify = page.locator('#verify-email');
            await expect(verify).toBeVisible();
            await expect(verify).toContainText(identity.slice(0, 20));
            // The verify screen uses the focus layout (no navbar): the way out is its own "Use a different account".
            await expect(page.locator('travel-nav')).toBeHidden();
            await expectFits(page, '#verify-email-other-account');
          });
        }
      }
    }
  });
}
