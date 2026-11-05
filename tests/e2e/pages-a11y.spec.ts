import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { mockAccountCredentials, mockAuthFlows } from './fixtures/mockAuthFlows';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { japanTrip, routeOwnerTrip } from './fixtures/mockTripView';

/**
 * @qa-noauth Safety net for the UI modernization: axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa) on
 * the pages no other axe spec reaches: dashboard (with trips), profile, privacy, recover (first step),
 * the trip overview (trip.html with a mocked trip) and account-deleted (both states). Phone (390x844)
 * and desktop (1280x800), light and dark. Keycloak, API and tiles are mocked; the strict
 * "unmodelled route" guard of mockApi stays on. The editor, onboarding, verify and the other recover
 * steps are in editor-a11y.spec.ts and registration-ui-a11y.spec.ts.
 *
 * axe-core is not a dependency of tests/ (CI installs it with `npm i --no-save axe-core`); point
 * AXE_CORE_PATH at an axe.min.js to run it elsewhere.
 *
 *   cd tests && SKIP_REAL_AUTH=1 AXE_CORE_PATH=<axe.min.js> npx playwright test pages-a11y --project=chromium
 */

function loadAxe(): string | null {
  const candidates: string[] = [];
  if (process.env['AXE_CORE_PATH']) candidates.push(process.env['AXE_CORE_PATH']);
  try {
    candidates.push(require.resolve('axe-core/axe.min.js'));
  } catch {
    // not installed
  }
  for (const file of candidates) {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      // try the next
    }
  }
  return null;
}
const AXE = loadAxe();
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/**
 * Rules known to fail today, per state name. Keep empty: record a finding here only with a comment
 * naming the violation and a TODO, so the restyle work removes the entry. Format: { 'state/scheme': ['rule-id'] }.
 */
const KNOWN_ISSUES: Record<string, string[]> = {
  // TODO(restyle): account-deleted.html in dark mode: the footer link `a[href$="privacy.html"]` keeps the
  // browser default #0000ee on #1c1c1e (contrast 1.81, needs 4.5). Remove these two entries once fixed.
  'account-deleted/dark': ['color-contrast'],
  'account-deleted-pending/dark': ['color-contrast'],
};

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

const STATES: State[] = [
  {
    name: 'dashboard',
    open: async (page) => {
      await mockKeycloakLoggedIn(page);
      await mockApi(page, { trips: [japanTrip()] });
      await stubMapThirdParty(page);
      await page.goto('dashboard.html');
      await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)')).toHaveCount(1);
    },
  },
  {
    name: 'profile',
    open: async (page) => {
      await mockKeycloakLoggedIn(page);
      await mockAccountCredentials(page, { passkeys: 1, passwords: 1 });
      await mockApi(page);
      await mockAuthFlows(page, {});
      await page.goto('profile.html');
      await expect(page.locator('#profile-email')).toHaveText('test@example.com');
      await expect(page.locator('#btn-delete-account')).toBeEnabled();
    },
  },
  {
    name: 'privacy',
    open: async (page) => {
      await mockKeycloakLoggedOut(page);
      await page.goto('privacy.html');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    },
  },
  {
    name: 'recover',
    open: async (page) => {
      await mockKeycloakLoggedOut(page);
      await mockAuthFlows(page, {});
      await page.goto('recover.html?email=ana%40example.com');
      await expect(page.locator('#recover-email')).toBeVisible();
    },
  },
  {
    name: 'trip-view',
    open: async (page) => {
      await mockKeycloakLoggedIn(page);
      await mockApi(page);
      await stubMapThirdParty(page);
      await routeOwnerTrip(page, japanTrip());
      await page.goto('trip.html?tripId=11');
      await expect(page.locator('#overview-cities .city-card')).toHaveCount(5);
      await expect(page.locator('#map .leaflet-marker-icon.custom-marker').first()).toBeVisible();
    },
  },
  {
    name: 'account-deleted',
    open: async (page) => {
      await mockKeycloakLoggedOut(page);
      await page.goto('account-deleted.html');
      await expect(page.locator('#deleted-done')).toBeVisible();
    },
  },
  {
    name: 'account-deleted-pending',
    open: async (page) => {
      await mockKeycloakLoggedOut(page);
      await page.goto('account-deleted.html?pending=1');
      await expect(page.locator('#deleted-pending')).toBeVisible();
    },
  },
];

interface Violation {
  id: string;
  impact: string;
  help: string;
  nodes: string[];
}

test.describe('@qa-noauth page accessibility (axe)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.fixme(!AXE, 'axe-core is not installed: `npm i --no-save axe-core` in tests/, or set AXE_CORE_PATH');

  for (const state of STATES) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const [width, height] of [[390, 844], [1280, 800]] as const) {
        test(`${state.name} ${scheme} ${width}px: 0 violations`, async ({ page }) => {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
          await state.open(page);

          await page.evaluate(AXE!);
          const found = await page.evaluate(async (tags): Promise<Violation[]> => {
            const axe = (window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: Array<{ id: string; impact: string; help: string; nodes: Array<{ target: string[]; any: Array<{ message: string }> }> }> }> } }).axe;
            const res = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
            return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.any[0]?.message ?? ''}`) }));
          }, TAGS);
          const known = KNOWN_ISSUES[`${state.name}/${scheme}`] ?? [];
          const violations = found.filter((v) => !known.includes(v.id));
          expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
        });
      }
    }
  }
});
