import { expect, type Page } from '@playwright/test';
import { mockApi } from './mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './mockKeycloak';
import { mockOpenMeteo } from './mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './mockThirdParty';
import { mockTripStore, emptyTrip } from './mockTripStore';
import { activeTrip, japanTrip, routeOwnerTrip, undatedTrip, upcomingTrip } from './mockTripView';
import { barBoxes, type LayoutTheme } from './layoutAssertions';

/**
 * The pages ui-layout-lint.spec.ts checks and ui-review-shots.spec.ts photographs, with hermetic mocks (Keycloak, API, tiles,
 * weather). Dates are relative to today on purpose and each page asserts its own precondition, so a fixture that drifts into a
 * different screen fails loudly (ui-layout-review.md rule 9).
 */

export interface PageCase {
  name: string;
  signedIn: boolean;
  open: (page: Page) => Promise<void>;
  /** Selectors of the top-level blocks that must share the page container's edges, by width. */
  edges: (width: number) => string[];
  /** Extra right-edge-only group (the map pane ends where the blocks end). */
  rightEdges?: (width: number) => string[] | null;
}

async function common(page: Page, signedIn: boolean): Promise<void> {
  if (signedIn) await mockKeycloakLoggedIn(page); else await mockKeycloakLoggedOut(page);
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
}

export const PAGES: PageCase[] = [
  {
    name: 'landing (signed out)',
    signedIn: false,
    open: async (page) => {
      await common(page, false);
      await mockApi(page, {});
      await page.goto('index.html');
      await expect(page.locator('#landing-hero')).toBeVisible();
    },
    edges: () => ['#landing-hero', '.landing-points', '#demo'],
  },
  {
    name: 'dashboard (banner trip + card trips)',
    signedIn: true,
    open: async (page) => {
      await common(page, true);
      // activeTrip is dated around today (banner), upcomingTrip and undatedTrip become cards: never an absolute date.
      await mockApi(page, { trips: [activeTrip, upcomingTrip(5), undatedTrip] });
      await page.goto('dashboard.html');
      await expect(page.locator('#today-widget'), 'fixture drift: an in-progress trip must show the banner').toBeVisible();
      await expect(page.locator('#trips-grid .trip-card'), 'fixture drift: an upcoming and an undated trip must show as cards').toHaveCount(2);
    },
    edges: () => ['.dashboard-header', '#today-widget', '#trips-grid'],
  },
  {
    name: 'trip page, city view',
    signedIn: true,
    open: async (page) => {
      await common(page, true);
      const trip = japanTrip();
      await mockApi(page, { trips: [trip] });
      await routeOwnerTrip(page, trip);
      await page.goto('trip.html?tripId=11&destIndex=1');
      await expect(page.locator('#trip-docs')).toBeVisible();
      await expect(page.locator('#offline-trip')).toBeVisible();
      await expect(page.locator('#trip-weather')).toBeVisible();
      await expect(page.locator('#view-city .legend-item').first()).toBeVisible();
    },
    // From 1024 px the day bar belongs to the list pane and the map owns the right pane: only the map's right edge stands for it.
    edges: (w) => ['#trip-header', '#dest-tabs', ...(w >= 1024 ? [] : ['#day-selector']), '#trip-weather', '#trip-feed', '#offline-trip', '#trip-docs', '.site-footer'],
    rightEdges: (w) => (w >= 1024 ? ['#dest-tabs', '#city-map-slot'] : null),
  },
  {
    name: 'profile',
    signedIn: true,
    open: async (page) => {
      await common(page, true);
      await mockApi(page, { trips: [] });
      await page.goto('profile.html');
      await expect(page.locator('.profile-section').first()).toBeVisible();
    },
    edges: () => ['.profile-header', 'section.profile-section', '.profile-language', '.profile-appearance'],
  },
  {
    name: 'editor, route view',
    signedIn: true,
    open: async (page) => {
      await common(page, true);
      await mockTripStore(page, { trips: [emptyTrip()] });
      await page.goto('trip-edit.html?tripId=1#route');
      await expect(page.locator('#te-workspace')).toBeVisible();
    },
    edges: () => ['.te-bar', '#te-workspace'],
  },
];

/** The mocked sign-in settles after a redirect or two; wait for the bar (wide) or the footer before measuring. */
export async function settle(page: Page, signedIn: boolean): Promise<void> {
  await page.locator('travel-nav').waitFor({ state: 'attached' });
  // Public pages carry the theme select in the footer, the profile in its own section; the other account pages keep a compact footer.
  await page.locator('#theme-select, #theme-select-account, .site-footer[data-compact], #te-workspace').first().waitFor({ state: 'attached' });
  if ((page.viewportSize()?.width ?? 0) > 640) {
    await expect.poll(async () => (await barBoxes(page).catch(() => [])).length, { timeout: 15000 }).toBeGreaterThan(signedIn ? 2 : 1);
  }
  await page.evaluate(() => document.fonts.ready);
}

export async function openThemed(page: Page, pc: PageCase, width: number, theme: LayoutTheme): Promise<void> {
  await page.setViewportSize({ width, height: width >= 1280 ? 900 : width >= 768 ? 1024 : 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
  await pc.open(page);
  await settle(page, pc.signedIn);
  const applied = await page.evaluate(() => document.documentElement.getAttribute('data-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  expect(applied, 'the colour scheme was not applied: the dark run would test the light page').toBe(theme);
}

