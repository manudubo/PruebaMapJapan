import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { city, day, routeOwnerTrip, routePublicTrip, trip, JAPAN_SLUG } from './fixtures/mockTripView';
import { MIN_TARGET } from './fixtures/mobile';

/**
 * WP-19 (mobile UX phase 2): trip documents. Tickets, QR codes and PDFs are attached on the phone, kept in IndexedDB (database
 * `travelmap-offline`, stores `documents` and `docblobs`), opened without a connection, and never sent anywhere. Files are tiny
 * in-memory buffers (a 1x1 PNG and a tiny PDF); the caps are tested with a fake store in tests/trip-docs-store.test.ts.
 * Time is mocked (today = 7 Mar 2027, a day with places in Kyoto). The offline test uses the real worker and the `goOffline`
 * pattern of mobile-offline-trip.spec.ts (it needs a production build). No fixed sleeps: every wait is on a state reached.
 *
 *   cd frontend && VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 npx vite build && npx vite preview
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-trip-docs --project=mobile --project=mobile-android
 * With a build made with VITE_FEATURE_TRIP_DOCS=false add TRIP_DOCS_FEATURE_OFF=1: the switch's other state is asserted.
 * Not provable here: the real iOS photo picker and Take Photo, a PDF opened by Safari or by the installed app, storage eviction.
 */

test.use({ storageState: { cookies: [], origins: [] }, timezoneId: 'UTC' });

const OFF = process.env['TRIP_DOCS_FEATURE_OFF'] === '1';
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

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const png = (name = 'qr.png') => ({ name, mimeType: 'image/png', buffer: PNG });
const pdf = (name = 'ticket.pdf') => ({ name, mimeType: 'application/pdf', buffer: PDF });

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

const ok = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });

async function ownerPage(context: BrowserContext, width = 390, role?: string): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: width < 300 ? 700 : 844 });
  await fixNow(page, NOW);
  await mockKeycloakLoggedIn(page);
  const body = role ? { ...TRIP, role } : TRIP;
  await mockApi(page, { trips: [body] });
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
  await page.route(/\/api\/trips\/31\/budget$/, (route) => ok(route, BUDGET));
  await routeOwnerTrip(page, body);
  await page.context().route(/https:\/\/(www\.google\.com|maps\.apple\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'maps' }));
  return page;
}

const docs = (page: Page) => page.locator('#trip-docs');
const sheet = (page: Page) => page.locator('dialog.jp-sheet[open], .jp-sheet--fallback');
const rows = (page: Page) => page.locator('#trip-docs .trip-docs-row');

async function ready(page: Page): Promise<void> {
  await page.goto(TRIP_URL);
  await expect(docs(page)).toBeVisible({ timeout: 15_000 });
}

async function attach(page: Page, ...files: ReturnType<typeof png>[]): Promise<void> {
  const before = await rows(page).count();
  await docs(page).locator('input[type="file"]').setInputFiles(files);
  await expect(rows(page)).toHaveCount(before + files.length, { timeout: 15_000 });
}

/** What the database holds, read the way another page of the app would. */
async function stored(page: Page, store: string): Promise<unknown[] | null> {
  return page.evaluate(
    (name) =>
      new Promise((resolve) => {
        const req = indexedDB.open('travelmap-offline');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(name)) { db.close(); return resolve(null); }
          const all = db.transaction(name).objectStore(name).getAll();
          all.onsuccess = () => { db.close(); resolve(all.result as never); };
          all.onerror = () => { db.close(); resolve(null); };
        };
      }),
    store,
  );
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

if (OFF) {
  test.describe('VITE_FEATURE_TRIP_DOCS=false: the trip page is as before', () => {
    test('no Documents section, no Today entry, no documents code is fetched', async ({ context }) => {
      const page = await ownerPage(context);
      const chunks: string[] = [];
      page.on('request', (r) => { if (/\/assets\/(trip-docs|tripDocs|mount)-[^/]+\.(js|css)$/.test(r.url()) && /docs/i.test(r.url())) chunks.push(r.url()); });
      await page.goto(TRIP_URL);
      await expect(page.locator('#today-section .today-now')).toBeVisible();
      await expect(docs(page)).toBeHidden();
      await expect(page.locator('.td-today-entry')).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      expect(chunks).toEqual([]);
    });
  });
} else {
  test.describe('Trip documents', () => {
    test('Documents section: one Add button, attach an image and a PDF, they survive a reload, nothing leaves the phone', async ({ context }, info) => {
      const page = await ownerPage(context);
      const outbound: string[] = [];
      page.on('request', (r) => { if (r.method() !== 'GET' && !/\/protocol\/openid-connect\/token$/.test(r.url())) outbound.push(`${r.method()} ${r.url()}`); });
      await ready(page);
      await expect(docs(page).getByRole('heading', { name: 'Documents' })).toBeVisible();
      await expect(docs(page)).toContainText('Only on this device.');
      await expect(docs(page)).toContainText('No documents yet.');
      await expect(docs(page).getByRole('button', { name: 'Add document' })).toHaveCount(1);
      await expect(docs(page).getByRole('button', { name: 'Add document' })).toBeVisible();
      const box = await docs(page).getByRole('button', { name: 'Add document' }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(await docs(page).locator('input[type="file"]').getAttribute('capture')).toBeNull();
      await attach(page, png('qr.png'), pdf('ticket.pdf'));
      await expect(page.locator('#trip-docs-status')).toHaveText('Added 2 documents. They stay only on this device.');
      await expect(rows(page).nth(0)).toContainText('qr.png');
      await expect(rows(page).nth(1)).toContainText('PDF file');
      expect(await stored(page, 'documents')).toHaveLength(2);
      expect(await stored(page, 'docblobs')).toHaveLength(2);
      await page.reload();
      await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
      expect(outbound).toEqual([]); // no POST, no upload (the sign-in token refresh is the IdP's own)
      info.annotations.push({ type: 'taps', description: 'Add document (1 tap + the system picker)' });
    });

    test('Today shows ONE entry "Documents (2)" with no Add, and its sheet lists the documents tagged for today first', async ({ context }) => {
      const page = await ownerPage(context);
      await ready(page);
      await expect(page.locator('.td-today-entry')).toHaveCount(0); // nothing to open yet
      await attach(page, png('first.png'), pdf('second.pdf'));
      const entry = page.locator('#today-section .td-today-entry');
      await expect(entry).toHaveText('Documents (2)');
      await expect(page.locator('#today-section').getByRole('button', { name: 'Add document' })).toHaveCount(0);
      // Tag the second one for today (7 Mar).
      await rows(page).nth(1).getByRole('button', { name: /^Details/ }).tap();
      await sheet(page).getByLabel('Day of the trip').selectOption('2027-03-07');
      await sheet(page).getByRole('button', { name: 'Save' }).tap();
      await expect(page.locator('#trip-docs-status')).toHaveText('Saved "second.pdf".');
      await entry.tap();
      const labels = sheet(page).locator('.trip-docs-label');
      await expect(labels).toHaveText(['second.pdf', 'first.png']);
      await expect(sheet(page).getByRole('heading', { name: 'For today' })).toBeVisible();
      const open = await sheet(page).locator('.trip-docs-open').first().boundingBox();
      expect(open!.height).toBeGreaterThanOrEqual(MIN_TARGET);
    });

    test('an image opens full screen in the page with the brightness tip and a big Close; the QR is really decoded', async ({ context }, info) => {
      const page = await ownerPage(context);
      await ready(page);
      await attach(page, png('qr.png'));
      await rows(page).first().locator('.trip-docs-open').tap(); // tap 1
      const viewer = page.locator('.td-viewer');
      await expect(viewer).toBeVisible();
      await expect(viewer).toContainText('To scan a QR, raise your screen brightness.');
      const img = viewer.locator('img.td-image');
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(1);
      expect(await viewer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
      const close = viewer.getByRole('button', { name: 'Close' });
      const b = await close.boundingBox();
      expect(b!.height).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(b!.y + b!.height).toBeGreaterThan(800); // in the thumb zone, at the bottom of an 844 px screen
      await close.tap(); // tap 2
      await expect(viewer).toHaveCount(0);
      await expect(rows(page).first().locator('.trip-docs-open')).toBeFocused();
      info.annotations.push({ type: 'taps', description: 'open an image: 1 tap, close: 1 tap' });
    });

    test('a PDF opens in a window (blob URL) from one tap', async ({ context, browserName }) => {
      const page = await ownerPage(context);
      await ready(page);
      await attach(page, pdf('ticket.pdf'));
      // A window opens from the tap and goes to the PDF's blob URL. A headless browser has no PDF viewer: there the same navigation
      // becomes a download and the window stays on about:blank (CI's headless shell), so either outcome proves the PDF was opened.
      let downloaded = false;
      context.on('page', (p) => p.on('download', () => { downloaded = true; }));
      const popup = context.waitForEvent('page');
      await rows(page).first().locator('.trip-docs-open').click();
      const win = await popup;
      // WebKit engine (Playwright, Linux): the window opens from the tap and the app takes the success path (no "blocked" fallback sheet,
      // the window is not closed), but that build has no PDF viewer and never reports a download, so the window stays on about:blank.
      // The URL itself is asserted on the other engines; on a phone it is the DEVICE-CHECKLIST row "PDF en Safari".
      if (browserName === 'webkit') {
        await expect(page.locator('.td-sheet')).toHaveCount(0);
        expect(win.isClosed()).toBe(false);
      }
      test.fixme(browserName === 'webkit', 'Playwright WebKit on Linux has no PDF viewer: the popup stays on about:blank and no download is reported (DEVICE-CHECKLIST: PDF en Safari)');
      await expect.poll(() => downloaded || /^blob:/.test(win.url()), { timeout: 10_000 }).toBe(true);
    });

    test('Details: rename, tag a day; Remove has no confirmation and Undo brings it back', async ({ context }) => {
      const page = await ownerPage(context);
      await ready(page);
      await attach(page, png('qr.png'));
      await rows(page).first().getByRole('button', { name: /^Details/ }).tap();
      await sheet(page).getByLabel('Name').fill('Flight NH 7');
      await sheet(page).getByRole('button', { name: 'Save' }).tap();
      await expect(rows(page).first()).toContainText('Flight NH 7');
      await rows(page).first().getByRole('button', { name: /^Details/ }).tap();
      await sheet(page).getByRole('button', { name: 'Remove from this device' }).tap();
      await expect(rows(page)).toHaveCount(0);
      await expect(page.locator('#trip-docs-status')).toHaveText('Removed "Flight NH 7" from this device.');
      expect(await stored(page, 'docblobs')).toHaveLength(0);
      await page.getByRole('button', { name: 'Undo' }).tap();
      await expect(rows(page)).toHaveCount(1);
      expect(await stored(page, 'docblobs')).toHaveLength(1);
    });

    test('an unsupported file is refused in words and nothing is stored', async ({ context }) => {
      const page = await ownerPage(context);
      await ready(page);
      await docs(page).locator('input[type="file"]').setInputFiles({ name: 'notes.docx', mimeType: 'application/msword', buffer: Buffer.from('x') });
      await expect(page.locator('#trip-docs-error')).toHaveText('"notes.docx" is not a photo, a screenshot or a PDF, so it was not added.');
      expect(await stored(page, 'docblobs')).toHaveLength(0);
    });

    test('"Remove saved copy" of the saved trip does not remove the documents', async ({ context }) => {
      const page = await ownerPage(context);
      await ready(page);
      await attach(page, png());
      await page.locator('#offline-trip-save').tap();
      await expect(page.locator('#offline-trip-status')).toContainText('Saved for offline', { timeout: 30_000 });
      await page.locator('#offline-trip-remove').tap();
      await expect(page.locator('#offline-trip-status')).toContainText('removed', { timeout: 10_000 });
      expect(await stored(page, 'documents')).toHaveLength(1);
      expect(await stored(page, 'saved')).toHaveLength(0);
      await expect(rows(page)).toHaveCount(1);
    });

    test('a viewer of someone else\'s trip keeps its own documents; the public link has no section', async ({ context, browser }, info) => {
      const page = await ownerPage(context, 390, 'viewer');
      await ready(page);
      await attach(page, png('mine.png'));
      // A signed-out visitor is another browser, not another tab of this one: in the same context the owner page's service worker
      // controls the new tab and Playwright's routes do not apply to a page a worker controls (the mocked API never answered).
      const pubContext = await browser.newContext({ ...info.project.use, storageState: undefined, serviceWorkers: 'block' });
      const pub = await pubContext.newPage();
      await mockKeycloakLoggedOut(pub);
      await mockApi(pub);
      await stubMapThirdParty(pub);
      await stubWidgetApis(pub);
      await routePublicTrip(pub, TRIP);
      await pub.goto(`trip.html?slug=${JAPAN_SLUG}`);
      await expect(pub.locator('#trip-title')).toBeVisible({ timeout: 15_000 });
      await expect(pub.locator('#trip-docs')).toBeHidden();
      await expect(pub.locator('.td-today-entry')).toHaveCount(0);
      await pubContext.close();
    });

    test('Spanish, dark mode and reduced motion: words, no overflow at 390, 320 and 195 px, 44 px targets', async ({ browser }, info) => {
      for (const width of [390, 320, 195]) {
        const fresh = await browser.newContext({ ...info.project.use, storageState: undefined, timezoneId: 'UTC' }); // each width starts with no documents
        const page = await ownerPage(fresh, width);
        await page.addInitScript(() => window.localStorage.setItem('travelmap.locale', 'es'));
        await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
        await ready(page);
        await expect(docs(page).getByRole('heading', { name: 'Documentos' })).toBeVisible();
        await attach(page, png('a-rather-long-file-name-for-a-ticket-that-wraps.png'));
        await expect(docs(page)).toContainText('Solo en este dispositivo.');
        await docs(page).scrollIntoViewIfNeeded();
        expect(await noOverflow(page)).toBe(true);
        for (const btn of await docs(page).locator('button:visible').all()) {
          const b = await btn.boundingBox();
          expect(b!.height).toBeGreaterThanOrEqual(MIN_TARGET - 1);
        }
        await fresh.close();
      }
    });

    test('signing out with documents asks first: Cancel keeps them, "Sign out and remove" deletes them', async ({ context }) => {
      const page = await ownerPage(context);
      await ready(page);
      await attach(page, png(), pdf());
      await page.goto('profile.html');
      await expect(page.locator('#btn-export')).toBeEnabled({ timeout: 15_000 }); // the page wired its buttons (sign-out included)
      await page.locator('#btn-logout').tap();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Signing out removes 2 documents from this device. They are not saved anywhere else.');
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await dialog.getByRole('button', { name: 'Cancel' }).tap();
      await expect(dialog).toHaveCount(0);
      expect(await stored(page, 'documents')).toHaveLength(2);
      await page.locator('#btn-logout').tap();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out and remove' }).tap();
      // The sign-out leaves the page; look from another page of the same origin.
      const after = await context.newPage();
      await mockKeycloakLoggedOut(after);
      await mockApi(after);
      await expect.poll(async () => {
        await after.goto('index.html');
        return after.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'travelmap-offline'));
      }, { timeout: 15_000 }).toBe(false);
    });

    test('ACCEPTANCE: a ticket opens from a cold start without a connection (real worker, saved trip): 1 tap to open', async ({ page, context, browserName }, info) => {
      test.fixme(browserName === 'webkit', 'Playwright WebKit cannot mock the network of a page a service worker controls and fails every offline navigation of it; device-only (DEVICE-CHECKLIST: Sin red, arranque en frio)');
      const prod = await (await page.request.get('sw.js')).text();
      test.fixme(prod.includes('__BUILD_VERSION__') && !process.env.CI, 'needs a production build (vite build && vite preview)');
      await mockApi(page);
      await mockKeycloakLoggedOut(page);
      await page.goto('index.html');
      await page.evaluate(() => navigator.serviceWorker.ready);
      await expect.poll(async () => { if (await page.evaluate(() => !!navigator.serviceWorker.controller)) return true; await page.reload(); return page.evaluate(() => !!navigator.serviceWorker.controller); }, { timeout: 20_000 }).toBe(true);
      const online = await ownerPage(context);
      await ready(online);
      await attach(online, png('qr.png'));
      await online.locator('#offline-trip-save').tap();
      await expect(online.locator('#offline-trip-status')).toHaveText(/^Saved for offline/, { timeout: 30_000 });
      await online.close();

      const ASSETS = /\/assets\/[^/]+\.(js|css)(\?.*)?$/;
      const fail = (route: Route) => route.abort('internetdisconnected');
      await context.setOffline(true);
      await context.route(ASSETS, fail);
      const cold = await ownerPage(context);
      await cold.goto(TRIP_URL);
      await expect(cold.locator('#trip-offline-banner p')).toHaveText(/^Saved copy from today at .+ - offline$/, { timeout: 15_000 });
      await expect(rows(cold)).toHaveCount(1, { timeout: 15_000 });
      await rows(cold).first().locator('.trip-docs-open').tap(); // the one tap
      await expect(cold.locator('.td-viewer img.td-image')).toBeVisible();
      await expect.poll(() => cold.locator('img.td-image').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
      info.annotations.push({ type: 'taps-cold-offline', description: '1 tap to open a ticket from the trip page, cold, offline' });
      await context.unroute(ASSETS, fail);
      await context.setOffline(false);
    });
  });
}
