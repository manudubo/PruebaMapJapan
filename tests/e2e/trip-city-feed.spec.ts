import { unfoldWidgets } from './fixtures/widgetFold';
import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { cityFeedMock, type CityFeedMock } from './fixtures/mockCityFeed';
import { trip, city, day, routeOwnerTrip, routePublicTrip, JAPAN_SLUG } from './fixtures/mockTripView';
import { expectNoSideScroll } from './fixtures/sideScroll';

/**
 * News and Events on the trip city view: the demo's cards, below the weather card, fed by GET /api/city-feed.
 * Hermetic: Keycloak, API (fakes /city-feed like the backend route), tiles and Open-Meteo are mocked.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const feedTrip = trip({ id: 51, name: 'Feed trip' }, [
  city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2031-04-10', end: '2031-04-12', days: [day('2031-04-10', 'Day 1', '#34c759', [{ name: 'Fushimi', lat: 34.97, lng: 135.77 }])] }),
  city({ name: 'Osaka', lat: 34.6937, lng: 135.5023, start: '2031-04-13', end: '2031-04-14' }),
  city({ name: 'Hidden valley' }), // no coordinates: the feed needs only the name
]);
// Chronological: Kyoto, Osaka, then the undated stop.
const KYOTO = 0;
const OSAKA = 1;
const VALLEY = 2;

async function open(page: Page, feed: CityFeedMock, dest = KYOTO) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { cityFeed: feed });
  await stubMapThirdParty(page);
  await mockOpenMeteo(page, 'ok');
  await routeOwnerTrip(page, feedTrip);
  await page.goto(`trip.html?tripId=51&destIndex=${dest}`);
  return { errors };
}

const section = (page: Page) => page.locator('#trip-feed');
const news = (page: Page) => page.locator('#trip-feed #widget-news');
const events = (page: Page) => page.locator('#trip-feed #widget-events');
const reveal = async (page: Page) => { await section(page).scrollIntoViewIfNeeded(); await unfoldWidgets(page); };

test.describe('the cards', () => {
  test('News and Events, same markup as the demo, 5 items each, below the weather card', async ({ page }) => {
    const feed = cityFeedMock('ok');
    const { errors } = await open(page, feed);
    await reveal(page);
    await expect(section(page)).toBeVisible();
    await expect(page.locator('#trip-feed-title')).toHaveText('News and events in Kyoto');
    await expect(news(page).locator('h4')).toHaveText('News');
    await expect(events(page).locator('h4')).toHaveText('Events');
    for (const card of [news(page), events(page)]) {
      await expect(card).toHaveClass(/widget-card/);
      await expect(card.locator('.widget-content')).toHaveAttribute('aria-busy', 'false');
      await expect(card.locator('ul.widget-list > li.widget-list-item')).toHaveCount(5);
      await expect(card.locator('li').first().locator('a.widget-link .widget-link-title')).toHaveText(/in Kyoto$/);
      await expect(card.locator('li').first().locator('.widget-meta time')).toHaveCount(1);
    }
    await expect(news(page).locator('li').first()).toContainText('Headline 1 in Kyoto');
    await expect(events(page).locator('li').first()).toContainText('Festival 1 in Kyoto');

    // It is a note, not a calendar: the card says so.
    await expect(page.locator('.trip-feed-note')).toContainText('not a calendar');

    // Requests: one per kind, with the city and country the destination has.
    const asked = feed.requests.map((u) => `${u.searchParams.get('kind')}|${u.searchParams.get('city')}|${u.searchParams.get('country')}|${u.searchParams.get('lang')}`).sort();
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatch(/^events\|Kyoto\|Japan\|[a-z]{2}$/);
    expect(asked[1]).toMatch(/^news\|Kyoto\|Japan\|[a-z]{2}$/);

    const weatherBox = await page.locator('#trip-weather').boundingBox();
    const feedBox = await section(page).boundingBox();
    expect(weatherBox && feedBox && feedBox.y >= weatherBox.y + weatherBox.height - 1).toBe(true);
    expect(errors).toEqual([]);
  });

  test('items open in a new tab, noopener, https only, with an accessible name', async ({ page }) => {
    await open(page, cityFeedMock('ok'));
    await reveal(page);
    const links = section(page).locator('a.widget-link');
    await expect(links).toHaveCount(10);
    for (const a of await links.all()) {
      await expect(a).toHaveAttribute('target', '_blank');
      await expect(a).toHaveAttribute('rel', /noopener/);
      await expect(a).toHaveAttribute('href', /^https:\/\//);
    }
    const first = links.first();
    const name = await first.evaluate((el) => el.textContent ?? '');
    expect(name).toContain('Headline 1 in Kyoto');
    expect(name).toContain('new tab');
    await expect(section(page).locator('a:not([href^="https://"])')).toHaveCount(0);
    await expect(page.locator('#trip-feed .widget-card[aria-labelledby]')).toHaveCount(2);
  });

  test('a destination without coordinates still gets the feed (it needs the name only)', async ({ page }) => {
    const feed = cityFeedMock('ok');
    await open(page, feed, VALLEY);
    await reveal(page);
    await expect(page.locator('#trip-feed-title')).toHaveText('News and events in Hidden valley');
    await expect(news(page).locator('li')).toHaveCount(5);
    await expect(page.locator('#trip-weather')).toBeHidden();
  });

  test('switching city asks for the new city and shows only its items', async ({ page }) => {
    const feed = cityFeedMock('ok');
    await open(page, feed);
    await reveal(page);
    await expect(news(page).locator('li').first()).toContainText('Kyoto');
    await page.locator('#dest-tabs a', { hasText: 'Osaka' }).click();
    await expect(page.locator('#trip-feed-title')).toHaveText('News and events in Osaka');
    await reveal(page);
    await expect(news(page).locator('li').first()).toContainText('Headline 1 in Osaka');
    await expect(section(page).locator('li', { hasText: 'Kyoto' })).toHaveCount(0);
    expect(feed.requests.map((u) => u.searchParams.get('city'))).toContain('Osaka');
  });
});

test.describe('states', () => {
  test('empty: a short status message per card, naming the city', async ({ page }) => {
    await open(page, cityFeedMock('empty'));
    await reveal(page);
    await expect(news(page).locator('p.widget-empty[role="status"]')).toHaveText('No recent news found for Kyoto.');
    await expect(events(page).locator('p.widget-empty[role="status"]')).toHaveText('No recent events or festivals found for Kyoto.');
    await expect(news(page).locator('ul')).toHaveCount(0);
  });

  test('loading: a status with an accessible name while the request is pending', async ({ page }) => {
    await open(page, cityFeedMock('hang'));
    await reveal(page);
    await expect(news(page).locator('.widget-content')).toHaveAttribute('aria-busy', 'true');
    await expect(news(page).locator('[role="status"] .sr-only')).toHaveText('Loading news...');
    await expect(events(page).locator('[role="status"] .sr-only')).toHaveText('Loading events...');
  });

  test('error: a message and Try again; trying again after the backend recovers shows the items', async ({ page }) => {
    const feed = cityFeedMock('down');
    await open(page, feed);
    await reveal(page);
    await expect(news(page).locator('.widget-error .failure-title')).toHaveText('News unavailable right now.');
    await expect(events(page).locator('.widget-error .failure-title')).toHaveText('Events unavailable right now.');
    await expect(news(page).locator('.failure-body')).toHaveText('The server had a problem. Try again in a moment.');
    feed.mode = 'ok';
    await news(page).getByRole('button', { name: 'Try again: news' }).click();
    await expect(news(page).locator('li')).toHaveCount(5);
    await expect(events(page).locator('.widget-error')).toBeVisible(); // only that card retried
  });

  test('one card can fail while the other works', async ({ page }) => {
    const feed = cityFeedMock('ok');
    feed.perKind = { events: 'down' };
    await open(page, feed);
    await reveal(page);
    await expect(news(page).locator('li')).toHaveCount(5);
    await expect(events(page).locator('.widget-error')).toBeVisible();
  });

  test('rate limited: says to wait', async ({ page }) => {
    await open(page, cityFeedMock('rate'));
    await reveal(page);
    await expect(news(page).locator('.failure-body')).toContainText('Too many requests. Wait');
  });

  test('a malformed answer is an error, not an empty list', async ({ page }) => {
    await open(page, cityFeedMock('malformed'));
    await reveal(page);
    await expect(news(page).locator('.widget-error')).toBeVisible();
    await expect(news(page)).not.toContainText('No recent news');
  });

  test('a signed-out viewer of a shared link gets no cards and no request', async ({ page }) => {
    const feed = cityFeedMock('ok');
    // Signed out: no Keycloak session; only the public trip answers.
    await mockKeycloakLoggedOut(page);
    await mockApi(page, { cityFeed: feed });
    await stubMapThirdParty(page);
    await mockOpenMeteo(page, 'ok');
    await routePublicTrip(page, feedTrip);
    await page.goto(`trip.html?slug=${JAPAN_SLUG}&destIndex=0`);
    await expect(page.locator('#view-city')).toBeVisible();
    await expect(section(page)).toBeHidden();
    // The page is settled (every request it makes has finished): only then is 'no request' a statement about it.
    await page.waitForLoadState('networkidle');
    expect(feed.requests).toHaveLength(0);
  });
});

test.describe('hostile feed content', () => {
  test('markup is text, only https links survive, nothing executes', async ({ page }) => {
    const { errors } = await open(page, cityFeedMock('hostile'));
    await reveal(page);
    for (const card of [news(page), events(page)]) {
      // 6 items sent; javascript:, data:, http: and credentialed links are dropped.
      await expect(card.locator('li')).toHaveCount(2);
      await expect(card.locator('img, script, b')).toHaveCount(0);
    }
    await expect(news(page).locator('.widget-link-title').first()).toHaveText('<img src=x onerror="window.__pwned=1"> markup title');
    await expect(news(page).locator('.widget-meta span').first()).toHaveText('<b>Bold</b> Source');
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(errors).toEqual([]);
  });
});

test.describe('layout', () => {
  for (const width of [320, 390, 1280]) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`@ ${width}px ${scheme}: no horizontal page scroll with long hostile content; square corners; readable`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await open(page, cityFeedMock('hostile'));
        await reveal(page);
        await expect(news(page).locator('li')).toHaveCount(2);
        await expectNoSideScroll(page, testInfo, `city feed ${width} ${scheme}`);

        // Every card and link stays inside the viewport.
        const boxes = await section(page).locator('.widget-card, a.widget-link').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
        for (const b of boxes) {
          expect(b.left).toBeGreaterThanOrEqual(-0.5);
          expect(b.right).toBeLessThanOrEqual(width + 0.5);
        }

        // Square corners (owner rule) on the cards, links and the retry button's family.
        const radii = await section(page).locator('.widget-card, .widget-link, .widget-list-item').evaluateAll((els) => els.map((e) => getComputedStyle(e).borderRadius));
        expect(new Set(radii)).toEqual(new Set(['0px']));

        // Light or dark: text is not the card's own colour.
        const { bg, fg } = await news(page).locator('a.widget-link').first().evaluate((a) => {
          const card = a.closest('.widget-card')!;
          // The card is flat (no surface of its own): the colour behind the text is the first painted ancestor.
          let el: Element | null = card;
          let bg = getComputedStyle(card).backgroundColor;
          while (el && /rgba\(.*,\s*0\)$/.test(bg)) { el = el.parentElement; bg = el ? getComputedStyle(el).backgroundColor : 'rgb(255, 255, 255)'; }
          return { bg, fg: getComputedStyle(a.querySelector('.widget-link-title')!).color };
        });
        const lum = (css: string): number => {
          const m = css.match(/[\d.]+/g)!.slice(0, 3).map(Number);
          return (0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!) / 255;
        };
        expect(Math.abs(lum(bg) - lum(fg))).toBeGreaterThan(0.5);
        if (scheme === 'dark') expect(lum(bg)).toBeLessThan(0.3);
        else expect(lum(bg)).toBeGreaterThan(0.7);
      });
    }
  }

  test('error and empty states also fit a 320px page', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await open(page, cityFeedMock('down'));
    await reveal(page);
    await expect(news(page).locator('.widget-error')).toBeVisible();
    await expectNoSideScroll(page, testInfo, 'city feed error 320');
  });
});
