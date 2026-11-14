import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';

/**
 * A page that was NEVER opened with a connection, opened offline, must say something specific.
 * docs/design/mobile-ux-v2/research/04, D-04 (owner: WP-02). mobile-offline.spec.ts proves the app shell opens as
 * itself offline, but it only asserts that `#main-content` exists: a page stuck on "Loading trip..." forever passes
 * that check. This spec asks for what the person needs to see.
 *
 * Route measured in D-04: open index.html, wait until the service worker CONTROLS the origin (it caches the HTML of
 * every shell page at install, but the JS chunks of trip, trip-edit and dashboard only when a page that asks for them
 * is opened under its control), go offline, open a page never visited. The HTML shell comes from the cache, the page's
 * module does not, and nothing tells the person so.
 *
 * "Specific content", within 4 s of the navigation settling (the WP-02 criterion), is EITHER of:
 *   - the real screen (the module arrived: `#trip-title` is the trip, `#te-workspace` is the editor), or
 *   - a visible message in the page that says the page is offline or unavailable (regex OFFLINE_MESSAGE) AND a link back to
 *     the start page, so the person is not left on a dead screen.
 * "Loading trip..." and "Changes save automatically" alone are NOT specific content.
 * WP-02 may choose either route (a minimal inline script with the message, or pre-caching the chunks); both pass.
 *
 * KNOWN DEFECT. trip.html and trip-edit.html fail today: they carry `test.fail(true, ...)`, so the suite is green now
 * and turns RED the day WP-02 fixes D-04, which forces WP-02 to delete the annotation and keep the guard.
 *
 * Needs a PRODUCTION build (the worker is registered only when import.meta.env.PROD), like mobile-offline.spec.ts:
 *   cd frontend && npm run build && npm run preview     (or E2E_BASE_URL on a built copy)
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-offline-cold --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

/** The WP-02 wording is "Sin conexion: esta pagina no esta disponible sin haberla abierto antes" (Spanish) or its English twin. */
const OFFLINE_MESSAGE = /offline|sin conexi[oó]n|no (internet )?connection|not available|unavailable|can(?:'|’)t reach|cannot reach/i;
const SPECIFIC_WITHIN_MS = 4000;

async function isProdBuild(page: Page): Promise<boolean> {
  const res = await page.request.get('sw.js');
  const body = await res.text();
  return res.ok() && !body.includes('__BUILD_VERSION__');
}

async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => {
      if (await page.evaluate(() => !!navigator.serviceWorker.controller)) return true;
      await page.reload();
      return page.evaluate(() => !!navigator.serviceWorker.controller);
    }, { timeout: 20_000 })
    .toBe(true);
}

async function cachedUrls(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) out.push(...(await (await caches.open(name)).keys()).map((r) => r.url));
    return out;
  });
}

interface Cold {
  name: string;
  url: string;
  /** The real screen is up. */
  realScreen: (page: Page) => Promise<boolean>;
  /** Owner of the defect, when the page fails today. */
  defect?: string;
}

const COLD: Cold[] = [
  {
    name: 'trip.html',
    url: 'trip.html?tripId=11',
    realScreen: (page) => page.locator('#trip-title').evaluate((el) => !/loading/i.test(el.textContent ?? '')),
    defect: 'D-04; WP-02 removes this line',
  },
  {
    name: 'trip-edit.html',
    url: 'trip-edit.html?tripId=11',
    realScreen: (page) => page.locator('#te-workspace').isVisible(),
    defect: 'D-04; WP-02 removes this line',
  },
];

/** The message is visible and the way home is a real link. */
async function offlineMessageWithHome(page: Page): Promise<boolean> {
  return page.evaluate((src) => {
    const re = new RegExp(src.source, src.flags);
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden]');
    };
    const main = document.querySelector('#main-content') ?? document.body;
    const said = Array.from(main.querySelectorAll('p, h1, h2, h3, [role=alert], [role=status], div, span'))
      .some((el) => visible(el) && el.children.length === 0 && re.test(el.textContent ?? ''));
    const home = Array.from(document.querySelectorAll('a[href]'))
      .some((a) => visible(a) && /(^|\/)(index\.html)?(#.*)?$/.test(new URL((a as HTMLAnchorElement).href).pathname.replace(/^.*\/PruebaMapJapan/, '')));
    return said && home;
  }, { source: OFFLINE_MESSAGE.source, flags: OFFLINE_MESSAGE.flags });
}

test.describe('a page never opened, opened offline (D-04)', () => {
  test.beforeEach(async ({ page }) => {
    const prod = await isProdBuild(page);
    test.fixme(!prod && !process.env.CI, 'needs a production build (npm run build && npm run preview)');
    expect(prod, 'sw.js must be the built service worker').toBe(true);
    await mockApi(page);
    await mockKeycloakLoggedOut(page);
  });

  // The detector itself, on a page that works: test.fail below would hide a detector that can never say yes.
  test('control: the detector accepts a message with a way home and refuses the bare loading state', async ({ page }) => {
    await page.goto('index.html');
    const put = (html: string) => page.evaluate((h) => {
      let host = document.getElementById('zz-probe');
      if (!host) { host = document.createElement('div'); host.id = 'zz-probe'; (document.querySelector('#main-content') ?? document.body).appendChild(host); }
      host.innerHTML = h;
    }, html);
    await put('<p>Loading trip…</p><a href="index.html">Home</a>');
    expect(await offlineMessageWithHome(page)).toBe(false);
    await put('<p>Offline: this page is not available until you open it once with a connection.</p><a href="index.html">Back to home</a>');
    expect(await offlineMessageWithHome(page)).toBe(true);
  });

  for (const cold of COLD) {
    test(`${cold.name} says something specific within 4 s, not only #main-content`, async ({ page, context }) => {
      if (cold.defect) test.fail(true, `known defect ${cold.defect}`);

      await page.goto('index.html');
      await controlled(page);
      // The shells are stored by the install; wait for that, not for a fixed time.
      await expect.poll(async () => (await cachedUrls(page)).some((u) => u.endsWith(`/${cold.url.split('?')[0]}`))).toBe(true);
      // The point of the test: this page has not been opened with a connection, so its module is not in the cache yet.
      expect((await cachedUrls(page)).some((u) => /\/(trip|trip-edit)-[\w-]+\.js$/.test(u)), 'precondition: the page chunk is not cached').toBe(false);

      await context.setOffline(true);
      try {
        await page.goto(cold.url);
        await expect(page.locator('#main-content')).toHaveCount(1); // the weak check mobile-offline.spec.ts already makes
        await expect
          .poll(async () => (await cold.realScreen(page).catch(() => false)) || (await offlineMessageWithHome(page)), {
            timeout: SPECIFIC_WITHIN_MS,
            message: `${cold.name} offline for the first time: neither the screen nor a message with a way home`,
          })
          .toBe(true);
      } finally {
        await context.setOffline(false);
      }
    });
  }
});
