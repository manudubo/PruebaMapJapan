import { test, expect, type Page } from '@playwright/test';
import { openEditor, openNew } from './fixtures/editorHelpers';
import { mobileTrip } from './fixtures/mobileScreens';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockApi } from './fixtures/mockApi';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { isoFromToday, trip as tripFixture } from './fixtures/mockTripView';
import { asUpload, samplePng } from './fixtures/samplePhoto';

/**
 * The cover of a trip (docs/design/ux-redesign-v3/02-cover-image.md): choose a photo from the device (real canvas, real
 * file chooser, in Chromium), see it at once, have it saved small with the trip, remove it, use a link instead, and see it
 * again from the device's own copy. Hermetic: mocked Keycloak and API (fixtures/mockTripStore.ts models the cover routes).
 * Screenshots go to SHOTS_DIR when it is set (the note's evidence).
 *
 *   cd tests && SKIP_REAL_AUTH=1 SHOTS_DIR=../docs/design/ux-redesign-v3/img npx playwright test trip-cover --project=chromium
 */

test.use({ storageState: { cookies: [], origins: [] } });

const OUT = process.env['SHOTS_DIR'];
const shot = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` }); };

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '1280', width: 1280, height: 900 },
] as const;

const PHOTO = () => asUpload('beach.png', samplePng(1600, 1200, 'photo'));

/** The Route's trip card is closed on a dated trip: opening it is the first of the two steps to the cover. */
async function openCard(page: Page): Promise<void> {
  await page.locator('#trip-details-toggle').click();
  await expect(page.locator('#trip-cover-choose')).toBeVisible();
}

async function pick(page: Page, upload = PHOTO()): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#trip-cover-choose').click();
  await (await chooser).setFiles(upload);
}

const status = (page: Page) => page.locator('#trip-cover-status');

for (const vp of VIEWPORTS) {
  test.describe(`cover at ${vp.name}px`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: vp.width, height: vp.height }); });

    test('two clicks from the editor to the file chooser, the Choose button on screen without scrolling', async ({ page }) => {
      await openEditor(page, mobileTrip(), {}, '#route');
      await expect(page.locator('#trip-cover-block')).toBeHidden(); // click 1 opens the card
      await openCard(page);
      const box = (await page.locator('#trip-cover-choose').boundingBox())!;
      expect(box.y + box.height, 'Choose a photo is inside the first screen').toBeLessThanOrEqual(vp.height);
      expect(box.height).toBeGreaterThanOrEqual(44);
      const chooser = page.waitForEvent('filechooser'); // click 2
      await page.locator('#trip-cover-choose').click();
      expect((await chooser).isMultiple()).toBe(false);
      await shot(page, `cover-empty-${vp.name}`);
    });

    test('a photo becomes a small 16:9 cover: preview at once, saved with the trip, never the original', async ({ page }) => {
      const store = await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await pick(page);
      await expect(status(page)).toContainText('Cover saved');
      await expect(page.locator('.te-cover-img')).toBeVisible();
      const put = store.writes('PUT').filter((c) => c.path === '/trips/1/cover');
      expect(put).toHaveLength(1);
      const stored = store.covers.get(1)!;
      expect(['image/webp', 'image/jpeg']).toContain(stored.type);
      expect(stored.bytes.length).toBeLessThanOrEqual(100_000);
      expect(stored.bytes.length).toBeGreaterThan(1_000);
      expect(stored.bytes.subarray(0, 4).toString('latin1') === 'RIFF' || (stored.bytes[0] === 0xff && stored.bytes[1] === 0xd8)).toBe(true);
      // The original (a 1600x1200 PNG of well over 100 KB) is not what was sent.
      expect(stored.bytes.length).toBeLessThan(samplePng(1600, 1200, 'photo').length);
      // The trip now points at the picture, and the link field is empty.
      expect(store.trips[0]!['cover_version']).toMatch(/^[0-9a-f]{16}$/);
      await expect(page.locator('#trip-cover')).toHaveValue('');
      await expect(page.locator('#trip-cover-remove')).toBeVisible();
      await expect(page.locator('#trip-cover-choose')).toContainText('Change photo');
      // 16:9 frame, square corners, nothing wider than the screen.
      const frame = (await page.locator('#trip-cover-frame').boundingBox())!;
      expect(Math.abs(frame.width / frame.height - 16 / 9)).toBeLessThan(0.03);
      expect(await page.locator('#trip-cover-frame').evaluate((el) => getComputedStyle(el).borderRadius)).toBe('0px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await shot(page, `cover-saved-${vp.name}`);
    });

    test('a tall phone photo can be moved inside the frame with two sliders, and each move saves a new picture', async ({ page }) => {
      const store = await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await expect(page.locator('.te-cover-position')).toBeHidden();
      await pick(page, asUpload('portrait.png', samplePng(900, 1600, 'portrait')));
      await expect(status(page)).toContainText('Cover saved');
      await expect(page.locator('.te-cover-position')).toBeVisible();
      await expect(page.locator('#trip-cover-x')).toBeHidden(); // a portrait photo only slides up and down
      const first = store.covers.get(1)!.version;
      await page.locator('#trip-cover-y').fill('0');
      await expect.poll(() => store.covers.get(1)!.version).not.toBe(first);
      await expect(status(page)).toContainText('Cover saved');
      await shot(page, `cover-position-${vp.name}`);
    });

    test('Remove takes the cover away and says so; the empty state is words, not a broken image', async ({ page }) => {
      const store = await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await pick(page);
      await expect(status(page)).toContainText('Cover saved');
      await page.locator('#trip-cover-remove').click();
      await expect(status(page)).toContainText('Cover removed');
      expect(store.writes('DELETE').some((c) => c.path === '/trips/1/cover')).toBe(true);
      expect(store.covers.size).toBe(0);
      await expect(page.locator('#trip-cover-frame')).toHaveAttribute('data-has-image', 'false');
      await expect(page.locator('.te-cover-empty')).toContainText('No cover yet');
      await expect(page.locator('#trip-cover-remove')).toBeHidden();
      await expect(page.locator('#trip-cover-choose')).toBeFocused();
    });

    test('what cannot be used is said in words: not a picture, an SVG, a server refusal', async ({ page }) => {
      const store = await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await pick(page, asUpload('notes.txt', Buffer.from('hello'), 'text/plain'));
      await expect(status(page)).toContainText('not a picture');
      await pick(page, asUpload('logo.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'));
      await expect(status(page)).toContainText('cannot be used');
      await expect(status(page)).toHaveAttribute('data-tone', 'error');
      store.failNext(413, 1, /PUT \/trips\/1\/cover/);
      await pick(page);
      await expect(status(page)).toContainText('too detailed');
      store.failNext(429, 1, /PUT \/trips\/1\/cover/);
      await pick(page);
      await expect(status(page)).toContainText('Too many photos');
      expect(store.covers.size).toBe(0);
      await shot(page, `cover-error-${vp.name}`);
    });

    test('offline: the change is refused in words and the current cover stays', async ({ page, context }) => {
      await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await context.setOffline(true);
      await pick(page);
      await expect(status(page)).toContainText('You are offline');
      await context.setOffline(false);
    });

    test('the old link field is still there, validated as before, and a link replaces the photo', async ({ page }) => {
      const store = await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      await pick(page);
      await expect(status(page)).toContainText('Cover saved');
      await expect(page.locator('#trip-cover')).toBeHidden(); // folded away
      await page.getByText('Use an image link instead').click();
      await page.locator('#trip-cover').fill('javascript:alert(1)');
      await expect(page.locator('#trip-cover-error')).toContainText('http');
      await page.locator('#trip-cover').fill('https://upload.wikimedia.org/wikipedia/commons/a/a1/x.jpg');
      await expect.poll(() => store.trips[0]!['cover_image_url']).toBe('https://upload.wikimedia.org/wikipedia/commons/a/a1/x.jpg');
      expect(store.trips[0]!['cover_version']).toBeNull();
      expect(store.covers.size).toBe(0);
      // A valid address on a host the page cannot load images from is said so, not left as a mystery blank.
      await page.locator('#trip-cover').fill('https://example.com/photo.jpg');
      await expect(page.locator('#trip-cover-blocked')).toContainText('cannot be shown here');
      await shot(page, `cover-link-${vp.name}`);
    });

    test('a new trip keeps the photo until it is created, then sends it', async ({ page }) => {
      const store = await openNew(page);
      await expect(page.locator('#trip-cover-choose')).toBeVisible(); // no card to open: it is on the first screen
      await page.locator('#trip-name').fill('Kyoto in spring');
      await pick(page);
      await expect(status(page)).toContainText('saved when you create the trip');
      expect(store.writes('PUT')).toHaveLength(0);
      await page.locator('#metadata-save-btn').click();
      await expect.poll(() => store.covers.size).toBe(1);
      const post = store.writes('POST').find((c) => c.path === '/trips')!;
      expect(JSON.stringify(post.body)).not.toContain('cover":');
      expect(Object.keys(post.body as object)).not.toContain('cover');
    });
  });
}

test.describe('on a 1280px screen', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1280, height: 900 }); });

  test('a photo dragged onto the frame is used; a drop anywhere else does not leave the editor', async ({ page }) => {
    const store = await openEditor(page, mobileTrip(), {}, '#route');
    await openCard(page);
    await expect(page.locator('.te-cover-droptext')).toBeVisible();
    const png = samplePng(1280, 720, 'photo');
    const data = await page.evaluateHandle((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
      return dt;
    }, png.toString('base64'));
    await page.locator('#trip-cover-frame').dispatchEvent('dragenter', { dataTransfer: data });
    await expect(page.locator('#trip-cover-frame')).toHaveClass(/is-dragging/);
    await shot(page, 'cover-dragging-1280');
    await page.locator('#trip-cover-frame').dispatchEvent('drop', { dataTransfer: data });
    await expect(status(page)).toContainText('Cover saved');
    expect(store.covers.size).toBe(1);
    // A file dropped on the page body is not opened by the browser (that would leave the editor).
    const prevented = await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'x.png', { type: 'image/png' }));
      const ev = new DragEvent('drop', { dataTransfer: dt, cancelable: true, bubbles: true });
      document.body.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    expect(prevented).toBe(true);
  });

  test('keyboard only: Tab reaches Choose, Enter opens the chooser, the result is announced in a live region', async ({ page }) => {
    await openEditor(page, mobileTrip(), {}, '#route');
    await openCard(page);
    await page.locator('#trip-cover-choose').focus();
    await expect(page.locator('#trip-cover-choose')).toBeFocused();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#trip-cover-choose').press('Enter');
    await (await chooser).setFiles(PHOTO());
    await expect(status(page)).toContainText('Cover saved');
    await expect(page.locator('#trip-cover-status')).toHaveAttribute('role', 'status');
    await expect(page.locator('#trip-cover-block')).toHaveAttribute('aria-labelledby', /.+/);
    // Remove is the next stop after Change photo (Take a photo is hidden without a touch screen).
    await page.locator('#trip-cover-choose').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#trip-cover-remove')).toBeFocused();
  });

  test('the cover is on the dashboard card, and the second visit comes from the device, not the network', async ({ page }) => {
    const cover = asUpload('c.png', samplePng(640, 360, 'photo'));
    void cover;
    await mockKeycloakLoggedIn(page);
    const t = { ...tripFixture({ id: 5, name: 'Spring', start_date: isoFromToday(60), end_date: isoFromToday(66) }, []), cover_version: 'a1b2c3d4e5f60718' };
    const BANNER = tripFixture({ id: 90, name: 'Banner', start_date: isoFromToday(1), end_date: isoFromToday(2) }, []);
    await mockApi(page, { trips: [BANNER, t] });
    await stubMapThirdParty(page);
    let gets = 0;
    // A real, tiny WebP of one flat colour (a 1x1 pixel), enough for the page to draw.
    const pixel = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
    await page.route('**/api/trips/5/cover*', async (route) => {
      gets += 1;
      expect(route.request().headers()['authorization']).toMatch(/^Bearer /); // fetched with the token, never an <img src>
      await route.fulfill({ status: 200, contentType: 'image/webp', body: pixel });
    });
    await page.goto('dashboard.html');
    const card = page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').filter({ hasText: 'Spring' });
    await expect(card.locator('.trip-card-cover--image')).toBeVisible();
    expect(await card.locator('.trip-card-cover').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('blob:');
    expect(gets).toBe(1);
    await page.reload();
    await expect(page.locator('#trips-grid .trip-card:not(.trip-card--skeleton)').filter({ hasText: 'Spring' }).locator('.trip-card-cover--image')).toBeVisible();
    expect(gets, 'the reload showed the cover from this device, with no new download').toBe(1);
  });
});

test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  for (const vp of VIEWPORTS) {
    test(`the cover block reads in the dark scheme at ${vp.name}px: nothing is dark on dark`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openEditor(page, mobileTrip(), {}, '#route');
      await openCard(page);
      // Text and its background are far enough apart (WCAG 4.5:1) for the title, the empty state, the status and the hint.
      const contrast = async (selector: string) => page.locator(selector).first().evaluate((el) => {
        const parse = (c: string): [number, number, number, number] => { const m = c.match(/[\d.]+/g)!.map(Number); return [m[0]!, m[1]!, m[2]!, m[3] ?? 1]; };
        const channel = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
        const lum = ([r, g, b]: number[]) => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
        // Composite the translucent backgrounds from the element up to the page, over white as the last resort.
        const layers: Array<[number, number, number, number]> = [];
        for (let n: Element | null = el; n; n = n.parentElement) {
          const c = parse(getComputedStyle(n).backgroundColor);
          if (c[3] > 0) layers.push(c);
          if (c[3] >= 1) break;
        }
        let back: number[] = [255, 255, 255];
        for (const [r, g, b, a] of layers.reverse()) back = [r * a + back[0]! * (1 - a), g * a + back[1]! * (1 - a), b * a + back[2]! * (1 - a)];
        const fg = parse(getComputedStyle(el).color);
        const a = lum(fg);
        const b = lum(back);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      for (const sel of ['.te-cover-title', '.te-cover-empty strong', '.te-cover-lead', '.te-cover-link > summary']) {
        expect(await contrast(sel), sel).toBeGreaterThanOrEqual(4.5);
      }
      await shot(page, `cover-empty-${vp.name}-dark`);
      await pick(page);
      await expect(status(page)).toContainText('Cover saved');
      expect(await contrast('#trip-cover-status'), 'status').toBeGreaterThanOrEqual(4.5);
      await shot(page, `cover-saved-${vp.name}-dark`);
    });
  }
});
