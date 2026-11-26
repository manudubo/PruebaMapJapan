import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore, type TripStore } from './fixtures/mockTripStore';
import { audit, layoutQuiet, lines } from './fixtures/mobile';

/**
 * WP-13, add a place with a default day (docs/design/mobile-ux-v2/WP-13-add-place-default.md):
 *   - after a search result is chosen the place is on the day in view and a confirmation row (role=status) offers Change day and Undo,
 *   - adding a place takes <= 3 taps after the search (measured here, counting pointerdown events),
 *   - Undo removes the place and, offline, leaves nothing queued; Change day moves it,
 *   - the day last edited is remembered on the device and the city opens on it,
 *   - Paste a Google Maps link (clipboard, one tap, never fetches a short link) and Near me (reason first, one reading after a tap),
 *   - 44 px targets, no overflow at 320 and 195 px, light and dark contrast, reduced motion.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-add-place --project=mobile --project=mobile-android
 *
 * Hermetic: mocked Keycloak, the stateful trip fake (tests/e2e/fixtures/mockTripStore.ts) and tiles. No fixed sleeps: every wait is a
 * web-first assertion on the save status (`#save-status[data-state]`) or on the row.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const FUSHIMI = 'https://www.google.com/maps/place/Fushimi+Inari+Taisha/@34.9671,135.7727,17z/data=!3m1!4b1!4m6!3m5!1s0x1:0x2!8m2!3d34.9671!4d135.7727';

interface Tapped extends Window { __taps?: number; __geo?: number }
const taps = (page: Page) => page.evaluate(() => (window as Tapped).__taps ?? 0);
const resetTaps = (page: Page) => page.evaluate(() => { (window as Tapped).__taps = 0; });
const saved = (page: Page) => expect(page.locator('#save-status')).toHaveAttribute('data-state', /^(saved|idle)$/);
const rowText = (page: Page) => page.locator('#added-row .te-added-text');
const activityPosts = (store: TripStore) => store.writes('POST').filter((c) => c.path.endsWith('/activities'));
const serverDays = (store: TripStore) => (store.trips[0] as unknown as { destinations: { days: { date: string; activities: { name: string }[] }[] }[] }).destinations[0]!.days;
const activityDeletes = (store: TripStore) => store.writes('DELETE').filter((c) => /\/activities\/\d+$/.test(c.path));

async function open(page: Page, hash = '#city/11'): Promise<TripStore> {
  await page.addInitScript(() => {
    const w = window as Tapped;
    w.__taps = 0;
    w.__geo = 0;
    window.addEventListener('pointerdown', () => { w.__taps = (w.__taps ?? 0) + 1; }, true);
    const geo = navigator.geolocation;
    if (geo) {
      const real = geo.getCurrentPosition.bind(geo);
      geo.getCurrentPosition = (...args: Parameters<Geolocation['getCurrentPosition']>) => { w.__geo = (w.__geo ?? 0) + 1; real(...args); };
    }
  });
  const trip = mobileTrip();
  // Fresh store per test (the fake is stateful): openEditorAt mocks the store itself, so do the same steps here to keep its handle.
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)(?!tile\.openstreetmap\.org)/, (r) => (/fonts\.(googleapis|gstatic)\.com/.test(r.request().url()) ? r.abort() : r.fallback()));
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  const store = await mockTripStore(page, { trips: [trip] });
  await page.goto(`trip-edit.html?tripId=1${hash}`);
  await expect(page.locator('#te-workspace')).toBeVisible();
  await expect(page.locator('#te-view')).not.toBeEmpty();
  await expect(page.locator('#added-row')).toBeAttached(); // the lazy chunk of WP-13 has mounted
  await layoutQuiet(page, 300);
  return store;
}

async function search(page: Page, text: string): Promise<void> {
  await page.locator('#act-search').fill(text);
  await expect(page.locator('#act-search-list .place-option').first()).toBeVisible();
  await resetTaps(page);
}

const activeDay = (page: Page) => page.locator('#day-chips .day-btn.active');

test.describe('the default day and the confirmation row', () => {
  test('one tap on a result adds the place to the day in view; the row says so in a status region', async ({ page }) => {
    const store = await open(page);
    const day = await activeDay(page).getAttribute('data-date');
    expect(day).toBe('2026-02-23'); // no remembered day yet: the first day with places
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    expect(await taps(page)).toBe(1);
    await expect(page.locator('#activity-list .te-act')).toHaveCount(4);
    await expect(page.locator('#activity-list [data-role="name"]').last()).toHaveValue('Fushimi Inari Taisha');
    await expect(rowText(page)).toHaveText(/^Added Fushimi Inari Taisha to /);
    await expect(rowText(page)).toHaveAttribute('role', 'status');
    await expect(page.locator('#added-change')).toBeVisible();
    await expect(page.locator('#added-undo')).toBeVisible();
    await saved(page);
    expect(activityPosts(store)).toHaveLength(1);
    expect(activityPosts(store)[0]!.path).toContain('/days/31/activities');
    test.info().annotations.push({ type: 'taps-after-search', description: 'add to the default day: 1' });
  });

  test('Change day: the place is on the chosen day in 3 taps after the search; the add box now follows that day', async ({ page }) => {
    const store = await open(page);
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap(); // tap 1
    await page.locator('#added-change').tap(); // tap 2
    await expect(page.locator('.te-added-days .te-added-day').first()).toBeVisible();
    await page.locator('.te-added-days [data-date="2026-02-25"]').tap(); // tap 3
    expect(await taps(page)).toBe(3);
    await expect(rowText(page)).toHaveText(/^Moved Fushimi Inari Taisha to /);
    await expect(activeDay(page)).toHaveAttribute('data-date', '2026-02-25');
    await expect(page.locator('#activity-list [data-role="name"]')).toHaveValue('Fushimi Inari Taisha');
    // Where the place really is on the server: day 25 (created on the way), not day 23.
    await saved(page);
    const onServer = serverDays(store).map((d) => [d.date, d.activities.map((a) => a.name)] as const);
    expect(onServer).toEqual(expect.arrayContaining([['2026-02-25', ['Fushimi Inari Taisha']]]));
    expect(onServer.find(([d]) => d === '2026-02-23')![1]).not.toContain('Fushimi Inari Taisha');
    // No second Undo bar: the store's own "moved" bar stays closed.
    await expect(page.locator('#te-snackbar')).toBeHidden();
    test.info().annotations.push({ type: 'taps-after-search', description: 'add and pick another day: 3' });
  });

  test('Undo: 2 taps after the search, the place is gone and so is its trace on the server', async ({ page }) => {
    const store = await open(page);
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    await expect(page.locator('#activity-list .te-act')).toHaveCount(4);
    await saved(page); // the add reached the server: Undo has to delete it
    await page.locator('#added-undo').tap();
    expect(await taps(page)).toBe(2);
    await expect(page.locator('#activity-list .te-act')).toHaveCount(3);
    await expect(rowText(page)).toHaveText('Removed Fushimi Inari Taisha.');
    await saved(page);
    expect(activityDeletes(store)).toHaveLength(1);
    const names = serverDays(store).flatMap((d) => d.activities.map((a) => a.name));
    expect(names).not.toContain('Fushimi Inari Taisha');
  });

  test('offline, Undo leaves no queued change: nothing is sent when the network comes back', async ({ page, context }) => {
    const store = await open(page);
    // The search needs the network (the geocoder): the results are on screen first, then the phone goes offline for the add itself.
    await search(page, 'fushimi');
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await page.locator('#act-search-list .place-option').first().tap();
    await expect(page.locator('#save-status')).toHaveAttribute('data-state', 'offline');
    await expect(page.locator('#activity-list .te-act')).toHaveCount(4);
    await page.locator('#added-undo').tap();
    await expect(page.locator('#activity-list .te-act')).toHaveCount(3);
    await expect(page.locator('#save-status')).toHaveAttribute('data-state', /^(saved|idle)$/); // nothing is waiting
    await context.setOffline(false);
    // A sentinel after reconnecting: the queue is serial, so anything left behind would have been sent before it.
    await search(page, 'kinkaku');
    await page.locator('#act-search-list .place-option').first().tap();
    await saved(page);
    expect(activityPosts(store).map((c) => (c.body as { name: string }).name)).toEqual(['Kinkaku-ji']);
    expect(activityDeletes(store)).toHaveLength(0);
  });

  test('the row is a polite status region, the controls are 44 px and nothing overflows at 390, 320 and 195 px', async ({ page }) => {
    await open(page);
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    await page.locator('#added-change').tap();
    await expect(page.locator('.te-added-days .te-added-day').first()).toBeVisible();
    for (const width of [390, 320, 195]) {
      await page.setViewportSize({ width, height: 700 });
      await page.locator('#added-row').scrollIntoViewIfNeeded();
      const result = await audit(page, { deep: true });
      expect(lines(result.smallTargets.filter((o) => /added|paste-link|near-/.test(o.el))), `${width}: small targets`).toEqual([]);
      expect(result.hscroll, `${width}: horizontal scroll`).toBeNull();
      expect(lines(result.lowContrast.filter((o) => /added/.test(o.el))), `${width}: contrast`).toEqual([]);
      expect(lines(result.wide.filter((o) => /added|paste-link|near-/.test(o.el))), `${width}: past the viewport`).toEqual([]);
    }
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the row reads in ${scheme} mode (contrast of its text and buttons)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page);
      await search(page, 'fushimi');
      await page.locator('#act-search-list .place-option').first().tap();
      await expect(rowText(page)).toBeVisible();
      const result = await audit(page, { deep: true });
      expect(lines(result.lowContrast.filter((o) => /added|paste-link|near-/.test(o.el)))).toEqual([]);
    });
  }

  test('with reduced motion the row does not animate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    await expect(page.locator('#added-row.is-on')).toBeVisible();
    expect(await page.locator('#added-row').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  });

  test('the manual fallback still works: "Add ... without a map location" is offered and adds the place', async ({ page }) => {
    const store = await open(page);
    await page.locator('#act-search').fill('A ramen shop near the hotel');
    await page.locator('#act-search-list .place-option--free').tap();
    await expect(page.locator('#activity-list [data-role="name"]').last()).toHaveValue('A ramen shop near the hotel');
    await expect(rowText(page)).toHaveText(/^Added A ramen shop near the hotel to /);
    await saved(page);
    expect(activityPosts(store)).toHaveLength(1);
  });
});

test.describe('the day last edited', () => {
  test('is remembered on this device: the city opens on it, also after a reload, and nothing about it goes to the server', async ({ page }) => {
    const store = await open(page);
    await page.locator('#day-chips [data-date="2026-02-24"]').tap();
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    await saved(page);
    const writesBefore = store.writes().length;
    await page.locator('.te-back-btn').tap();
    await expect(page.locator('#te-view h2')).toBeVisible();
    await page.goto('trip-edit.html?tripId=1#city/11');
    await expect(page.locator('#added-row')).toBeAttached();
    await expect(activeDay(page)).toHaveAttribute('data-date', '2026-02-24');
    expect(store.writes().length).toBe(writesBefore); // reopening wrote nothing
    const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('travelmap.addplace.lastDay.')));
    expect(kept).toHaveLength(1);
  });

  test('falls back to the first day with places when the remembered day is not one of this city', async ({ page }) => {
    await open(page);
    await page.evaluate(() => localStorage.setItem('travelmap.addplace.lastDay.1', '2030-01-01'));
    await page.goto('trip-edit.html?tripId=1#city/11');
    await expect(page.locator('#added-row')).toBeAttached();
    await expect(activeDay(page)).toHaveAttribute('data-date', '2026-02-23');
  });
});


/**
 * Puts `text` where "Paste a link" will read it. Chromium: the real clipboard with the permission granted. Playwright's
 * WebKit cannot grant clipboard permissions (Unknown permission: clipboard-write) and a headless WebKit refuses
 * readText, as Safari does when the person declines its paste bubble, so there the page's readText is replaced by one
 * that answers `text`: the app logic (parse, add, explain) is asserted the same; the real read stays a DEVICE-CHECKLIST row.
 */
async function clipboardHolds(page: Page, context: BrowserContext, browserName: string, text: string): Promise<void> {
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    return;
  }
  await page.evaluate((t) => {
    Object.defineProperty(navigator.clipboard, 'readText', { configurable: true, value: () => Promise.resolve(t) });
  }, text);
}

test.describe('Paste a Google Maps link', () => {
  test('one tap reads the clipboard and adds the place, named and placed from the link', async ({ page, context, browserName }) => {
    const store = await open(page);
    await clipboardHolds(page, context, browserName, FUSHIMI);
    await resetTaps(page);
    await page.locator('#paste-link').tap();
    expect(await taps(page)).toBe(1);
    await expect(rowText(page)).toHaveText(/^Added Fushimi Inari Taisha to /);
    await saved(page);
    const post = activityPosts(store)[0]!.body as { name: string; lat: number; lng: number; maps_url: string };
    expect([post.name, post.lat, post.lng]).toEqual(['Fushimi Inari Taisha', 34.9671, 135.7727]);
    expect(post.maps_url).toMatch(/^https:\/\/www\.google\.com\/maps\/place\/Fushimi\+Inari\+Taisha\//);
  });

  test('a short link is never fetched: it is explained and nothing is added', async ({ page, context, browserName }) => {
    const store = await open(page);
    const asked: string[] = [];
    page.on('request', (r) => { if (/goo\.gl/.test(r.url())) asked.push(r.url()); });
    await clipboardHolds(page, context, browserName, 'https://maps.app.goo.gl/AbCdEf123');
    await page.locator('#paste-link').tap();
    await expect(page.locator('.te-add-status')).toHaveText(/short link/);
    expect(asked).toEqual([]);
    expect(activityPosts(store)).toHaveLength(0);
  });

  test('a clipboard with no link says what to do', async ({ page, context, browserName }) => {
    await open(page);
    await clipboardHolds(page, context, browserName, 'lunch at noon');
    await page.locator('#paste-link').tap();
    await expect(page.locator('.te-add-status')).toHaveText(/no Google Maps link/);
  });

  test('a browser that refuses the clipboard read says so and points to the search box (WebKit: the engine really refuses)', async ({ page, browserName }) => {
    test.fixme(browserName !== 'webkit', 'Chromium grants the read in these specs; the refusal path is proven by the engine that really refuses');
    const store = await open(page);
    await page.locator('#paste-link').tap();
    await expect(page.locator('.te-add-status')).toHaveText(/did not let the app read the clipboard/);
    expect(activityPosts(store)).toHaveLength(0);
  });

  test('pasting a link into the search box works too, and a short link is explained there', async ({ page }) => {
    const store = await open(page);
    await page.locator('#act-search').fill('https://maps.app.goo.gl/AbCdEf123');
    await expect(page.locator('#act-search-status')).toHaveText(/short link/);
    await page.locator('#act-search').fill(FUSHIMI);
    await page.locator('#act-search-list .place-option').first().tap();
    await expect(rowText(page)).toHaveText(/^Added Fushimi Inari Taisha to /);
    await saved(page);
    expect(activityPosts(store)).toHaveLength(1);
  });
});

test.describe('Near me', () => {
  test('the reason is shown first, the location is read once after the second tap and used only as the pin', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 35.0116, longitude: 135.7681 });
    const store = await open(page);
    expect(await page.evaluate(() => (window as Tapped).__geo)).toBe(0); // never on load
    await page.locator('#near-me').tap();
    await expect(page.locator('#near-reason')).toContainText('Used once to put a pin where you are. Not stored or sent.');
    expect(await page.evaluate(() => (window as Tapped).__geo)).toBe(0); // the first tap only says why
    await page.locator('#near-use').tap();
    await expect(rowText(page)).toHaveText(/^Added a pin at your location to /);
    expect(await page.evaluate(() => (window as Tapped).__geo)).toBe(1);
    await saved(page);
    const post = activityPosts(store)[0]!.body as { lat: number; lng: number };
    expect([post.lat, post.lng]).toEqual([35.0116, 135.7681]);
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(stored).not.toContain('35.0116');
  });

  test('a refusal is a sentence and the box still works', async ({ page, context }) => {
    await context.clearPermissions();
    await open(page);
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    });
    await page.locator('#near-me').tap();
    await page.locator('#near-use').tap();
    await expect(page.locator('#near-panel [role="status"]')).toContainText(/blocked/);
    await search(page, 'fushimi');
    await page.locator('#act-search-list .place-option').first().tap();
    await expect(rowText(page)).toHaveText(/^Added Fushimi Inari Taisha/);
  });
});
