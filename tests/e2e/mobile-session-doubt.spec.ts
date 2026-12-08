import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mockTripStore, emptyTrip } from './fixtures/mockTripStore';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockSessionIdp, type SessionIdp } from './fixtures/mockSessionIdp';
import { apiError } from './fixtures/contracts';
import { signedInMarker, signInControl } from './fixtures/sessionControls';

/**
 * A 401 while Keycloak does not answer is NOT a dead session (no connection is not a dead session): the page must not
 * say "Your session ended" under a header that still says signed in (D-06; found by journey 7 of the real-stack
 * journeys). It says it cannot confirm the session, keeps the session as it is, and asks again by itself (3 s, 10 s,
 * 30 s). Against the stateful fake IdP (fixtures/mockSessionIdp.ts: `down`, `alive`), on a phone and a wide screen.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-session-doubt --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const VIEWPORTS = [
  { label: 'phone', size: { width: 390, height: 844 } },
  { label: 'wide', size: { width: 1280, height: 800 } },
] as const;

const DOUBT = '#session-doubt-notice';
const ENDED = '#session-ended-notice';

/**
 * Signed in in the trip editor, the delete confirmation open; then Keycloak goes down and DELETE /trips/1 answers 401.
 * (Creating a trip no longer stops on the dashboard: the optimistic create hands over to the editor, whose own
 * "Can't reach the sign-in service" page covers that case. Delete keeps the person on the page, which is what this
 * invariant needs.)
 */
async function openThenLoseTheIdp(page: Page, context: BrowserContext, size: { width: number; height: number }): Promise<SessionIdp> {
  await page.setViewportSize(size);
  await context.addCookies([{ name: 'pnk_session-user-1', value: '1', domain: 'localhost', path: '/' }]);
  const idp = await mockSessionIdp(context, { alive: true });
  await stubMapThirdParty(page);
  await mockTripStore(page, { trips: [emptyTrip()] });
  await page.route('**/api/trips/1', (route) => (route.request().method() === 'DELETE' ? route.fulfill(apiError('unauthorizedInvalid')) : route.fallback()));
  await page.goto('trip-edit.html?tripId=1#trip');
  await expect(page.locator('#te-workspace')).toBeVisible({ timeout: 15_000 });
  await expect(signedInMarker(page)).toBeVisible();
  await page.locator('#delete-trip-btn').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  idp.down = true;
  await page.locator('#delete-trip-confirm').click();
  return idp;
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.label}: Keycloak down while the API answers 401`, () => {
    test('says it cannot confirm the session, not "session ended"; the header stays signed in', async ({ page, context }) => {
      await openThenLoseTheIdp(page, context, vp.size);
      const doubt = page.locator(DOUBT);
      await expect(doubt).toBeVisible({ timeout: 15_000 });
      await expect(doubt).toContainText("We can't confirm your session");
      await expect(doubt.getByRole('button', { name: 'Retry' })).toBeVisible();
      await expect(page.locator(ENDED)).toHaveCount(0);
      await expect(signedInMarker(page)).toBeVisible(); // invariant: no "session ended" beside a signed-in header
      await expect(page.locator('#te-workspace')).toBeVisible();
    });

    test('Keycloak comes back and the session is dead: within the retry window, the guest header AND the session notice at once', async ({ page, context }) => {
      const idp = await openThenLoseTheIdp(page, context, vp.size);
      await expect(page.locator(DOUBT)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(ENDED)).toHaveCount(0);

      idp.alive = false;
      idp.down = false;
      // The next automatic retry (3 s, 10 s, 30 s) gets the refusal: both appear together, the doubt notice goes.
      await expect(page.locator(ENDED)).toBeVisible({ timeout: 40_000 });
      await expect(signInControl(page)).toBeVisible();
      await expect(signedInMarker(page)).toBeHidden();
      await expect(page.locator(DOUBT)).toHaveCount(0);
      await expect(page.locator(ENDED)).toContainText('Your session ended. Sign in to continue.');
      // WP-03 phone rule intact: no Sign in inside the notice where the bar has it, one inside it where there is no bar.
      if (vp.label === 'phone') await expect(page.locator(ENDED).getByRole('button', { name: 'Sign in' })).toHaveCount(0);
      else await expect(page.locator(ENDED).getByRole('button', { name: 'Sign in' })).toBeVisible();
    });

    test('Keycloak comes back and the session is alive: the doubt notice clears, the session is kept', async ({ page, context }) => {
      const idp = await openThenLoseTheIdp(page, context, vp.size);
      await expect(page.locator(DOUBT)).toBeVisible({ timeout: 15_000 });
      idp.down = false;
      await expect(page.locator(DOUBT)).toHaveCount(0, { timeout: 40_000 });
      await expect(page.locator(ENDED)).toHaveCount(0);
      await expect(signedInMarker(page)).toBeVisible();
      await expect(page.locator('#te-workspace')).toBeVisible();
    });

    test('the Retry button asks now', async ({ page, context }) => {
      const idp = await openThenLoseTheIdp(page, context, vp.size);
      const doubt = page.locator(DOUBT);
      await expect(doubt).toBeVisible({ timeout: 15_000 });
      idp.down = false;
      await doubt.getByRole('button', { name: 'Retry' }).click();
      await expect(doubt).toHaveCount(0, { timeout: 10_000 });
      await expect(signedInMarker(page)).toBeVisible();
    });
  });
}
