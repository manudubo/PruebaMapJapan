import { test, expect } from '@playwright/test';
import { SCREENS, openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { openEditor, saved } from './fixtures/editorHelpers';
import { phoneViewport, frames, KEYBOARD_INIT, setKeyboard } from './fixtures/mobile';

/**
 * Regression guards for what the mobile UX phase 2 audit measured as GOOD (docs/design/mobile-ux-v2/PLAN.md, section 3,
 * "Lo que esta bien y no debe regresionar"), where no test watched it yet. Each work package of the plan changes the
 * editor or the shell; none may take these away. Only the cheap ones live here; the rest already have a test:
 *   - bottom bar 56 px in the thumb zone ........ mobile-bottom-nav.spec.ts (item height >= 56, --jp-bottomnav-h = 56px)
 *   - sheet and snackbar above the keyboard ..... mobile-touch.spec.ts, mobile-editor-layout.spec.ts, mobile-search.spec.ts
 *   - undo bar fully on screen, 44 px Undo ...... mobile-touch.spec.ts
 * New here: the create-trip sheet above a 336 px keyboard (the keyboard the audit assumed), the Undo bar ABOVE the
 * bottom bar (not only inside the viewport), and honest autosave ("Saving" until the server answers, "Saved" only after).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-lens-guards --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('create-trip sheet and the on-screen keyboard', () => {
  test('a simulated 336 px keyboard lifts the sheet: the field in focus and the Create button stay in the visible part', async ({ page }) => {
    await page.addInitScript(KEYBOARD_INIT);
    await page.setViewportSize(phoneViewport(390)); // 390 x 800
    await SCREENS.find((s) => s.name === 'dashboard-empty')!.open(page);
    await page.locator('#empty-state-create-btn').tap();
    const dialog = page.getByRole('dialog', { name: /new trip|nuevo viaje/i });
    await expect(dialog).toBeVisible();
    await page.locator('#trip-name').focus();

    await setKeyboard(page, 336);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe('336px');
    await frames(page);

    const limit = page.viewportSize()!.height - 336;
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const field = await box('#trip-name');
    const submit = await box('#create-trip-form [type="submit"]');
    expect(field.y, 'the field in focus is not above the screen').toBeGreaterThanOrEqual(0);
    expect(field.y + field.height, 'the field in focus stays above the keyboard').toBeLessThanOrEqual(limit + 1);
    expect(submit.y + submit.height, 'the Create button stays above the keyboard').toBeLessThanOrEqual(limit + 1);
    expect(submit.height).toBeGreaterThanOrEqual(44);

    await setKeyboard(page, 0);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe('0px');
  });
});

test.describe('undo bar and the bottom bar', () => {
  for (const [width, height] of [[390, 844], [360, 740]] as const) {
    test(`at ${width}x${height} the Undo bar sits above the bottom bar, not under it`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openEditorAt(page, '#city/11');
      const nav = page.locator('bottom-nav');
      await expect(nav).toBeVisible();
      await page.locator('.te-act').nth(1).locator('[data-role="more"]').tap();
      await page.locator('.te-act').nth(1).locator('[data-role="delete"]').tap();
      const bar = page.locator('#te-snackbar');
      await expect(bar).toBeVisible();
      await frames(page);

      const barBox = (await bar.boundingBox())!;
      const navBox = (await nav.boundingBox())!;
      expect(barBox.y + barBox.height, 'the Undo bar ends above the top edge of the bottom bar').toBeLessThanOrEqual(navBox.y + 1);
      expect(navBox.height, 'the bottom bar itself is 56 px (plus the safe area, none here)').toBeGreaterThanOrEqual(56);
      // Nothing of the Undo bar may be covered: the point at its centre hits the bar, not the navigation.
      const hit = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return !!el?.closest('#te-snackbar');
      }, { x: barBox.x + barBox.width / 2, y: barBox.y + barBox.height / 2 });
      expect(hit).toBe(true);
      const undo = (await page.locator('#undo-btn').boundingBox())!;
      expect(undo.height).toBeGreaterThanOrEqual(44);
    });
  }
});

test.describe('autosave tells the truth', () => {
  test('"Saving" lasts until the server confirms; "Saved" appears only after the write has been answered', async ({ page }) => {
    await page.setViewportSize(phoneViewport(390));
    const store = await openEditor(page, mobileTrip(), {}, '#city/11');
    // Hold the write's answer behind a gate the test opens: no clock involved, the window in which the request is out and
    // unanswered lasts exactly as long as the assertions need. `fallback` hands the request to the fake backend afterwards.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let arrived = 0;
    await page.route(/\/api\/trips\/1\/destinations\/\d+\/days\/\d+\/activities\/\d+$/, async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      arrived += 1;
      await gate;
      return route.fallback();
    });

    const status = page.locator('#save-status');
    await page.locator('.te-act-name').first().fill('Senso-ji (renamed)');

    // The request is out and unanswered: the status says "saving", in words, and has not claimed success.
    await expect.poll(() => arrived, { timeout: 8000 }).toBe(1);
    await expect(status).toHaveAttribute('data-state', 'saving');
    await expect(status.locator('.save-text')).not.toHaveText('Saved');
    expect(store.writes('PATCH'), 'the fake has not answered it yet').toHaveLength(0);

    // The server answers: only now does it say "Saved".
    release();
    await saved(page);
    await expect(status.locator('.save-text')).toHaveText('Saved');
    expect(store.writes('PATCH')).toHaveLength(1);
  });
});
