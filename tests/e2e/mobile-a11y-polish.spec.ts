import { test, expect, type Page } from '@playwright/test';
import { MIN_TARGET, layoutQuiet, frames } from './fixtures/mobile';
import { SCREENS } from './fixtures/mobileScreens';
import { stubMapThirdParty, stubWidgetApis } from './fixtures/mockThirdParty';
import { mockKeycloakLoggedOut } from './fixtures/mockKeycloak';

/**
 * WP-05 (mobile a11y and polish), the parts that are not reflow (that is mobile-reflow-195.spec.ts):
 *   D-13   contrast of the skip link and of the landing hero copy, light and dark (>= 4.5:1);
 *   F14    22 px checkboxes whose label is a 44 px tap target;
 *   F15    "Close map" within thumb reach on a phone;
 *   F13    language selector in the profile as well as in the footer.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-a11y-polish --project=mobile
 */
test.use({ storageState: { cookies: [], origins: [] } });

/** WCAG contrast of two computed `rgb()` colours, read in the page so it uses the real tokens. */
async function ratioOf(page: Page, selector: string, against: 'own-background' | 'page-background'): Promise<number> {
  return page.evaluate(([sel, mode]) => {
    const parse = (c: string): [number, number, number] => {
      const m = /rgba?\(([^)]+)\)/.exec(c)!;
      const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(parseFloat);
      return [p[0]!, p[1]!, p[2]!];
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const el = document.querySelector(sel!)!;
    const fg = parse(getComputedStyle(el).color);
    const bg = parse(getComputedStyle(mode === 'own-background' ? el : document.body).backgroundColor);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return (hi! + 0.05) / (lo! + 0.05);
  }, [selector, against] as const);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`contrast, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test('the skip link is >= 4.5:1 when it takes focus (D-13)', async ({ page }) => {
      await SCREENS.find((s) => s.name === 'landing')!.open(page);
      await page.keyboard.press('Tab');
      const skip = page.locator('a.skip-link');
      await expect(skip).toBeFocused();
      expect(await ratioOf(page, 'a.skip-link', 'own-background')).toBeGreaterThanOrEqual(4.5);
    });

    test('the hero copy keeps full opacity and 4.5:1 while the demo is scrolled into view (D-13)', async ({ page }) => {
      await SCREENS.find((s) => s.name === 'landing-demo')!.open(page);
      await frames(page);
      // The scroll fade of the copy (landingHero.ts) used to leave the tagline at 3.5:1 and Sign up at 3.1:1.
      for (const sel of ['.landing-eyebrow', '.landing-tagline']) {
        await expect(page.locator(sel)).toHaveCSS('opacity', '1');
        expect(await ratioOf(page, sel, 'page-background'), sel).toBeGreaterThanOrEqual(4.5);
      }
      const primary = page.locator('.landing-actions .landing-btn--primary:visible').first();
      await expect(primary).toHaveCSS('opacity', '1');
      expect(await ratioOf(page, '.landing-actions .landing-btn--primary:not([hidden])', 'own-background')).toBeGreaterThanOrEqual(4.5);
    });
  });
}

test('the editor checkboxes are 22 px and their whole label is a 44 px target (F14)', async ({ page }) => {
  await SCREENS.find((s) => s.name === 'editor-share')!.open(page);
  const box = page.locator('#trip-public');
  await box.scrollIntoViewIfNeeded();
  const input = (await box.boundingBox())!;
  expect(input.width).toBeGreaterThanOrEqual(22);
  expect(input.height).toBeGreaterThanOrEqual(22);
  const label = page.locator('label.checkbox-label', { has: box });
  const lb = (await label.boundingBox())!;
  expect(lb.height).toBeGreaterThanOrEqual(MIN_TARGET);
  // A tap on the words, far from the 22 px box, flips it: the label is the target.
  // locator.tap scrolls the label clear of the fixed bottom bar and refuses to tap if anything covers that point.
  const before = await box.isChecked();
  await label.tap({ position: { x: lb.width - 6, y: lb.height / 2 } });
  await expect.poll(() => box.isChecked()).toBe(!before);
});

test.describe('Close map (F15)', () => {
  test.beforeEach(async ({ page }) => {
    await mockKeycloakLoggedOut(page);
    await stubMapThirdParty(page);
    await stubWidgetApis(page);
  });

  test('on a phone it sits in the bottom third, is 44 px and stays on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('tokyo.html');
    await expect(page.locator('#map .leaflet-tile-loaded').first()).toBeAttached();
    await layoutQuiet(page);
    const button = page.locator('.map-expand-btn');
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await expect(page.locator('.map-container')).toHaveClass(/is-expanded/);
    await expect(button).toContainText(/close map/i);
    await frames(page);
    const b = (await button.boundingBox())!;
    expect(b.y, 'top edge in the bottom third of 844 px').toBeGreaterThanOrEqual(844 * (2 / 3));
    expect(b.y + b.height).toBeLessThanOrEqual(844);
    expect(b.height).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    await button.click();
    await expect(page.locator('.map-container')).not.toHaveClass(/is-expanded/);
  });
});

test('the profile has its own language selector, in addition to the footer one (F13)', async ({ page }) => {
  await SCREENS.find((s) => s.name === 'profile')!.open(page);
  const account = page.locator('#language-select-account');
  const footer = page.locator('footer #language-select');
  await expect(account).toBeVisible();
  await expect(footer).toHaveCount(0); // the footer no longer carries it: the profile is the one place
  await expect(page.locator('label[for="language-select-account"]')).toHaveText('Language / Idioma');
  expect((await account.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TARGET);
  // Within the first screens of the page, not five swipes down.
  const y = (await account.boundingBox())!.y + (await page.evaluate(() => window.scrollY));
  expect(y).toBeLessThan(1800);
});
