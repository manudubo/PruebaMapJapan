import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './fixtures/mockApi';
import { mockKeycloakLoggedIn, mockKeycloakLoggedOut } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTrip } from './fixtures/mockTrip';

/**
 * One control criterion (docs/practices/controls.md): every control of the top bar has the same height and sits on one
 * centre line, the footer's links and selects share that height, and every select keeps room for its chevron.
 * Hermetic: Keycloak and the API are mocked.
 */

interface Box { what: string; h: number; mid: number }

async function barBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const out: { what: string; h: number; mid: number }[] = [];
    const root = document.querySelector('travel-nav')?.shadowRoot;
    const push = (el: Element | null | undefined, what: string) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      out.push({ what, h: r.height, mid: r.top + r.height / 2 });
    };
    root?.querySelectorAll('.nav-link, .nav-auth-user, .nav-auth-btn, .theme-toggle').forEach((el) => push(el, el.className));
    push(document.querySelector('search-bar'), 'search-bar');
    return out;
  });
}

async function footerBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const out: { what: string; h: number; mid: number }[] = [];
    document.querySelectorAll('.site-footer a, .site-footer select').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) out.push({ what: el.tagName + (el.id ? '#' + el.id : ''), h: r.height, mid: r.top + r.height / 2 });
    });
    return out;
  });
}

for (const width of [390, 768, 1280]) for (const signedIn of [true, false]) {
  test.describe(`${width}px ${signedIn ? 'signed in' : 'signed out'}`, () => {
    test.use({ storageState: { cookies: [], origins: [] }, viewport: { width, height: 800 } });

    // Dashboard and profile need a session; the landing is the one signed-out page.
    for (const path of signedIn ? ['dashboard.html', 'index.html', 'profile.html'] : ['index.html']) {
      test(`${path}: bar and footer controls share one height`, async ({ page }) => {
        await stubMapThirdParty(page);
        await mockApi(page, { trips: [mockTrip] });
        if (signedIn) await mockKeycloakLoggedIn(page);
        else await mockKeycloakLoggedOut(page);
        await page.goto(signedIn && path === 'index.html' ? 'index.html?home' : path);
        await page.locator('travel-nav').waitFor();
        await page.locator('#theme-select').waitFor({ state: 'attached' });

        // The mocked sign-in settles after a redirect or two (the page may reload): measure again until the state is stable.
        await expect(async () => {
          // The phone strip is collapsed on purpose inside the app (11-phone-shell.md): the bar is only measured above 640 px.
          const wide = (page.viewportSize()?.width ?? 0) > 640;
          if (wide) {
              await expect.poll(async () => (await barBoxes(page).catch(() => [])).length, { timeout: 15000 }).toBeGreaterThan(signedIn ? 2 : 1);
            const bar = await barBoxes(page);
            const { h: h0, mid: mid0 } = bar[0]!;
            for (const b of bar) {
              expect(Math.abs(b.h - h0), `${b.what} height ${b.h} vs ${h0}`).toBeLessThanOrEqual(1);
              expect(Math.abs(b.mid - mid0), `${b.what} centre ${b.mid} vs ${mid0}`).toBeLessThanOrEqual(1);
            }
          }

          const foot = await footerBoxes(page);
          expect(foot.length).toBeGreaterThan(1);
          const f0 = foot[0]!.h;
          for (const b of foot) expect(Math.abs(b.h - f0), `${b.what} height ${b.h} vs ${f0}`).toBeLessThanOrEqual(1);

          const pads = await page.evaluate(() =>
            [...document.querySelectorAll('select')]
              .filter((s) => s.getBoundingClientRect().width > 0)
              .map((s) => ({ id: s.id, pr: parseFloat(getComputedStyle(s).paddingRight) })),
          );
          expect(pads.length).toBeGreaterThan(0);
          for (const p of pads) expect(p.pr, `select ${p.id} padding-right`).toBeGreaterThanOrEqual(28);

          // The two footer selects form one tidy row of equal fields.
          const lang = await page.locator('.site-footer #language-select').boundingBox();
          const theme = await page.locator('.site-footer #theme-select').boundingBox();
          if (lang && theme) {
            expect(Math.abs(lang.width - theme.width)).toBeLessThanOrEqual(1);
            expect(Math.abs(lang.height - theme.height)).toBeLessThanOrEqual(1);
          }
        }).toPass({ timeout: 20000 });
      });
    }
  });
}
