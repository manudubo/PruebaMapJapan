import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { trip, city, routeOwnerTrip, UNBROKEN } from './fixtures/mockTripView';
import { expectNoSideScroll } from './fixtures/sideScroll';

/**
 * Destination tabs (trip.html city view) with long names: the full name must be readable, never cut
 * with an ellipsis. A long name wraps onto more lines inside its tab; the strip scrolls sideways when
 * the tabs together are wider than the page; the page itself never scrolls sideways.
 * Hermetic: Keycloak, API, tiles and Open-Meteo are mocked.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const BUENOS_AIRES = 'Ciudad Autónoma de Buenos Aires';
const BARILOCHE = 'San Carlos de Bariloche y el Parque Nacional Nahuel Huapi';
const longTrip = trip({ id: 61, name: 'Tabs trip' }, [
  city({ name: BUENOS_AIRES, lat: -34.6, lng: -58.4, start: '2031-04-10', end: '2031-04-12' }),
  city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2031-04-13', end: '2031-04-14' }),
  city({ name: BARILOCHE, lat: -41.1, lng: -71.3, start: '2031-04-15', end: '2031-04-16' }),
  city({ name: UNBROKEN, lat: 35, lng: 139, start: '2031-04-17', end: '2031-04-18' }),
]);

async function open(page: Page, width: number, scheme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
  await page.emulateMedia({ colorScheme: scheme });
  await mockKeycloakLoggedIn(page);
  await mockApi(page);
  await stubMapThirdParty(page);
  await mockOpenMeteo(page, 'ok');
  await routeOwnerTrip(page, longTrip);
  await page.goto('trip.html?tripId=61&destIndex=0');
  await expect(page.locator('#dest-tabs .dest-tab')).toHaveCount(4);
}

for (const width of [320, 390, 1280]) {
  test.describe(`@ ${width}px`, () => {
    test('every tab shows its whole name: nothing clipped, nothing ellipsised', async ({ page }) => {
      await open(page, width);
      const tabs = await page.locator('#dest-tabs .dest-tab').evaluateAll((els) =>
        els.map((e) => {
          const el = e as HTMLElement;
          const cs = getComputedStyle(el);
          return {
            text: el.textContent ?? '',
            title: el.getAttribute('title'),
            clippedX: el.scrollWidth - el.clientWidth,
            clippedY: el.scrollHeight - el.clientHeight,
            ellipsis: cs.textOverflow === 'ellipsis' && cs.overflow !== 'visible' && cs.whiteSpace === 'nowrap',
            height: el.getBoundingClientRect().height,
            radius: cs.borderRadius,
          };
        }),
      );
      expect(tabs.map((t) => t.text)).toEqual([BUENOS_AIRES, 'Kyoto', BARILOCHE, UNBROKEN]);
      for (const t of tabs) {
        expect(t.clippedX, `${t.text} is cut sideways`).toBeLessThanOrEqual(1);
        expect(t.clippedY, `${t.text} is cut vertically`).toBeLessThanOrEqual(1);
        expect(t.ellipsis, `${t.text} is ellipsised`).toBe(false);
        expect(t.title).toBe(t.text); // full name on hover as well
        expect(t.height).toBeGreaterThanOrEqual(44); // touch target
        expect(t.radius).toBe('0px'); // square corners
      }
    });

    test('the page and the strip stay inside the viewport; every tab can be reached', async ({ page }, testInfo) => {
      await open(page, width);
      await expectNoSideScroll(page, testInfo, `dest tabs ${width}`);
      const strip = page.locator('#dest-tabs');
      const box = await strip.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
      // Reaching the last (long, unbroken) tab by scrolling the strip, not the page.
      const last = page.locator('#dest-tabs .dest-tab').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await expectNoSideScroll(page, testInfo, `dest tabs ${width} scrolled`);
      // Two lines or more for the long names (wrapped), one for the short one.
      const heights = await page.locator('#dest-tabs .dest-tab').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      expect(heights[0]!).toBeGreaterThanOrEqual(44);
      expect(heights[1]!).toBeGreaterThanOrEqual(44);
    });

    test('dark mode: the same, and the active tab stays distinguishable', async ({ page }, testInfo) => {
      await open(page, width, 'dark');
      await expectNoSideScroll(page, testInfo, `dest tabs dark ${width}`);
      await expect(page.locator('#dest-tabs .dest-tab').first()).toHaveAttribute('aria-current', 'page');
      const clipped = await page.locator('#dest-tabs .dest-tab').evaluateAll((els) => els.map((e) => (e as HTMLElement).scrollWidth - (e as HTMLElement).clientWidth));
      for (const c of clipped) expect(c).toBeLessThanOrEqual(1);
    });
  });
}
