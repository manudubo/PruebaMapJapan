import { test, expect, type Locator } from '@playwright/test';
import { openEditor } from './fixtures/editorHelpers';
import { mobileTrip } from './fixtures/mobileScreens';
import { phoneViewport, layoutQuiet } from './fixtures/mobile';
import { asUpload, samplePng } from './fixtures/samplePhoto';

/**
 * The trip cover on a phone (docs/design/ux-redesign-v3/02-cover-image.md): reachable in two taps from the editor, a camera
 * button where the phone has one, 44 px targets, no horizontal scroll down to 320 px, and the `#cover` link an "Edit cover"
 * affordance can use. Measured with real touch input in the iPhone project; hermetic (mocked Keycloak and API).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-trip-cover --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const OUT = process.env['SHOTS_DIR'];
let taps = 0;
const tap = async (l: Locator) => { taps++; await l.tap(); };

test.beforeEach(async ({ page }) => { taps = 0; await page.setViewportSize({ width: 390, height: 844 }); });

test('two taps from the editor to the photo picker, and the photo is saved small with the trip', async ({ page }, testInfo) => {
  const store = await openEditor(page, mobileTrip(), {}, '#route');
  await tap(page.locator('#trip-details-toggle'));
  const choose = page.locator('#trip-cover-choose');
  await expect(choose).toBeVisible();
  const box = (await choose.boundingBox())!;
  expect(box.y + box.height, 'Choose a photo is in the first screen, no scrolling').toBeLessThanOrEqual(844);
  const chooser = page.waitForEvent('filechooser');
  await tap(choose);
  await (await chooser).setFiles(asUpload('trip.png', samplePng(1600, 1200, 'photo')));
  await expect(page.locator('#trip-cover-status')).toContainText('Cover saved');
  testInfo.annotations.push({ type: 'taps-to-picker', description: `${taps} (measured at 390x844)` });
  expect(taps).toBe(2);
  expect(store.covers.get(1)!.bytes.length).toBeLessThanOrEqual(100_000);
});

test('the camera button is there on a touch phone, asks for the back camera, and is as big as the others', async ({ page }) => {
  await openEditor(page, mobileTrip(), {}, '#route');
  await tap(page.locator('#trip-details-toggle'));
  const take = page.locator('#trip-cover-take');
  await expect(take).toBeVisible();
  await expect(page.locator('#trip-cover-camera')).toHaveAttribute('capture', 'environment');
  await expect(page.locator('#trip-cover-camera')).toHaveAttribute('accept', 'image/*');
  const chooser = page.waitForEvent('filechooser');
  await take.tap();
  await (await chooser).setFiles(asUpload('shot.png', samplePng(1200, 900, 'photo')));
  await expect(page.locator('#trip-cover-status')).toContainText('Cover saved');
});

test('every control of the block is a 44 px target and the drag hint, a mouse thing, is not shown', async ({ page }) => {
  await openEditor(page, mobileTrip(), {}, '#route');
  await tap(page.locator('#trip-details-toggle'));
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#trip-cover-choose').tap();
  await (await chooser).setFiles(asUpload('trip.png', samplePng(900, 1600, 'portrait'))); // tall: the slider shows too
  await expect(page.locator('#trip-cover-status')).toContainText('Cover saved');
  for (const sel of ['#trip-cover-choose', '#trip-cover-take', '#trip-cover-remove', '#trip-cover-y', '.te-cover-link > summary']) {
    const box = (await page.locator(sel).boundingBox())!;
    expect(box.height, sel).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('.te-cover-droptext')).toBeHidden();
  if (OUT) await page.screenshot({ path: `${OUT}/cover-touch-390.png` });
});

for (const width of [390, 320, 195]) {
  test(`no horizontal scroll at ${width}px (195 is a 390 screen at 200 % zoom), with and without a photo`, async ({ page }) => {
    await page.setViewportSize(phoneViewport(width));
    await openEditor(page, mobileTrip(), {}, '#route');
    await page.locator('#trip-details-toggle').tap();
    await layoutQuiet(page, 300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'empty').toBe(true);
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#trip-cover-choose').tap();
    await (await chooser).setFiles(asUpload('trip.png', samplePng(1200, 900, 'photo')));
    await expect(page.locator('#trip-cover-status')).toContainText('Cover saved');
    await page.getByText('Use an image link instead').tap();
    await layoutQuiet(page, 300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'with photo and link open').toBe(true);
    const frame = (await page.locator('#trip-cover-frame').boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(width);
  });
}

test('an "Edit cover" link (#cover) opens the trip card with the cover control ready', async ({ page }) => {
  await openEditor(page, mobileTrip(), {}, '#cover');
  await expect(page.locator('#trip-cover-choose')).toBeVisible();
  await expect(page.locator('#trip-cover-choose')).toBeFocused();
});

test('a viewer sees the cover and no control that would change it', async ({ page }) => {
  const viewer = { ...mobileTrip(), role: 'viewer', permissions: ['read'], cover_version: 'a1b2c3d4e5f60718' };
  await openEditor(page, viewer, {}, '#route');
  await page.locator('#trip-details-toggle').tap();
  await expect(page.locator('#trip-cover-block')).toBeVisible();
  await expect(page.locator('#trip-cover-choose')).toBeHidden();
  await expect(page.locator('#trip-cover-remove')).toBeHidden();
  await expect(page.locator('.te-cover-droptext')).toBeHidden();
});
