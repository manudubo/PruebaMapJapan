import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { city, day, routeOwnerTrip, trip } from './fixtures/mockTripView';
import { MIN_TARGET } from './fixtures/mobile';

/**
 * WP-11 (mobile UX phase 2): the change queue. A change made on the trip page is kept on the phone (IndexedDB, database
 * `travelmap-offline`, store `outbox`) and sent when the network answers, once, in order; a session that ends keeps it; a
 * collision with a collaborator's edit is a card with three outcomes, never an overwrite; the browser throwing the database
 * away is said. The quick actions of the Today card (Add here with a one-shot location, quick expense, Edit note, Share, Keep
 * the screen on) are the way changes are made.
 *
 * The API is a small stateful fake of exactly the routes the queue uses (below), registered after mockApi so it wins: it
 * dedupes creates by Idempotency-Key and refuses a stale If-Match like the Worker does. Time is mocked (today = 7 Mar 2027,
 * a day with places in Kyoto). Offline = `context.setOffline`: it stops the page's API calls; the worker only matters in the
 * acceptance test, which uses the real worker and the `goOffline` pattern of mobile-offline-trip.spec.ts. Never waitForTimeout:
 * every wait is on a state the page reaches.
 *
 *   VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npm run build --workspace=frontend
 *   npm run preview --workspace=frontend
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-change-queue --project=mobile --project=mobile-android
 * With a build made with VITE_FEATURE_CHANGE_QUEUE=false add CHANGE_QUEUE_FEATURE_OFF=1: the switch's other state is asserted.
 */

test.use({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC' });

const OFF = process.env['CHANGE_QUEUE_FEATURE_OFF'] === '1';
const TRIP_ID = 31;
const TRIP_URL = `trip.html?tripId=${TRIP_ID}`;
const NOW = '2027-03-07T12:00:00Z';
const BUDGET = { base_currency: 'EUR', rates: [{ currency: 'JPY', rate_e8: 650_000, as_of: '2027-03-01' }] };

const kyotoDays = [
  day('2027-03-07', 'Sun 7', '#34c759', [
    { name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, time: '09:30', notes: 'Early' },
    { name: 'Kiyomizu-dera', lat: 34.9949, lng: 135.785 },
  ]),
];
const TOKYO = city({ name: 'Tokyo', lat: 35.6762, lng: 139.6503, start: '2027-03-03', end: '2027-03-05' });
const KYOTO = city({ name: 'Kyoto', lat: 35.0116, lng: 135.7681, start: '2027-03-06', end: '2027-03-12', days: kyotoDays }, 1);
const TRIP = trip({ id: TRIP_ID, name: 'Japan 2027', start_date: '2027-03-03', end_date: '2027-03-12' }, [TOKYO, KYOTO]);
const DEST = (KYOTO as { id: number }).id;
const DAY = (kyotoDays[0] as unknown as { id: number }).id;
const ACT = ((kyotoDays[0] as unknown as { activities: Array<{ id: number }> }).activities[0]!).id;

// ---------------------------------------------------------------------------
// The fake server
// ---------------------------------------------------------------------------

type Mode = 'ok' | 'down' | 'unauthorized';
interface Hit { method: string; path: string; key: string | null; ifMatch: string | null; body: Record<string, unknown> }

function makeServer() {
  const server = {
    mode: 'ok' as Mode,
    /** The next N creates are applied, then the connection drops before the answer arrives. */
    loseAnswers: 0,
    trip: structuredClone(TRIP) as unknown as { destinations: Array<{ id: number; days: Array<{ id: number; activities: Array<Record<string, unknown>> }> }> },
    hits: [] as Hit[],
    keys: new Map<string, Record<string, unknown>>(),
    expenses: [] as Array<Record<string, unknown>>,
    nextId: 9000,
    act() {
      return server.trip.destinations.find((d) => d.id === DEST)!.days.find((d) => d.id === DAY)!.activities.find((a) => a['id'] === ACT)!;
    },
    posts: () => server.hits.filter((h) => h.method === 'POST'),
  };
  server.act()['version'] = 4;
  return server;
}
type Server = ReturnType<typeof makeServer>;

const ok = (route: Route, data: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify({ success: true, data }) });

async function installApi(page: Page, s: Server): Promise<void> {
  await page.route(/\/api\/trips\/31(\/.*)?$/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*?\/api/, '');
    const method = req.method();
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    const write = method !== 'GET';
    if (write) s.hits.push({ method, path, key: req.headers()['idempotency-key'] ?? null, ifMatch: req.headers()['if-match'] ?? null, body });
    if (s.mode === 'down' && write) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'busy', code: 'unavailable' }) });
    if (s.mode === 'unauthorized' && write) return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Unauthorized' }) });

    if (method === 'GET' && path === `/trips/${TRIP_ID}`) return ok(route, s.trip);
    if (method === 'GET' && path === `/trips/${TRIP_ID}/budget`) return ok(route, BUDGET);
    const dayList = new RegExp(`^/trips/${TRIP_ID}/destinations/${DEST}/days/${DAY}/activities$`);
    if (dayList.test(path)) {
      const activities = s.trip.destinations.find((d) => d.id === DEST)!.days.find((d) => d.id === DAY)!.activities;
      if (method === 'GET') return ok(route, activities);
      // POST: a create, deduped by its Idempotency-Key (what backend/src/routes/idempotency.ts does).
      const key = req.headers()['idempotency-key'] ?? '';
      let row = key ? s.keys.get(key) : undefined;
      if (!row) {
        row = { id: s.nextId++, day_id: DAY, name: body['name'], lat: body['lat'] ?? null, lng: body['lng'] ?? null, notes: body['notes'] ?? null, is_optional: false, is_generic: false, maps_url: null, order_index: body['order_index'] ?? 0, time: null, version: 1 };
        activities.push(row);
        if (key) s.keys.set(key, row);
      }
      if (s.loseAnswers > 0) { s.loseAnswers--; return route.abort('failed'); }
      return ok(route, row, 201);
    }
    if (method === 'POST' && path === `/trips/${TRIP_ID}/expenses`) {
      const key = req.headers()['idempotency-key'] ?? '';
      let row = key ? s.keys.get(key) : undefined;
      if (!row) {
        row = { id: s.nextId++, ...body };
        s.expenses.push(row);
        if (key) s.keys.set(key, row);
      }
      return ok(route, row, 201);
    }
    const patch = new RegExp(`^/trips/${TRIP_ID}/destinations/${DEST}/days/${DAY}/activities/${ACT}$`);
    if (method === 'PATCH' && patch.test(path)) {
      const row = s.act();
      if (req.headers()['if-match'] !== `"${row['version']}"`) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Someone else changed this trip.', code: 'stale_trip' }) });
      }
      Object.assign(row, body);
      row['version'] = Number(row['version']) + 1;
      return ok(route, row, 200, { ETag: `"${row['version']}"` });
    }
    return route.fallback();
  });
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

async function fixNow(page: Page, iso: string): Promise<void> {
  await page.addInitScript((ms: number) => {
    const Real = Date;
    const offset = ms - Real.now();
    class Shifted extends Real {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(Real.now() + offset);
        else super(...(args as [number]));
      }
      static override now(): number { return Real.now() + offset; }
    }
    (window as unknown as { Date: DateConstructor }).Date = Shifted as unknown as DateConstructor;
  }, new Date(iso).getTime());
}

async function ownerPage(context: BrowserContext, s: Server, width = 390): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: width < 300 ? 700 : 844 });
  await fixNow(page, NOW);
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [TRIP] });
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
  await routeOwnerTrip(page, TRIP);
  await installApi(page, s);
  await page.context().route(/https:\/\/(www\.google\.com|maps\.apple\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'maps' }));
  return page;
}

/** The trip is on screen and the queue's code has loaded: the quick actions are on the Today card. */
async function ready(page: Page): Promise<void> {
  await page.goto(TRIP_URL);
  await expect(page.locator('#today-section .cq-tools')).toBeVisible({ timeout: 15_000 });
}

const queue = (page: Page) => page.locator('#change-queue');
const queueStatus = (page: Page) => page.locator('#change-queue [role="status"]');
const tools = (page: Page) => page.locator('#today-section .cq-tools');
const sheet = (page: Page) => page.locator('dialog.jp-sheet[open], .jp-sheet--fallback');

interface StoredEntry { id: string; sub: string; kind: string; state: string; payload: Record<string, unknown>; ifMatch: number | null; seq: number; attempts: number }

/** What the outbox holds, read the way another page of the app would. null: no database, or no outbox store. */
async function outboxEntries(page: Page): Promise<StoredEntry[] | null> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('travelmap-offline');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('outbox')) { db.close(); return resolve(null); }
          const all = db.transaction('outbox').objectStore('outbox').getAll();
          all.onsuccess = () => { db.close(); resolve(all.result as never); };
          all.onerror = () => { db.close(); resolve(null); };
        };
      }),
  );
}

async function addPlaceByName(page: Page, name: string): Promise<void> {
  await tools(page).getByRole('button', { name: 'Add a place here' }).tap();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByLabel('Name').fill(name);
  await sheet(page).getByRole('button', { name: 'Add place' }).tap();
  await expect(sheet(page)).toHaveCount(0);
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

if (OFF) {
  test.describe('VITE_FEATURE_CHANGE_QUEUE=false: the trip page is as before', () => {
    test('no queue section, no quick actions, no queue code is fetched, the Today card is the WP-09 card', async ({ context }) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      const chunks: string[] = [];
      page.on('request', (r) => { if (/\/assets\/(mount|queue)-[^/]+\.js$/.test(r.url())) chunks.push(r.url()); });
      await page.goto(TRIP_URL);
      await expect(page.locator('#today-section .today-now')).toBeVisible();
      await expect(page.locator('#today-section .cq-tools')).toHaveCount(0);
      await expect(queue(page)).toBeHidden();
      await page.waitForLoadState('networkidle');
      expect(chunks).toEqual([]);
      expect(await page.evaluate(() => new Promise<boolean>((resolve) => { const r = indexedDB.open('travelmap-offline'); r.onsuccess = () => { const has = r.result.objectStoreNames.contains('outbox'); r.result.close(); resolve(has); }; r.onerror = () => resolve(false); }))).toBe(false);
    });
  });
} else {
  test.describe('The change queue', () => {
    test('Add here: two taps, one POST with an Idempotency-Key, the place appears in the day after it was sent', async ({ context }, info) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      await ready(page);
      await expect(queue(page)).toBeHidden(); // nothing to say yet
      await tools(page).getByRole('button', { name: 'Add a place here' }).tap(); // tap 1
      await expect(sheet(page).getByText('Used once to put a pin where you are. Not stored or sent.')).toBeVisible();
      await sheet(page).getByLabel('Name').fill('Ichiran Ramen');
      await sheet(page).getByRole('button', { name: 'Add place' }).tap(); // tap 2 (after typing)
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.posts()).toHaveLength(1);
      expect(s.posts()[0]!.key).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
      expect(s.posts()[0]!.body).toMatchObject({ name: 'Ichiran Ramen', order_index: 2 });
      expect(await outboxEntries(page)).toEqual([]);
      // The trip on screen was refreshed: the place is in today's list, no longer "waiting".
      await expect(page.locator('#today-section .today-place', { hasText: 'Ichiran Ramen' })).toBeVisible();
      await expect(page.locator('#today-section .today-place.is-waiting')).toHaveCount(0);
      info.annotations.push({ type: 'add-here-taps', description: '2 taps plus the name (measured: open the sheet, Add place)' });
    });

    test('ACCEPTANCE: a change made offline survives closing the page and is sent when the network returns, once (real worker, saved trip)', async ({ page, context, browserName }, info) => {
      test.fixme(browserName === 'webkit', 'real worker + mocked trip on the same pages: Playwright WebKit applies no route to a page a service worker controls; device-only (DEVICE-CHECKLIST: change queue offline)');
      const prod = await (await page.request.get('sw.js')).text();
      test.fixme(prod.includes('__BUILD_VERSION__') && !process.env.CI, 'needs a production build (npm run build && npm run preview)');
      const s = makeServer();

      // The worker controls the app; the trip is saved on the phone (WP-10), then the phone loses the network.
      await mockApi(page);
      await mockKeycloakLoggedOut(page);
      await page.goto('index.html');
      await page.evaluate(() => navigator.serviceWorker.ready);
      await expect.poll(async () => { if (await page.evaluate(() => !!navigator.serviceWorker.controller)) return true; await page.reload(); return page.evaluate(() => !!navigator.serviceWorker.controller); }, { timeout: 20_000 }).toBe(true);
      const online = await ownerPage(context, s);
      await online.route(/\/api\/trips\/31\/budget$/, (route) => ok(route, BUDGET));
      await ready(online);
      await online.locator('#offline-trip-save').tap();
      await expect(online.locator('#offline-trip-status')).toHaveText(/^Saved for offline/, { timeout: 30_000 });
      await online.close();

      const ASSETS = /\/assets\/[^/]+\.(js|css)(\?.*)?$/;
      const fail = (route: Route) => route.abort('internetdisconnected');
      await context.setOffline(true);
      await context.route(ASSETS, fail);
      const cold = await ownerPage(context, s);
      await cold.goto(TRIP_URL);
      await expect(cold.locator('#trip-offline-banner p')).toHaveText(/^Saved copy from today at .+ - offline$/, { timeout: 15_000 });
      await expect(cold.locator('#today-section .cq-tools')).toBeVisible({ timeout: 15_000 });
      await addPlaceByName(cold, 'Nishiki Market stall');
      await expect(queueStatus(cold)).toHaveText('1 change waiting to send. They go out as soon as you are back online.');
      await expect(cold.locator('#today-section .today-place.is-waiting')).toHaveText('Nishiki Market stallWaiting to send');
      expect(await outboxEntries(cold)).toHaveLength(1);
      expect(s.posts()).toHaveLength(0);
      await cold.close(); // the tab is gone: nothing was in memory

      // Reopened, still offline: the change is found and still waiting.
      const again = await ownerPage(context, s);
      await again.goto(TRIP_URL);
      await expect(queueStatus(again)).toHaveText('1 change waiting to send. They go out as soon as you are back online.', { timeout: 15_000 });
      expect(s.posts()).toHaveLength(0);

      // The network is back: it is sent, once.
      await context.unroute(ASSETS, fail);
      await context.setOffline(false);
      await expect(queueStatus(again)).toHaveText('Sent 1 change.', { timeout: 20_000 });
      expect(s.posts()).toHaveLength(1);
      expect(s.act()).toBeTruthy();
      expect(await outboxEntries(again)).toEqual([]);
      info.annotations.push({ type: 'acceptance', description: 'saved offline, tab closed, reopened offline, sent once on reconnect' });
    });

    test('a change queued while the server is down waits, survives a reload, and "Send now" sends it', async ({ context }) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'Coffee stop');
      await expect(queueStatus(page)).toHaveText('1 change waiting to send. The server did not answer. Trying again soon.', { timeout: 15_000 });
      const [entry] = (await outboxEntries(page))!;
      expect(entry).toMatchObject({ kind: 'activity.create', state: 'pending', sub: 'test-user-id' });
      expect(entry!.attempts).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(entry)).not.toMatch(/Bearer|access_token|eyJ[A-Za-z0-9_-]{20,}/); // no token in the database

      await page.reload(); // the page was discarded and reopened
      await expect(queue(page)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('#change-queue .change-queue-item')).toHaveCount(1);
      s.mode = 'ok';
      await page.getByRole('button', { name: 'Send now' }).tap();
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.keys.size).toBe(1);
    });

    test('a lost answer does not duplicate: the same Idempotency-Key is sent again and the server holds ONE place', async ({ context }) => {
      const s = makeServer();
      s.loseAnswers = 1;
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'Takoyaki');
      await expect(queueStatus(page)).toContainText('1 change waiting to send.', { timeout: 15_000 });
      expect(s.posts()).toHaveLength(1); // applied on the server, the answer never arrived
      await page.getByRole('button', { name: 'Send now' }).tap();
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.posts()).toHaveLength(2);
      expect(s.posts()[0]!.key).toBe(s.posts()[1]!.key);
      const places = s.trip.destinations.find((d) => d.id === DEST)!.days[0]!.activities.filter((a) => a['name'] === 'Takoyaki');
      expect(places).toHaveLength(1);
    });

    test('a session that ends keeps the change: "Sign in to send 1 change", and it is sent after the next load', async ({ context }) => {
      const s = makeServer();
      s.mode = 'unauthorized';
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'Kept through a 401');
      await expect(queueStatus(page)).toHaveText('Sign in to send 1 change.', { timeout: 20_000 });
      await expect(page.locator('#change-queue .change-queue-actions').getByRole('button', { name: 'Sign in' })).toBeVisible();
      const kept = await outboxEntries(page);
      expect(kept).toHaveLength(1);
      expect(kept![0]).toMatchObject({ state: 'pending', attempts: 0 }); // untouched: a 401 is not a failure of the change

      s.mode = 'ok';
      await page.reload(); // signed in again
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 20_000 });
      expect(s.keys.size).toBe(1);
    });

    test('a collaborator changed the same notes: the "Change in conflict" card, nothing overwritten, three outcomes', async ({ context }) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await ready(page);
      await tools(page).getByRole('button', { name: 'Edit note' }).tap();
      await sheet(page).getByLabel('Note for Fushimi Inari').fill('Early, bring cash');
      await sheet(page).getByRole('button', { name: 'Save note' }).tap();
      await expect(page.locator('#today-section .today-now-notes')).toHaveText('Early, bring cash');
      await expect(queueStatus(page)).toContainText('1 change waiting to send.', { timeout: 15_000 });

      // Meanwhile somebody else saved other notes (version 5).
      s.act()['notes'] = 'Meet at 10';
      s.act()['version'] = 5;
      s.mode = 'ok';
      await page.getByRole('button', { name: 'Send now' }).tap();
      const card = page.locator('#change-queue .change-queue-conflict');
      await expect(card.getByRole('heading', { name: 'Change in conflict' })).toBeVisible({ timeout: 15_000 });
      await expect(queueStatus(page)).toHaveText('1 change is in conflict. Choose what to keep.');
      await expect(card.locator('.change-queue-version').nth(0)).toContainText('Meet at 10');
      await expect(card.locator('.change-queue-version').nth(1)).toContainText('Early, bring cash');
      expect(s.act()['notes']).toBe('Meet at 10'); // never overwritten
      const buttons = card.getByRole('button');
      await expect(buttons).toHaveText(['Keep mine', 'Keep theirs', 'Keep both']);
      for (const b of await buttons.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET);

      // Keep both: their notes, then the person's, sent on top of THEIR version.
      await card.getByRole('button', { name: 'Keep both' }).tap();
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.act()['notes']).toBe('Meet at 10\n\nEarly, bring cash');
      const patches = s.hits.filter((h) => h.method === 'PATCH');
      expect(patches.map((p) => p.ifMatch)).toEqual(['"4"', '"4"', '"5"']);
    });

    test('Keep theirs sends nothing; Keep mine sends on their version because the person chose it', async ({ context }) => {
      for (const choice of ['Keep theirs', 'Keep mine'] as const) {
        const s = makeServer();
        s.mode = 'down';
        const page = await ownerPage(context, s);
        await ready(page);
        await tools(page).getByRole('button', { name: 'Edit note' }).tap();
        await sheet(page).getByLabel('Note for Fushimi Inari').fill('Mine');
        await sheet(page).getByRole('button', { name: 'Save note' }).tap();
        await expect(queueStatus(page)).toContainText('waiting to send', { timeout: 15_000 });
        s.act()['notes'] = 'Theirs';
        s.act()['version'] = 5;
        s.mode = 'ok';
        await page.getByRole('button', { name: 'Send now' }).tap();
        await page.locator('#change-queue .change-queue-conflict').getByRole('button', { name: new RegExp(`^${choice}`) }).tap();
        if (choice === 'Keep theirs') {
          await expect(queue(page)).toBeHidden();
          expect(s.act()['notes']).toBe('Theirs');
          expect(s.hits.filter((h) => h.method === 'PATCH')).toHaveLength(2); // the two refused tries only: Keep theirs sent nothing more
        } else {
          await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
          expect(s.act()['notes']).toBe('Mine');
        }
        await page.close();
      }
    });

    test('the browser throws the database away: said while the page is open, and after a reload', async ({ context }) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'One');
      await addPlaceByName(page, 'Two');
      await expect(queueStatus(page)).toContainText('2 changes waiting to send.', { timeout: 15_000 });
      // Mid-session: the database is deleted under the open page.
      await page.evaluate(() => new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase('travelmap-offline'); r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve(); }));
      await expect(queueStatus(page)).toHaveText('This device removed 2 unsent changes before they were sent. Add them again.', { timeout: 15_000 });
      expect(s.posts().length).toBeGreaterThan(0);

      // After a reload, a database deleted while the page was closed: the count it left says it was not empty.
      const other = await ownerPage(context, s);
      await ready(other);
      await addPlaceByName(other, 'Three');
      await expect(queueStatus(other)).toContainText('1 change waiting to send.', { timeout: 15_000 });
      await page.close();
      await other.close();
      const blank = await context.newPage();
      await blank.goto('privacy.html');
      await blank.evaluate(() => new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase('travelmap-offline'); r.onsuccess = () => resolve(); r.onerror = () => resolve(); }));
      await blank.close();
      const back = await ownerPage(context, s);
      await ready(back);
      await expect(queueStatus(back)).toHaveText('This device removed 1 unsent change before it was sent. Add it again.', { timeout: 15_000 });
      // The queue works again from here.
      s.mode = 'ok';
      await addPlaceByName(back, 'Four');
      await expect(queueStatus(back)).toContainText('Sent 1 change.', { timeout: 15_000 });
    });

    test('a v1 database (the saved trip of WP-10) is upgraded (v2, then v3) and keeps the saved trip', async ({ context }) => {
      const s = makeServer();
      const seed = await context.newPage();
      await seed.goto('privacy.html');
      await seed.evaluate(
        () =>
          new Promise<void>((resolve, reject) => {
            const req = indexedDB.open('travelmap-offline', 1);
            req.onupgradeneeded = () => { req.result.createObjectStore('saved', { keyPath: 'key' }); };
            req.onsuccess = () => {
              const tx = req.result.transaction('saved', 'readwrite');
              tx.objectStore('saved').put({ key: 'test-user-id/31', sub: 'test-user-id', tripId: '31', v: 1, savedAt: 1, savedByUser: 1, trip: { id: 31, name: 'Saved long ago', destinations: [] }, budget: null, weather: {}, files: null, dataBytes: 10 });
              tx.oncomplete = () => { req.result.close(); resolve(); };
              tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
          }),
      );
      await seed.close();
      const page = await ownerPage(context, s);
      await ready(page); // the queue opens the database: v1 -> v2
      const state = await page.evaluate(
        () =>
          new Promise<{ version: number; stores: string[]; indexes: string[]; saved: Array<{ key: string; savedByUser: number }> }>((resolve) => {
            const req = indexedDB.open('travelmap-offline');
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(['saved', 'outbox']);
              const all = tx.objectStore('saved').getAll();
              all.onsuccess = () => {
                const out = { version: db.version, stores: [...db.objectStoreNames].sort(), indexes: [...tx.objectStore('outbox').indexNames], saved: (all.result as Array<{ key: string; savedByUser: number }>).map((r) => ({ key: r.key, savedByUser: r.savedByUser })) };
                db.close();
                resolve(out);
              };
            };
          }),
      );
      // The saved trip is still there (the page may have refreshed its contents from the server since: `savedByUser` is the
      // person's own save moment and is never moved by a refresh, so it proves it is the record that was written under v1).
      // WP-19 added the v3 step (the document stores) to the same chain: a v1 phone now ends at v3 with the outbox and the saved trip intact.
      expect(state).toEqual({ version: 3, stores: ['docblobs', 'documents', 'outbox', 'saved'], indexes: ['sub'], saved: [{ key: 'test-user-id/31', savedByUser: 1 }] });
    });

    test('50 waiting changes in a real IndexedDB go out in order, each key once', async ({ context }, info) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'Seed'); // creates the v2 database through the app itself
      await expect(queueStatus(page)).toContainText('waiting to send', { timeout: 15_000 });
      await page.close();
      const seed = await context.newPage();
      await seed.goto('privacy.html');
      await seed.evaluate(
        () =>
          new Promise<void>((resolve, reject) => {
            const req = indexedDB.open('travelmap-offline');
            req.onsuccess = () => {
              const tx = req.result.transaction('outbox', 'readwrite');
              const store = tx.objectStore('outbox');
              store.clear();
              for (let i = 0; i < 50; i++) {
                store.put({
                  v: 1, id: `bulk-${String(i).padStart(3, '0')}-aaaa`, sub: 'test-user-id', tripId: '31', seq: 1_000_000_000_000_000 + i, kind: 'activity.create',
                  target: { destId: '__DEST__', dayId: '__DAY__' }, payload: { name: `Bulk ${i}`, order_index: i }, ifMatch: null, base: null, name: `Bulk ${i}`,
                  createdAt: 1, attempts: 0, nextAttemptAt: 0, state: 'pending', error: null, theirs: null,
                });
              }
              tx.oncomplete = () => { req.result.close(); resolve(); };
              tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
          }),
      );
      await seed.close();
      // The seeded targets point at the real destination and day.
      const fix = await context.newPage();
      await fix.goto('privacy.html');
      await fix.evaluate(
        ([dest, dayId]) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.open('travelmap-offline');
            req.onsuccess = () => {
              const tx = req.result.transaction('outbox', 'readwrite');
              const store = tx.objectStore('outbox');
              const all = store.getAll();
              all.onsuccess = () => { for (const e of all.result) { e.target = { destId: String(dest), dayId: String(dayId) }; store.put(e); } };
              tx.oncomplete = () => { req.result.close(); resolve(); };
            };
          }),
        [DEST, DAY],
      );
      await fix.close();

      s.mode = 'ok';
      s.hits.length = 0;
      const started = Date.now();
      const back = await ownerPage(context, s);
      await back.goto(TRIP_URL);
      await expect(queueStatus(back)).toHaveText('Sent 50 changes.', { timeout: 60_000 });
      info.annotations.push({ type: 'queue-50-ms', description: String(Date.now() - started) });
      expect(s.posts()).toHaveLength(50);
      expect(new Set(s.posts().map((p) => p.key)).size).toBe(50);
      expect(s.posts().map((p) => p.body['name'])).toEqual(Array.from({ length: 50 }, (_, i) => `Bulk ${i}`));
      expect(await outboxEntries(back)).toEqual([]);
    });

    test('Add here asks for the location only after the tap, once, and sends only the pin of the place', async ({ context }) => {
      await context.grantPermissions(['geolocation']);
      await context.setGeolocation({ latitude: 35.0116, longitude: 135.7681, accuracy: 20 });
      const s = makeServer();
      const page = await ownerPage(context, s);
      await page.addInitScript(() => {
        let reads = 0;
        const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
        navigator.geolocation.getCurrentPosition = (ok, fail, options) => { reads++; (window as unknown as { __reads: number }).__reads = reads; return real(ok, fail, options); };
        navigator.geolocation.watchPosition = () => { (window as unknown as { __watch: number }).__watch = 1; return 0; };
      });
      await ready(page);
      await tools(page).getByRole('button', { name: 'Add a place here' }).tap();
      await expect(sheet(page).getByText('Used once to put a pin where you are. Not stored or sent.')).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __reads?: number }).__reads ?? 0), 'nothing was asked before the tap').toBe(0);
      await sheet(page).getByRole('button', { name: 'Use my location' }).tap();
      await expect(sheet(page).locator('.cq-geo-status')).toHaveText(/^Pin set at 35\.01160, 135\.76810 \(about \d+ m\)\.$/);
      expect(await page.evaluate(() => (window as unknown as { __reads?: number }).__reads)).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { __watch?: number }).__watch ?? 0)).toBe(0);
      await sheet(page).getByRole('button', { name: 'Add place' }).tap();
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.posts()[0]!.body).toEqual({ name: 'Pinned place', order_index: 2, lat: 35.0116, lng: 135.7681 });
    });

    test('Add here with the location refused: a sentence, the editor link, and the place can still be added by name', async ({ context }) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      await page.addInitScript(() => {
        navigator.geolocation.getCurrentPosition = (_ok, fail) => { fail?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError); };
      });
      await ready(page);
      await tools(page).getByRole('button', { name: 'Add a place here' }).tap();
      await sheet(page).getByRole('button', { name: 'Use my location' }).tap();
      await expect(sheet(page).locator('.cq-error')).toContainText('Location is blocked for this site. Add the place by name');
      await expect(sheet(page).getByRole('link', { name: 'Search for a place in the editor' })).toHaveAttribute('href', `trip-edit.html?tripId=${TRIP_ID}`);
      await sheet(page).getByLabel('Name').fill('By name');
      await sheet(page).getByRole('button', { name: 'Add place' }).tap();
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 15_000 });
      expect(s.posts()[0]!.body).toEqual({ name: 'By name', order_index: 2 });
    });

    test('quick expense: amount and category, the last currency, the converted amount, queued offline and sent once', async ({ context }) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      await ready(page);
      await tools(page).getByRole('button', { name: 'Add an expense' }).tap();
      await expect(sheet(page)).toBeVisible();
      await sheet(page).getByLabel('Currency').selectOption('JPY');
      await sheet(page).getByLabel('Amount').fill('1500');
      await expect(sheet(page).locator('.cq-about')).toHaveText('About €9.75 at your saved exchange rate.');
      await context.setOffline(true); // the rates were read when the sheet opened; saving needs no network
      await sheet(page).getByText('Transport', { exact: true }).tap();
      await sheet(page).getByRole('button', { name: 'Save expense' }).tap();
      await expect(queueStatus(page)).toHaveText('1 change waiting to send. They go out as soon as you are back online.');
      await expect(page.locator('#change-queue .change-queue-item')).toContainText('Expense: ¥1,500, Transport');
      expect(s.posts()).toHaveLength(0);
      await context.setOffline(false);
      await expect(queueStatus(page)).toHaveText('Sent 1 change.', { timeout: 20_000 });
      expect(s.expenses).toHaveLength(1);
      expect(s.expenses[0]).toMatchObject({ kind: 'actual', category: 'transport', description: 'Transport', amount_minor: 1500, currency: 'JPY', paid_on: '2027-03-07' });
      // The next sheet starts on the last currency and category.
      await tools(page).getByRole('button', { name: 'Add an expense' }).tap();
      await expect(sheet(page).getByLabel('Currency')).toHaveValue('JPY');
      await expect(sheet(page).getByRole('radio', { name: 'Transport' })).toBeChecked();
    });

    test('Share this place uses the system share sheet with the Maps link; Keep the screen on asks for the screen wake lock and releases it', async ({ context }) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      await page.addInitScript(() => {
        const w = window as unknown as { __shared: unknown[]; __wake: string[] };
        w.__shared = [];
        w.__wake = [];
        Object.defineProperty(navigator, 'share', { value: async (data: unknown) => { w.__shared.push(data); }, configurable: true });
        Object.defineProperty(navigator, 'wakeLock', {
          value: {
            request: async (type: string) => {
              w.__wake.push(`request:${type}`);
              const listeners: Array<() => void> = [];
              const sentinel = { released: false, release: async () => { sentinel.released = true; w.__wake.push('release'); listeners.forEach((l) => l()); }, addEventListener: (_: string, l: () => void) => listeners.push(l) };
              return sentinel;
            },
          },
          configurable: true,
        });
      });
      await ready(page);
      await tools(page).getByRole('button', { name: 'Share this place' }).tap();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
      const shared = (await page.evaluate(() => (window as unknown as { __shared: Array<{ url: string; title: string }> }).__shared))[0]!;
      expect(shared.url).toMatch(/^https:\/\/(www\.google\.com\/maps\/search\/|maps\.apple\.com\/)/);
      expect(shared.title).toBe('Share Fushimi Inari');

      const toggle = tools(page).getByRole('switch', { name: 'Keep the screen on' });
      await expect(toggle).not.toBeChecked();
      expect(await page.evaluate(() => (window as unknown as { __wake: string[] }).__wake)).toEqual([]); // never on its own
      await toggle.check();
      await expect(tools(page).locator('.cq-wake-note')).toHaveText('The screen stays on while this page is open and visible.');
      await toggle.uncheck();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __wake: string[] }).__wake)).toEqual(['request:screen', 'release']);
    });

    test('without Share and Wake Lock the page offers neither (and copies the link)', async ({ context }) => {
      const s = makeServer();
      const page = await ownerPage(context, s);
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
        Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true });
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as unknown as { __copied: string }).__copied = t; } }, configurable: true });
      });
      await ready(page);
      await expect(tools(page).getByRole('switch')).toHaveCount(0);
      await tools(page).getByRole('button', { name: 'Share this place' }).tap();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? '')).toMatch(/^https:\/\/(www\.google\.com\/maps\/search\/|maps\.apple\.com\/)/);
    });

    test('mobile lens: each action once, targets of 44 px, no horizontal scroll at 390, 320 and 195 px, sheets included', async ({ context }) => {
      const s = makeServer();
      s.mode = 'down';
      for (const width of [390, 320, 195]) {
        const page = await ownerPage(context, s, width);
        await ready(page);
        for (const name of ['Add a place here', 'Add an expense', 'Edit note', 'Share this place']) {
          const button = tools(page).getByRole('button', { name });
          await expect(button).toHaveCount(1);
          // The Today card redraws while the page settles (WebKit under load: the button was detached between the count and the
          // box, a null box): wait until a box can be read, then check it.
          let box = null as { width: number; height: number } | null;
          await expect.poll(async () => { box = await button.boundingBox(); return box !== null; }, { message: `${name} has a box at ${width}` }).toBe(true);
          expect(box!.height, `${name} at ${width}`).toBeGreaterThanOrEqual(MIN_TARGET);
          expect(box!.width, `${name} at ${width}`).toBeGreaterThanOrEqual(MIN_TARGET);
          await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1); // once on the whole page
        }
        await addPlaceByName(page, `Wide ${width}`);
        await expect(queue(page)).toBeVisible({ timeout: 15_000 });
        expect(await noOverflow(page), `queue section at ${width}`).toBe(true);
        // One atomic read: the queue line can redraw between two separate reads, which detached a button mid-loop (a null boundingBox).
        await expect
          .poll(() => page.evaluate(() => Math.min(Infinity, ...[...document.querySelectorAll<HTMLElement>('#change-queue button')].filter((b) => b.getClientRects().length > 0).map((b) => b.getBoundingClientRect().height))), { message: `smallest queue button at ${width}` })
          .toBeGreaterThanOrEqual(MIN_TARGET);
        await tools(page).getByRole('button', { name: 'Add an expense' }).tap();
        await expect(sheet(page)).toBeVisible();
        expect(await noOverflow(page), `expense sheet at ${width}`).toBe(true);
        // The sheet slides in: a box read while it moves is still below the screen (WebKit, slower to animate, showed it:
        // 662 + 44 against a 700 px viewport). Wait for it to come to rest, then it must be fully on screen.
        const viewport = page.viewportSize()!;
        const saveExpense = sheet(page).getByRole('button', { name: 'Save expense' });
        await expect
          .poll(async () => { const b = await saveExpense.boundingBox(); return b ? b.y + b.height : Infinity; }, { message: `Save expense on screen at ${width}` })
          .toBeLessThanOrEqual(viewport.height);
        expect((await saveExpense.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET);
        await sheet(page).getByRole('button', { name: 'Close' }).tap();
        await page.close();
        s.hits.length = 0;
      }
    });

    test('Spanish (voseo) and dark mode: the status, the card and the sheets', async ({ context }) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await page.addInitScript(() => window.localStorage.setItem('travelmap.locale', 'es'));
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await ready(page);
      await expect(tools(page).getByRole('button', { name: 'Agregar un lugar acá' })).toBeVisible();
      await tools(page).getByRole('button', { name: 'Agregar un lugar acá' }).tap();
      await expect(sheet(page).getByText('Se utiliza una sola vez para poner un pin donde estás. No se guarda ni se envía.')).toBeVisible();
      await sheet(page).getByLabel('Nombre').fill('Ramen');
      await sheet(page).getByRole('button', { name: 'Agregar lugar' }).tap();
      await expect(queueStatus(page)).toContainText('1 cambio esperando para enviarse.', { timeout: 15_000 });
      await page.screenshot({ path: test.info().outputPath('queue-es-dark.png') });
      await tools(page).getByRole('button', { name: 'Editar nota' }).tap();
      await sheet(page).getByLabel('Nota de Fushimi Inari').fill('Temprano, llevá efectivo');
      await sheet(page).getByRole('button', { name: 'Guardar nota' }).tap();
      s.act()['notes'] = 'Nos vemos a las 10';
      s.act()['version'] = 5;
      s.mode = 'ok';
      const card = page.locator('#change-queue .change-queue-conflict');
      // The queue also retries by itself on its backoff timer, which can fire between the server coming back and this tap (under load
      // the steps above take longer than the 2 s first backoff): the card then appears before the tap and "Send now" leaves the page.
      // Either way is the send being triggered, so tap while the button is there and require the card, as before.
      await expect(async () => {
        if (!(await card.isVisible())) await page.getByRole('button', { name: 'Enviar ahora' }).tap({ timeout: 2_000 });
        await expect(card.getByRole('heading', { name: 'Cambio en conflicto' })).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      await expect(card.getByRole('button')).toHaveText(['Quedarme con la mía', 'Quedarme con la suya', 'Conservar las dos']);
      await page.screenshot({ path: test.info().outputPath('conflict-es-dark.png') });
    });

    test('signing out with changes waiting asks first, and Cancel keeps the queue', async ({ context }, info) => {
      const s = makeServer();
      s.mode = 'down';
      const page = await ownerPage(context, s);
      await ready(page);
      await addPlaceByName(page, 'Unsent');
      await expect(queueStatus(page)).toContainText('1 change waiting to send.', { timeout: 15_000 });
      const dialogs: string[] = [];
      page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
      await page.goto('profile.html');
      await page.locator('#btn-logout').tap();
      await expect.poll(() => dialogs.length).toBe(1);
      expect(dialogs[0]).toBe('1 change has not been sent yet. If you sign out now it is deleted from this device. Sign out anyway?');
      expect(await outboxEntries(page)).toHaveLength(1); // Cancel: still signed in, still queued
    });
  });
}
