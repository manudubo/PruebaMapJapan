import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';

// P2: an anonymous visitor of a public page with no session hint costs Keycloak nothing (no
// keycloak-js chunk, no iframe, no request); the session is looked up when they press Sign in.
// Everyone with a hint, on an account page, or back from a login keeps the previous behaviour.
// Hermetic: Keycloak and the API are mocked.

const HINT_KEY = 'travelmap.auth.hint';

/** Everything the page asks of Keycloak or of its adapter chunk, recorded from the first request. */
function watchKeycloak(page: Page): { realms: string[]; chunk: string[] } {
  const seen = { realms: [] as string[], chunk: [] as string[] };
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/realms/')) seen.realms.push(url);
    if (/\/assets\/keycloak-[^/]*\.js/.test(url)) seen.chunk.push(url);
  });
  return seen;
}

async function plantSessionHint(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    try {
      window.localStorage.setItem(key, String(Date.now()));
    } catch {
      /* blocked storage: the spec then fails on its own assertion */
    }
  }, HINT_KEY);
}

test.describe('Anonymous public page: no Keycloak on the critical path', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await mockKeycloakLoggedOut(page);
    await mockApi(page);
  });

  test('a cold anonymous city load makes zero Keycloak requests and loads no keycloak-js', async ({ page }) => {
    const seen = watchKeycloak(page);
    await page.goto('tokyo.html');
    await expect(page.locator('travel-nav .nav-auth-login')).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(seen.realms).toEqual([]);
    expect(seen.chunk).toEqual([]);
    // Still a working page: the demo itinerary and the map are there.
    await expect(page.locator('#map')).toBeVisible();
  });

  test('Sign in loads keycloak-js and goes to the authorize endpoint with PKCE and a registered return page', async ({ page }) => {
    const seen = watchKeycloak(page);
    await page.goto('tokyo.html');
    await page.locator('travel-nav .nav-auth-login').click();
    await page.waitForURL(/\/realms\/japan-trip\/protocol\/openid-connect\/auth\?/);

    const url = new URL(page.url());
    expect(url.searchParams.get('client_id')).toBe('japan-trip-frontend');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toMatch(/dashboard\.html$/);
    expect(seen.chunk.length).toBeGreaterThan(0);
  });
});

test.describe('The session check still runs where it did before', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('with a session hint a public page checks the session and shows the user', async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await mockApi(page);
    await plantSessionHint(page);
    const seen = watchKeycloak(page);

    await page.goto('tokyo.html');
    await expect(page.locator('travel-nav .nav-auth-user')).toContainText('Test');
    await expect(page.locator('travel-nav .nav-auth-login')).toBeHidden();
    expect(seen.realms.length).toBeGreaterThan(0);
    expect(seen.chunk.length).toBeGreaterThan(0);
  });

  test('without a hint an account page still checks the session', async ({ page }) => {
    await mockKeycloakLoggedIn(page);
    await mockApi(page);
    const seen = watchKeycloak(page);

    await page.goto('dashboard.html');
    await expect(page.locator('travel-nav .nav-auth-user')).toContainText('Test');
    expect(seen.realms.some((u) => u.includes('/protocol/openid-connect/auth'))).toBe(true);
  });

  test('the return from a login (code and state in the URL) is processed even without a hint', async ({ page }) => {
    await mockKeycloakLoggedOut(page);
    await mockApi(page);
    const seen = watchKeycloak(page);

    // A forged callback has no stored state, so keycloak-js ignores it: what matters here is that the
    // page DID hand the URL to keycloak-js (the chunk loaded) instead of skipping the check.
    await page.goto('tokyo.html#code=forged&state=not-a-real-state&session_state=x');
    await expect(page.locator('travel-nav .nav-auth-login')).toBeVisible();
    await expect.poll(() => seen.chunk.length).toBeGreaterThan(0);
  });
});
