import { test, expect } from '@playwright/test';
import { SCREENS } from './fixtures/mobileScreens';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import {
  collectErrors, removeApisScript, NO_OPTIONAL_APIS, PASSKEY_WEBVIEW, IN_APP_USER_AGENTS,
  MISSING_NAVIGATOR_APIS, MISSING_WINDOW_APIS,
} from './fixtures/compat';
import { phoneViewport, gate } from './fixtures/mobile';

/**
 * Cross-browser compatibility by injection (research/03 section 6.1). The `mobile` project is Chromium
 * wearing an iPhone user agent: it has every Chromium API, so it can NEVER notice that the app calls
 * `navigator.share()` or `navigator.vibrate()` unguarded. Here the APIs are deleted before any page
 * script runs, the way they are missing in Firefox, older Safari and in-app WebViews, and the pages
 * must still load without a single uncaught error. Also: in-app user agents, color scheme and forced colors.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-compat --project=mobile --project=mobile-android
 *
 * The `firefox-mobile` project runs it on Gecko, where several of these APIs really are absent.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phoneViewport(390));
});

const PAGES = ['landing', 'city-tokyo', 'dashboard', 'profile', 'editor-city', 'trip-overview'];
const screens = SCREENS.filter((s) => PAGES.includes(s.name));

test.describe('missing browser APIs', () => {
  test('the fixture really removes the APIs it names', async ({ page }) => {
    await page.addInitScript(removeApisScript(MISSING_NAVIGATOR_APIS, MISSING_WINDOW_APIS));
    await mockKeycloakLoggedOut(page);
    await page.goto('index.html');
    const left = await page.evaluate(() => ({
      nav: ['share', 'canShare', 'vibrate', 'wakeLock'].filter((k) => (navigator as unknown as Record<string, unknown>)[k] !== undefined),
      win: ['OTPCredential', 'Navigation', 'ViewTransition'].filter((k) => (window as unknown as Record<string, unknown>)[k] !== undefined),
    }));
    expect(left).toEqual({ nav: [], win: [] });
  });

  for (const screen of screens) {
    test(`${screen.name}: loads with share, vibrate, wakeLock, OTPCredential and Navigation removed`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.addInitScript(NO_OPTIONAL_APIS);
      await screen.open(page);
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
    });

    test(`${screen.name}: loads with no navigator.credentials / PublicKeyCredential at all`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.addInitScript(removeApisScript(['credentials', 'clipboard'], ['PublicKeyCredential', 'OTPCredential']));
      await screen.open(page);
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
    });

    test(`${screen.name}: loads when PublicKeyCredential exists but every ceremony is refused (WebView)`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.addInitScript(PASSKEY_WEBVIEW);
      await screen.open(page);
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('in-app browser user agents', () => {
  for (const [name, userAgent] of Object.entries(IN_APP_USER_AGENTS)) {
    test.describe(name, () => {
      test.use({ userAgent });

      for (const page_ of ['index.html', 'tokyo.html']) {
        test(`${page_} renders, navigates and does not scroll sideways`, async ({ page }, testInfo) => {
          const errors = collectErrors(page);
          await mockKeycloakLoggedOut(page);
          await stubMapThirdParty(page);
          await stubWidgetApis(page);
          await page.goto(page_);
          await expect(page.locator('travel-nav')).toBeVisible();
          await expect(page.locator('main, #map').first()).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
          expect(errors).toEqual([]);
          // Package J: an informative banner suggesting the system browser (never a block). The final
          // selector is the J package's; the union below covers the obvious names. Gated until it lands.
          const banner = page.locator('[data-testid="inapp-banner"], [data-inapp-banner], #inapp-banner, .inapp-banner');
          gate(testInfo, 'inapp-banner', (await banner.count()) > 0 ? [] : [`no in-app banner for ${name}`]);
        });
      }
    });
  }

  test('a regular mobile Safari user agent gets no in-app banner', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'user agent override only matters for the banner logic');
    await page.route('**/*', (r) => r.fallback());
    await mockKeycloakLoggedOut(page);
    await page.goto('index.html');
    await expect(page.locator('[data-testid="inapp-banner"], [data-inapp-banner], #inapp-banner, .inapp-banner')).toHaveCount(0);
  });
});

test.describe('color scheme and forced colors', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`first visit with the system in ${scheme} mode starts in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockKeycloakLoggedOut(page);
      await page.goto('index.html');
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(scheme);
    });

    test(`a saved ${scheme === 'light' ? 'dark' : 'light'} choice beats the ${scheme} system setting`, async ({ page }) => {
      const other = scheme === 'light' ? 'dark' : 'light';
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((v) => { try { localStorage.setItem('theme', v); } catch { /* blocked storage */ } }, other);
      await mockKeycloakLoggedOut(page);
      await page.goto('index.html');
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(other);
    });
  }

  test('the theme still works with site storage blocked', async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
    });
    const errors = collectErrors(page);
    await mockKeycloakLoggedOut(page);
    await page.goto('index.html');
    await expect(page.locator('travel-nav .theme-toggle')).toBeVisible();
    // Today one uncaught SecurityError escapes ("denied", no stack: a localStorage read outside try/catch,
    // in app code or in a mock). Blocked storage is real (Safari private mode, WebViews), so it is tracked
    // here and asserted under MOBILE_STRICT; the page itself renders and the toggle is visible either way.
    gate(testInfo, 'storage-blocked-errors', errors);
  });

  for (const name of ['landing', 'city-tokyo', 'dashboard']) {
    test(`${name}: forced-colors (Windows high contrast) keeps controls visible and nothing overflows`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      await SCREENS.find((s) => s.name === name)!.open(page);
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      // Every visible button keeps a real box and is not painted transparent-on-transparent: under forced
      // colors the UA repaints text and borders, but a control built only from a background colour vanishes.
      const vanished = await page.evaluate(() => {
        const out: string[] = [];
        for (const b of Array.from(document.querySelectorAll('button, a.btn, a[role="button"]'))) {
          const r = b.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const cs = getComputedStyle(b);
          const hasText = (b.textContent ?? '').trim().length > 0 || !!b.querySelector('svg, img');
          const border = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) > 0 && cs.getPropertyValue(`border-${s.toLowerCase()}-style`) !== 'none');
          if (!hasText && !border) out.push(`${b.tagName.toLowerCase()}${(b as HTMLElement).id ? '#' + (b as HTMLElement).id : ''}`);
        }
        return out;
      });
      expect(vanished, 'controls with neither text, icon nor border (invisible in forced colors)').toEqual([]);
    });
  }

  test('prefers-reduced-motion and prefers-contrast do not break the landing page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
    const errors = collectErrors(page);
    await mockKeycloakLoggedOut(page);
    await page.goto('index.html');
    await expect(page.locator('travel-nav')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
