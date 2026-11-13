import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockApi } from './fixtures/mockApi';
import { LANDSCAPE, MIN_TARGET, PHONE_WIDTHS, phoneViewport, KEYBOARD_INIT, setKeyboard } from './fixtures/mobile';
import { SCREENS, openEditorAt } from './fixtures/mobileScreens';

/**
 * WP-02: the bottom navigation bar. On phones it shows on the screens, every destination has a
 * visible word and a target of at least 48x56 (and never under 44, WCAG 2.5.8), the current place
 * is told by aria-current, it publishes --jp-bottomnav-h, and it disappears in a short landscape.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-bottom-nav --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const SCREEN_NAMES = ['landing', 'city-tokyo', 'dashboard', 'trip-overview'];
const screens = SCREENS.filter((s) => SCREEN_NAMES.includes(s.name));

const bar = (page: Page) => page.locator('bottom-nav');
const cssVar = (page: Page) =>
  page.evaluate(() => document.documentElement.style.getPropertyValue('--jp-bottomnav-h').trim());

for (const screen of screens) {
  test(`${screen.name}: bottom bar with visible words, 48x56 targets, no sideways scroll at every phone width`, async ({ page }) => {
    await screen.open(page);
    for (const w of PHONE_WIDTHS) {
      const vp = phoneViewport(w);
      await page.setViewportSize(vp);
      await expect(bar(page)).toBeVisible();

      const items = bar(page).locator('.item');
      await expect(items).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        const item = items.nth(i);
        await expect(item.locator('span')).toBeVisible();
        const box = (await item.boundingBox())!;
        expect(box.width, `${screen.name} @${w}: item ${i} width`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.width, `${screen.name} @${w}: item ${i} width`).toBeGreaterThanOrEqual(48);
        expect(box.height, `${screen.name} @${w}: item ${i} height`).toBeGreaterThanOrEqual(56);
      }
      // Pinned to the bottom edge of the viewport.
      const nav = (await bar(page).boundingBox())!;
      expect(Math.round(nav.y + nav.height)).toBe(vp.height);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${screen.name} @${w}: sideways scroll`).toBeLessThanOrEqual(0);
    }
  });
}

test('publishes --jp-bottomnav-h while visible and 0px when hidden (landscape, wide)', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await expect(bar(page)).toBeVisible();
  expect(await cssVar(page)).toContain('56px');

  await page.setViewportSize({ width: LANDSCAPE.width, height: LANDSCAPE.height });
  await expect(bar(page)).toBeHidden();
  expect(await cssVar(page)).toBe('0px');

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(bar(page)).toBeHidden();
  expect(await cssVar(page)).toBe('0px');
});

test('the current destination carries aria-current and a 3px bar, and navigation works', async ({ page }) => {
  const dashboard = SCREENS.find((s) => s.name === 'dashboard')!;
  await dashboard.open(page);
  await page.setViewportSize(phoneViewport(390));

  const current = bar(page).locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText(/my trips|mis viajes/i);
  const barHeight = await current.evaluate((el) => getComputedStyle(el, '::before').height);
  expect(barHeight).toBe('3px');
  const weight = await current.evaluate((el) => Number(getComputedStyle(el).fontWeight));
  expect(weight).toBeGreaterThanOrEqual(700);

  await bar(page).locator('a.item').first().click();
  await expect(page).toHaveURL(/index\.html/);
});

test('the Search shortcut opens the existing search and Escape closes it', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await bar(page).locator('.search-btn').click();

  const field = page.locator('search-bar').locator('input.search-input');
  await expect(field).toBeFocused();
  await expect(page.locator('search-bar').locator('.search-container.expanded')).toHaveCount(1);
  // The lazy panel adds its close button in the same step that attaches the Escape handler: that is the
  // readiness signal. Pressing Escape before it loads is ignored (nothing is listening yet).
  await expect(page.locator('search-bar').locator('.close-btn')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('search-bar').locator('.search-container.expanded')).toHaveCount(0);
});

test('the last element of the page is not covered by the bar', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // Needs the padding from the foundation package (core.css): body reserves --jp-bottomnav-h.
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
  expect(pad).toBeGreaterThanOrEqual(56);
});

// The header drops My Trips (Home stays as the anchor) only where the bar offers them; nothing is cut or overlapped.
const HEADER_CASES = [
  { label: '320', width: 320, height: 656, bar: true },
  { label: '360', width: 360, height: 740, bar: true },
  { label: '375', width: 375, height: 768, bar: true },
  { label: '390', width: 390, height: 800, bar: true },
  { label: '430', width: 430, height: 880, bar: true },
  { label: 'landscape 667x375', width: 667, height: 375, bar: false },
];

for (const c of HEADER_CASES) {
  for (const [signedIn, theme] of [[true, 'light'], [false, 'light'], [true, 'dark'], [false, 'dark']] as const) {
    test(`header at ${c.label} (${signedIn ? 'signed in' : 'anonymous'}, ${theme}): ${c.bar ? 'My Trips hidden, Home kept' : 'complete'}, fits, 44px`, async ({ page }) => {
      await page.setViewportSize({ width: c.width, height: c.height });
      if (signedIn) await mockKeycloakLoggedIn(page);
      await mockApi(page, { trips: [] });
      await page.goto('dashboard.html');
      await expect(page.locator('travel-nav .theme-toggle')).toBeVisible();
      await page.evaluate((th) => document.documentElement.setAttribute('data-theme', th), theme);
      const home = page.locator('travel-nav .nav-brand');
      const trips = page.locator('travel-nav a.nav-link').first();
      if (c.bar) {
        await expect(home).toBeVisible();
        await expect(trips).toBeHidden();
        await expect(bar(page)).toBeVisible();
      } else {
        await expect(home).toBeVisible();
        await expect(trips).toBeVisible();
        await expect(bar(page)).toBeHidden();
      }
      const boxes = await page.evaluate(() => {
        const root = document.querySelector('travel-nav')!.shadowRoot!;
        const search = document.querySelector('search-bar')!.shadowRoot!.querySelector('.search-input-wrapper')!;
        const els = [...root.querySelectorAll('.nav-brand, a.nav-link, .nav-auth-user, .nav-auth-btn, .theme-toggle'), search];
        return els
          .map((e) => ({ r: e.getBoundingClientRect(), cls: (e as HTMLElement).className }))
          .filter((b) => b.r.width > 0)
          .map((b) => ({ l: b.r.left, rt: b.r.right, h: b.r.height, cls: String(b.cls) }));
      });
      boxes.sort((a, b) => a.l - b.l);
      for (const b of boxes) {
        expect(b.l, b.cls).toBeGreaterThanOrEqual(0);
        expect(b.rt, b.cls).toBeLessThanOrEqual(c.width);
        expect(b.h, b.cls).toBeGreaterThanOrEqual(44);
      }
      for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.l, boxes[i]!.cls).toBeGreaterThanOrEqual(boxes[i - 1]!.rt - 1);
    });
  }
}

for (const width of [320, 360, 430]) {
  test(`header in rtl at ${width} (signed in): nothing cut or overlapped, Home kept`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await mockKeycloakLoggedIn(page);
    await mockApi(page, { trips: [] });
    await page.goto('dashboard.html');
    await expect(page.locator('travel-nav .theme-toggle')).toBeVisible();
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    await expect(page.locator('travel-nav .nav-brand')).toBeVisible();
    const boxes = await page.evaluate(() => {
      const root = document.querySelector('travel-nav')!.shadowRoot!;
      const search = document.querySelector('search-bar')!.shadowRoot!.querySelector('.search-input-wrapper')!;
      return [...root.querySelectorAll('.nav-brand, .nav-auth-user, .nav-auth-btn, .theme-toggle'), search]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map((r) => ({ l: r.left, rt: r.right, h: r.height }))
        .sort((a, b) => a.l - b.l);
    });
    for (const b of boxes) {
      expect(b.l).toBeGreaterThanOrEqual(0);
      expect(b.rt).toBeLessThanOrEqual(width);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.l).toBeGreaterThanOrEqual(boxes[i - 1]!.rt - 1);
  });
}

test('in the trip editor the Search shortcut works too (the page loads the search field on demand)', async ({ page }) => {
  await page.setViewportSize(phoneViewport(390));
  await openEditorAt(page, '#city/11');
  await expect(bar(page)).toBeVisible();
  await bar(page).locator('.search-btn').click();
  await expect(page.locator('search-bar').locator('input.search-input')).toBeFocused();
});

test('the bar steps aside while the on-screen keyboard is open, so it never covers the focused field', async ({ page }) => {
  await page.addInitScript(KEYBOARD_INIT);
  await page.setViewportSize(phoneViewport(390));
  await openEditorAt(page, '#city/11');
  await expect(bar(page)).toBeVisible();
  await page.locator('#act-search').tap();
  await setKeyboard(page, 300);
  await expect(bar(page)).toBeHidden();
  expect(await cssVar(page)).toBe('0px');
  await setKeyboard(page, 0);
  await expect(bar(page)).toBeVisible();
});

test('the bar and the room it reserves are not printed', async ({ page }) => {
  await screens[0]!.open(page);
  await page.setViewportSize(phoneViewport(390));
  await expect(bar(page)).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(bar(page)).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe('0px');
});
