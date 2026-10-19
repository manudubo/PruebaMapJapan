import { test, expect, type Page } from '@playwright/test';
import { mockSessionIdp } from '../e2e/fixtures/mockSessionIdp';
import { mockApi } from '../e2e/fixtures/mockApi';
import { stubMapThirdParty, stubWidgetApis } from '../e2e/fixtures/mockThirdParty';

const HINT = 'travelmap.auth.hint';
const ATTEMPT = 'travelmap.auth.recoveryAttempt';
const browserErrors = new WeakMap<Page, { uncaught: number; consoleErrors: number }>();

test.beforeEach(async ({ page }) => {
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  const errors = { uncaught: 0, consoleErrors: 0 };
  browserErrors.set(page, errors);
  page.on('pageerror', () => { errors.uncaught++; });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.consoleErrors++; });
});

test.afterEach(async ({ page }) => {
  console.log('browser errors', JSON.stringify(browserErrors.get(page)));
});

async function snapshot(page: Page, label: string) {
  const state = await page.evaluate(({ hint, attempt }) => ({
    path: location.pathname,
    hint: localStorage.getItem(hint) !== null,
    attemptedRecovery: sessionStorage.getItem(attempt) !== null,
    loginPrompt: !!document.querySelector('#dashboard-login-prompt:not([hidden])'),
    serviceWorker: !!navigator.serviceWorker?.controller,
  }), { hint: HINT, attempt: ATTEMPT });
  console.log(label, JSON.stringify(state));
}

async function setup(page: Page, blind: boolean) {
  const idp = await mockSessionIdp(page.context(), { alive: true, silentCheckBlind: blind });
  const calls = await mockApi(page);
  await page.context().addCookies([
    { name: 'pnk_session-user-1', value: '1', domain: 'localhost', path: '/' },
  ]);
  await page.addInitScript((key) => {
    localStorage.setItem(key, String(Date.now()));
  }, HINT);
  return { idp, calls };
}

test('control: iframe with SSO access keeps trips visible after reload', async ({ page }) => {
  const { idp } = await setup(page, false);
  await page.goto('dashboard.html');
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
  await expect(page.locator('#dashboard-login-prompt')).toBeHidden();
  await snapshot(page, 'control after reload');
  expect(idp.navigations).toEqual([]);
});

test('regression: blind iframe and live SSO must keep trips after successful recovery and reload', async ({ page }) => {
  const { idp, calls } = await setup(page, true);
  await page.goto('dashboard.html');
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
  await snapshot(page, 'first recovery succeeded');
  const before = calls.filter((c) => c.path === '/trips').length;
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/ready/);
  await snapshot(page, 'reload after recovery');
  console.log('network summary', JSON.stringify({
    ssoStillAlive: idp.alive,
    authorizations: idp.navigations,
    tripsBefore: before,
    tripsAfter: calls.filter((c) => c.path === '/trips').length,
  }));
  await expect(page.locator('#dashboard-login-prompt')).toBeHidden({ timeout: 2000 });
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
});

test('regression: existing account with passkey and no nudge cookie must not start another enrollment', async ({ page, context }) => {
  const idp = await mockSessionIdp(context, { alive: true });
  const calls = await mockApi(page, { me: { onboarding: { is_new: false } } });
  let credentialReads = 0;
  await context.route('**/account/credentials**', async (route) => {
    credentialReads++;
    await route.fulfill({ json: [{ type: 'webauthn-passwordless', userCredentialMetadatas: [{ id: 'synthetic-existing-passkey' }] }] });
  });
  const actions: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    const action = url.searchParams.get('kc_action');
    if (action) actions.push(action);
  });
  await page.goto('dashboard.html');
  await expect.poll(() => calls.filter((c) => c.path === '/users/me').length).toBeGreaterThan(0);
  await expect.poll(() => actions.length + credentialReads).toBeGreaterThan(0);
  console.log('passkey campaign', JSON.stringify({ actions, credentialReads, authorizations: idp.navigations }));
  expect(actions).not.toContain('webauthn-register-passwordless');
});

test('causal control: clearing only the attempt marker restores trips with the same live SSO', async ({ page }) => {
  const { idp } = await setup(page, true);
  await page.goto('dashboard.html');
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('#dashboard-login-prompt')).toBeVisible();
  // Diagnostic intervention, NOT a proposed product fix: re-enable one recovery.
  await page.evaluate((key) => sessionStorage.removeItem(key), ATTEMPT);
  await page.reload();
  await expect(page.getByText('Test Trip', { exact: true })).toBeVisible();
  await expect(page.locator('#dashboard-login-prompt')).toBeHidden();
  console.log('marker intervention', JSON.stringify({ ssoStillAlive: idp.alive, authorizations: idp.navigations }));
});

test('regression: editor login must terminate at the editor when the iframe cannot see SSO', async ({ page, context }) => {
  const { idp, calls } = await setup(page, true);
  let authorizations = 0;
  const paths: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname);
  });
  // Bound a real application redirect loop in the probe, without changing application code.
  await context.route('**/protocol/openid-connect/auth?**', async (route) => {
    const req = route.request();
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
      authorizations++;
      if (authorizations > 3) {
        await route.fulfill({ contentType: 'text/html', body: '<h1 id="probe-loop-stopped">Probe stopped the repeated login redirects</h1>' });
        return;
      }
    }
    await route.fallback();
  });
  await page.goto('trip-edit.html?tripId=1');
  await expect.poll(async () => authorizations > 3 || await page.locator('#te-workspace:not([hidden])').count()).toBeTruthy();
  console.log('editor redirects', JSON.stringify({ authorizations, paths, ssoStillAlive: idp.alive, apiReads: calls.map((c) => c.path) }));
  await expect(page.locator('#te-workspace')).toBeVisible({ timeout: 2000 });
  expect(authorizations).toBeLessThanOrEqual(1);
});

test('regression: signing in from a private trip must return to an authenticated trip', async ({ page }) => {
  const { idp, calls } = await setup(page, true);
  let successfulTokenExchanges = 0;
  page.on('response', (response) => {
    if (new URL(response.url()).pathname.endsWith('/openid-connect/token') && response.status() === 200) successfulTokenExchanges++;
  });
  await page.goto('trip.html?tripId=1');
  await expect(page.locator('#trip-login-btn')).toBeVisible();
  await page.locator('#trip-login-btn').click();
  await expect.poll(() => successfulTokenExchanges).toBeGreaterThan(0);
  await expect(page).toHaveURL(/trip\.html\?tripId=1$/);
  await expect.poll(async () => await page.locator('#trip-login-btn').isVisible()
    || await page.locator('#trip-title').textContent() === 'Test Trip').toBeTruthy();
  console.log('trip return-to', JSON.stringify({
    successfulTokenExchanges,
    authorizations: idp.navigations,
    apiReads: calls.map((c) => c.path),
    returnedSignedOut: await page.locator('#trip-login-btn').isVisible(),
  }));
  await expect(page.locator('#trip-login-btn')).toHaveCount(0);
  await expect(page.locator('#trip-title')).toHaveText('Test Trip');
});

test('control: private trip and editor load when the iframe can see SSO', async ({ page }) => {
  const { idp, calls } = await setup(page, false);
  await page.goto('trip.html?tripId=1');
  await expect(page.locator('#trip-title')).toHaveText('Test Trip');
  await expect(page.locator('#trip-login-btn')).toHaveCount(0);
  await page.goto('trip-edit.html?tripId=1');
  await expect(page.locator('#te-workspace')).toBeVisible();
  console.log('trip and editor control', JSON.stringify({ authorizations: idp.navigations, apiReads: calls.map((c) => c.path) }));
  expect(idp.navigations).toEqual([]);
});
