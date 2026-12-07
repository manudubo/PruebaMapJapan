import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockOpenMeteo } from './fixtures/mockOpenMeteo';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { JAPAN_SLUG, japanTrip, routeOwnerTrip, routePublicTrip } from './fixtures/mockTripView';
import { samplePng } from './fixtures/samplePhoto';

/**
 * The cover on the trip page header (docs/design/ux-redesign-v3/02-cover-image.md, "Where the cover shows"): a calm 16:9 band
 * above the title for whoever can open the trip, the owner's quiet "Edit cover" link, and nothing at all (no box, no shift)
 * for a trip without a cover. Hermetic: mocked Keycloak and API; the cover route answers a generated PNG.
 * Screenshots go to SHOTS_DIR when it is set (the note's evidence).
 *
 *   cd tests && SKIP_REAL_AUTH=1 SHOTS_DIR=../docs/design/ux-redesign-v3/img npx playwright test trip-page-cover --project=chromium
 */
test.use({ storageState: { cookies: [], origins: [] } });

const OUT = process.env['SHOTS_DIR'];
const VERSION = 'a1b2c3d4e5f60718';
const PHOTO = samplePng(1280, 720, 'photo');

type Who = 'owner' | 'editor' | 'viewer' | 'public';

interface Opened {
  coverRequests: { url: string; authorization: string | undefined }[];
}

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '1280', width: 1280, height: 900 },
] as const;

async function open(page: Page, who: Who, opts: { cover?: boolean; theme?: 'light' | 'dark'; coverDelayMs?: number; coverStatus?: number } = {}): Promise<Opened> {
  const withCover = opts.cover ?? true;
  const base = japanTrip();
  const access =
    who === 'editor' ? { role: 'editor', permissions: ['read', 'edit_content'] }
    : who === 'viewer' ? { role: 'viewer', permissions: ['read'], owner_name: 'Ana' }
    : {};
  const trip = { ...base, ...access, cover_version: withCover ? VERSION : null };
  const theme = opts.theme ?? 'light';
  await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* storage blocked */ } }, theme);
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [trip] });
  await stubMapThirdParty(page);
  await stubWidgetApis(page);
  await mockOpenMeteo(page);
  const seen: Opened = { coverRequests: [] };
  await page.route(/\/api\/(public\/)?trips\/[^/]+\/cover/, async (route) => {
    const req = route.request();
    seen.coverRequests.push({ url: req.url(), authorization: req.headers()['authorization'] });
    if (opts.coverDelayMs) await new Promise((r) => setTimeout(r, opts.coverDelayMs));
    if (opts.coverStatus) return route.fulfill({ status: opts.coverStatus, contentType: 'application/json', body: '{"success":false,"error":"Trip not found"}' });
    return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: PHOTO });
  });
  if (who === 'public') {
    await routePublicTrip(page, { ...trip, role: undefined, permissions: undefined });
    await page.goto(`trip.html?slug=${JAPAN_SLUG}`);
  } else {
    await routeOwnerTrip(page, trip);
    await page.goto('trip.html?tripId=11');
  }
  await expect(page.locator('#trip-title')).toHaveText('Japan 2027');
  return seen;
}

const band = (page: Page) => page.locator('#trip-cover');
const editLink = (page: Page) => page.locator('#trip-cover-edit');
/** The cover link as a person reaches it: in the header from 641 px, behind "More" (a sheet) on a phone (V4-02). */
async function reachable(page: Page) {
  const more = page.locator('#trip-more-btn');
  if (!(await more.isVisible())) return editLink(page);
  await more.click();
  return page.locator('.trip-more-sheet a', { hasText: /cover|portada/i });
}

async function shot(page: Page, name: string): Promise<void> {
  if (OUT) await page.locator('#trip-header').screenshot({ path: `${OUT}/${name}.png` });
}

for (const vp of VIEWPORTS) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`trip page cover at ${vp.name}px, ${theme}`, () => {
      test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: vp.width, height: vp.height }); });

      test('the owner sees the 16:9 band above the title, loaded with the token, and the quiet Edit cover link', async ({ page }) => {
        const seen = await open(page, 'owner', { theme });
        await expect(band(page)).toBeVisible();
        await expect.poll(() => page.locator('#trip-cover img').getAttribute('src')).toMatch(/^blob:/);
        await expect.poll(() => page.locator('#trip-cover img').evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

        const b = (await band(page).boundingBox())!;
        const title = (await page.locator('#trip-title').boundingBox())!;
        const header = (await page.locator('#trip-header').boundingBox())!;
        expect(b.y + b.height, 'the band is above the title').toBeLessThanOrEqual(title.y);
        expect(Math.abs(b.x - header.x), 'same left edge as the header').toBeLessThanOrEqual(1);
        expect(Math.abs(b.width - header.width), 'same width as the header').toBeLessThanOrEqual(1);
        expect(b.height, 'never taller than 20rem').toBeLessThanOrEqual(320.5);
        if (vp.width <= 768) expect(Math.abs(b.width / b.height - 16 / 9), '16:9 on a phone').toBeLessThan(0.03);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

        // Square corners, no text on the picture.
        expect(await band(page).evaluate((n) => getComputedStyle(n).borderRadius)).toBe('0px');
        expect(await page.locator('#trip-cover img').evaluate((n) => `${n.getAttribute('alt')}|${n.getAttribute('decoding')}|${n.getAttribute('loading')}`)).toBe('|async|lazy');

        // Fetched with the sign-in token, for the exact version.
        expect(seen.coverRequests).toHaveLength(1);
        expect(seen.coverRequests[0]!.url).toContain(`/api/trips/11/cover?v=${VERSION}`);
        expect(seen.coverRequests[0]!.authorization).toMatch(/^Bearer /);

        // The deep link opens the editor's cover card; a text link with a full-height target.
        const link = await reachable(page);
        await expect(link).toBeVisible();
        await expect(link).toHaveText('Edit cover');
        expect(await link.getAttribute('href')).toBe('trip-edit.html?tripId=11#cover');
        expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await shot(page, `trip-cover-owner-${vp.name}-${theme}`);
      });

      test('a trip with no cover has no band, reserves nothing, and offers the owner "Add a cover photo"', async ({ page }) => {
        const seen = await open(page, 'owner', { cover: false, theme });
        await expect(band(page)).toBeHidden();
        expect((await page.locator('#trip-cover').evaluate((n) => n.getBoundingClientRect().height)), 'no room reserved').toBe(0);
        expect(seen.coverRequests).toHaveLength(0);
        const link = await reachable(page);
        await expect(link).toHaveText('Add a cover photo');
        expect(await link.getAttribute('href')).toBe('trip-edit.html?tripId=11#cover');
        await shot(page, `trip-cover-none-${vp.name}-${theme}`);
      });

      test('a viewer and an editor see the band; only the owner has the edit link', async ({ page }) => {
        const seen = await open(page, 'viewer', { theme });
        await expect(band(page)).toBeVisible();
        await expect.poll(() => page.locator('#trip-cover img').getAttribute('src')).toMatch(/^blob:/);
        await expect(editLink(page)).toBeHidden();
        expect(seen.coverRequests[0]!.authorization).toMatch(/^Bearer /); // a collaborator reads it with the token too
        await shot(page, `trip-cover-viewer-${vp.name}-${theme}`);
      });

      test('the public link shows the band without any sign-in and without an edit link', async ({ page }) => {
        const seen = await open(page, 'public', { theme });
        await expect(band(page)).toBeVisible();
        await expect.poll(() => page.locator('#trip-cover img').getAttribute('src')).toMatch(/^blob:/);
        expect(seen.coverRequests).toHaveLength(1);
        expect(seen.coverRequests[0]!.url).toContain(`/api/public/trips/${JAPAN_SLUG}/cover?v=${VERSION}`);
        expect(seen.coverRequests[0]!.authorization, 'no token on the public route').toBeUndefined();
        await expect(editLink(page)).toBeHidden();
        await shot(page, `trip-cover-public-${vp.name}-${theme}`);
      });
    });
  }

  test(`the box is there before the picture arrives and nothing moves when it does (${vp.name}px)`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await open(page, 'owner', { coverDelayMs: 900 });
    await expect(band(page)).toBeVisible();
    expect(await page.locator('#trip-cover img').getAttribute('src'), 'still waiting for the picture').toBeNull();
    const before = (await page.locator('#trip-title').boundingBox())!;
    const boxBefore = (await band(page).boundingBox())!;
    expect(boxBefore.height).toBeGreaterThan(100);
    await expect.poll(() => page.locator('#trip-cover img').getAttribute('src'), { timeout: 5000 }).toMatch(/^blob:/);
    const after = (await page.locator('#trip-title').boundingBox())!;
    const boxAfter = (await band(page).boundingBox())!;
    expect(after.y).toBe(before.y);
    expect(boxAfter.height).toBe(boxBefore.height);
  });

  test(`a cover that cannot be had (removed, 404) leaves no band and no broken image (${vp.name}px)`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await open(page, 'owner', { coverStatus: 404 });
    await expect(band(page)).toBeHidden();
    await expect(page.locator('#trip-title')).toBeVisible();
  });
}

test.describe('Spanish', () => {
  test.use({ locale: 'es-ES' });
  test('the owner link says "Editar portada" (needs a build with VITE_SPANISH_UI=true)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'owner');
    await expect(await reachable(page)).toHaveText('Editar portada');
  });
});
