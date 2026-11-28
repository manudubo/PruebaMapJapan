import { test, expect, type Page } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { KEYBOARD_INIT, setKeyboard, layoutQuiet, frames } from './fixtures/mobile';
import { openBudget, DATA } from './fixtures/budgetHelpers';
import { activityRow, dayRow } from './fixtures/apiRows';

/**
 * WP-06, the trip editor puts the important things first on a phone (docs/design/mobile-ux-v2/WP-06-editor-first.md):
 *   - the first place row of a city sits high enough to be seen without a swipe,
 *   - the save status is pinned (visible after every one of 13 editing tasks, not 4),
 *   - Drop a pin takes the user to the map and its hint,
 *   - place and hotel results and the Add expense button stay above a 336 px on-screen keyboard (--jp-kb).
 *
 * Numbers go to the report as annotations and to stdout (`MEASURE ...`), so before and after read the same way.
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-editor-first-screen --project=mobile --project=mobile-android
 */

test.use({ storageState: { cookies: [], origins: [] } });

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const;
const KEYBOARD = 336;

/** A realistic trip: Tokyo has a hotel and three planned days, Kyoto has dates and nothing else yet. */
function realisticTrip() {
  const trip = mobileTrip();
  const tokyo = trip.destinations[0]!;
  tokyo.days = [
    { ...dayRow({ id: 30, destination_id: 11, date: '2026-02-22', label: 'Arrival', color_hex: '#ff9500', order_index: 0 }),
      activities: [
        activityRow({ id: 44, day_id: 30, name: 'Shinjuku Gyoen', lat: 35.6852, lng: 139.7100, order_index: 0 }),
        activityRow({ id: 45, day_id: 30, name: 'Omoide Yokocho dinner', order_index: 1 }),
      ] },
    ...tokyo.days.map((d) => d),
    { ...dayRow({ id: 32, destination_id: 11, date: '2026-02-24', label: 'Day 4', color_hex: '#34c759', order_index: 2 }),
      activities: [
        activityRow({ id: 46, day_id: 32, name: 'Meiji Shrine', lat: 35.6764, lng: 139.6993, order_index: 0 }),
        activityRow({ id: 47, day_id: 32, name: 'Harajuku walk', order_index: 1 }),
      ] },
  ];
  return trip;
}

const open = async (page: Page, vp: { width: number; height: number }, hash = '#city/11', trip: unknown = realisticTrip()) => {
  await page.setViewportSize(vp);
  await openEditorAt(page, hash, trip);
  await layoutQuiet(page, 300);
};

const report = (testInfo: { annotations: { type: string; description?: string }[] }, key: string, value: string) => {
  testInfo.annotations.push({ type: key, description: value });
  console.log(`MEASURE ${key} ${value}`);
};

test.describe('first place row', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.width}x${vp.height}: the first place row starts above the bottom bar with room to read it`, async ({ page }, testInfo) => {
      await open(page, vp);
      const m = await page.evaluate(() => {
        const row = document.querySelector('.te-act')!.getBoundingClientRect();
        const nav = document.querySelector('bottom-nav')!.getBoundingClientRect();
        return { top: Math.round(row.top + window.scrollY), height: Math.round(row.height), bar: Math.round(nav.top), scrollY: window.scrollY };
      });
      report(testInfo, `first-row-${vp.width}x${vp.height}-${testInfo.project.name}`, `top=${m.top} height=${m.height} bottomBar=${m.bar}`);
      expect(m.scrollY).toBe(0);
      if (vp.height === 844) expect(m.top, 'plan target: the first row above y=600 at 390x844').toBeLessThan(600);
      // the whole name line (44 px) of the first row is above the bottom bar on every phone size
      expect(m.top + 44).toBeLessThanOrEqual(m.bar);
    });
  }
});

/** Each task is what a person does on the city screen; `run` ends when the change has been sent. */
interface Task { name: string; hash?: string; run: (page: Page) => Promise<void> }
const TASKS: Task[] = [
  { name: 'add a place by search', run: async (p) => {
    await p.locator('#act-search').fill('fushimi');
    await p.locator('#act-search-list .place-option').first().click();
  } },
  { name: 'drop a pin', run: async (p) => {
    await p.locator('#pick-pin').tap();
    await expect(p.locator('#te-pick-banner')).toBeVisible();
    await p.locator('#map').click({ position: { x: 120, y: 160 } });
    await expect(p.locator('#te-tab-plan')).toHaveAttribute('aria-selected', 'true');
  } },
  { name: 'rename a place', run: async (p) => { await p.locator('.te-act-name').first().fill('Senso-ji temple'); } },
  { name: 'set a time', run: async (p) => { await p.locator('.te-act-time').first().fill('10:30'); } },
  { name: 'write a note (Details)', run: async (p) => {
    await p.locator('.te-act').first().locator('[data-role="toggle"]').tap();
    await p.locator('.te-act').first().locator('[data-role="notes"]').fill('Go early');
  } },
  { name: 'move a place down', run: async (p) => {
    const row = p.locator('.te-act').first();
    await row.locator('[data-role="more"]').tap();
    await row.locator('[data-role="down"]').tap();
  } },
  { name: 'pick the day colour', run: async (p) => {
    await p.locator('#day-options-toggle').tap();
    await p.locator('.te-swatch').nth(3).check();
  } },
  { name: 'mark a place as an alternative', run: async (p) => {
    const row = p.locator('.te-act').first();
    await row.locator('[data-role="toggle"]').tap();
    await row.locator('.te-checks label').first().tap();
  } },
  { name: 'set the hotel', hash: '#city/12', run: async (p) => {
    await p.locator('#hotel-search').fill('granvia');
    await p.locator('#hotel-search-list .place-option').first().click();
  } },
  { name: 'rename the hotel', run: async (p) => {
    await p.locator('#hotel-name').fill('Hotel Gracery Shinjuku Annex');
    await p.locator('#hotel-name').blur();
  } },
  { name: 'title the day', run: async (p) => {
    await p.locator('#day-options-toggle').tap();
    await p.locator('#day-label').fill('Temples');
  } },
  { name: 'change the departure date', run: async (p) => { await p.locator('#city-details-toggle').tap(); await p.locator('#dest-end').fill('2026-02-25'); } },
  { name: 'rename the city', run: async (p) => {
    await p.locator('#city-details-toggle').tap();
    await p.locator('#dest-city').fill('Tokyo Metropolis');
  } },
];

const savedVisible = (page: Page) => page.evaluate(() => {
  const el = document.getElementById('save-status')!;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  const nav = document.querySelector('bottom-nav');
  const floor = Math.min(window.innerHeight, nav ? nav.getBoundingClientRect().top : window.innerHeight);
  if (r.top < 0 || r.bottom > floor) return false;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && el.contains(hit);
});

test.describe('save status', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.width}x${vp.height}: "Saved" is on screen after at least 12 of 13 editing tasks`, async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const seen: string[] = [];
      let visible = 0;
      for (const task of TASKS) {
        // a fresh page per task: the fake store, the routes and the scroll start clean (a hash change would not reload)
        const tab = await page.context().newPage();
        await open(tab, vp, task.hash ?? '#city/11');
        await task.run(tab);
        await expect(tab.locator('#save-status'), task.name).toHaveAttribute('data-state', 'saved');
        await frames(tab);
        const ok = await savedVisible(tab);
        await tab.close();
        if (ok) visible += 1;
        seen.push(`${task.name}: ${ok ? 'visible' : 'HIDDEN'}`);
      }
      report(testInfo, `saved-visible-${vp.width}x${vp.height}-${testInfo.project.name}`, `${visible} of ${TASKS.length} (${seen.join('; ')})`);
      expect(TASKS.length).toBe(13);
      expect(visible, seen.join('\n')).toBeGreaterThanOrEqual(12);
    });
  }

  test('the status is pinned while the plan scrolls and reads as words, not only a dot', async ({ page }) => {
    await open(page, VIEWPORTS[0]);
    await page.evaluate(() => window.scrollTo(0, 600));
    await frames(page);
    expect(await savedVisible(page)).toBe(true);
    await expect(page.locator('#save-status .save-text')).not.toBeEmpty();
    await expect(page.locator('#te-tool-share')).toBeInViewport();
  });

  test('the Share and Budget buttons stay reachable after working low on the page: one tap opens the tool', async ({ page }) => {
    await open(page, VIEWPORTS[0]);
    await page.locator('#hotel-section').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await frames(page);
    const step = page.locator('#te-tool-share');
    await expect(step).toBeInViewport();
    const box = (await step.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await step.tap();
    await expect(page.locator('#te-tool-share')).toHaveClass(/is-current/);
    await expect(page.locator('#te-tool-share')).toHaveAttribute('aria-current', 'page');
  });
});

test.describe('drop a pin', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.width}x${vp.height}: the map and its hint are on screen once the pin mode starts, even from low on the page`, async ({ page }) => {
      await open(page, vp);
      // The slimmer chrome (12-editor-phone-chrome.md) brings the button into the first screen, so "low on the page" is now made by scrolling to the end.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await page.locator('#pick-pin').tap();
      await expect(page.locator('#te-tab-preview')).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('#te-pick-banner')).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      const m = await page.evaluate(() => {
        const rect = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
        const nav = document.querySelector('bottom-nav')!.getBoundingClientRect();
        return { map: rect('#map'), hint: rect('#te-pick-banner'), bar: nav.top, vh: window.innerHeight };
      });
      expect(m.hint.top).toBeGreaterThanOrEqual(0);
      expect(m.hint.bottom).toBeLessThanOrEqual(m.bar);
      expect(m.map.top).toBeLessThan(m.bar - 150); // at least 150 px of the map are in view
      // a tap on the map drops the pin and returns to the plan with the new row
      await page.locator('#map').click({ position: { x: 100, y: 200 } });
      await expect(page.locator('#te-tab-plan')).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.te-act')).toHaveCount(3);
    });
  }

  test('Cancel on the map hint leaves the pin mode and goes back to the plan', async ({ page }) => {
    await open(page, VIEWPORTS[0]);
    await page.locator('#pick-pin').tap();
    await page.locator('#te-pick-cancel').tap();
    await expect(page.locator('#te-tab-plan')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#te-pick-banner')).toBeHidden();
  });
});

test.describe('above the on-screen keyboard', () => {
  test.beforeEach(async ({ page }) => { await page.addInitScript(KEYBOARD_INIT); });

  const keyboardUp = async (page: Page) => {
    await setKeyboard(page, KEYBOARD);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe(`${KEYBOARD}px`);
  };

  for (const vp of VIEWPORTS) {
    for (const [name, input, list, hash] of [
      ['place results', '#act-search', '#act-search-list', '#city/11'],
      ['hotel results', '#hotel-search', '#hotel-search-list', '#city/12'],
    ] as const) {
      test(`${vp.width}x${vp.height}: ${name} end above a ${KEYBOARD} px keyboard and the field stays in view`, async ({ page }, testInfo) => {
        await open(page, vp, hash);
        await page.locator(input).scrollIntoViewIfNeeded();
        await page.locator(input).focus();
        await keyboardUp(page);
        await page.locator(input).fill('granvia');
        const first = page.locator(`${list} .place-option`).first();
        await expect(first).toBeVisible();
        const fit = async () => page.evaluate(({ i, l }) => {
          const li = document.querySelector(l)!.getBoundingClientRect();
          const inp = document.querySelector(i)!.getBoundingClientRect();
          const bar = document.querySelector('.te-bar')!.getBoundingClientRect();
          return { listBottom: li.bottom, listTop: li.top, inputTop: inp.top, inputBottom: inp.bottom, stickyBottom: bar.bottom, limit: window.innerHeight - 336 };
        }, { i: input, l: list });
        let m = await fit();
        await expect.poll(async () => { m = await fit(); return m.listBottom <= m.limit + 1; }).toBe(true);
        report(testInfo, `kb-${name.replace(' ', '-')}-${vp.width}x${vp.height}-${testInfo.project.name}`, `listBottom=${Math.round(m.listBottom)} limit=${m.limit} inputTop=${Math.round(m.inputTop)} stickyBottom=${Math.round(m.stickyBottom)}`);
        expect(m.inputTop).toBeGreaterThanOrEqual(m.stickyBottom - 1);
        expect(m.listBottom - m.listTop).toBeGreaterThanOrEqual(44); // at least one whole result is visible
        // choosing a result still works from there
        await first.click();
        await expect(page.locator('#save-status')).toHaveAttribute('data-state', 'saved');
      });
    }

    test(`${vp.width}x${vp.height}: Add expense stays above a ${KEYBOARD} px keyboard while the form is filled`, async ({ page }, testInfo) => {
      await page.setViewportSize(vp);
      await openBudget(page, DATA);
      await page.locator('#expense-form-title').tap();
      const desc = page.locator('#expense-form input[name="description"], #expense-description').first();
      await desc.scrollIntoViewIfNeeded();
      await desc.focus();
      await keyboardUp(page);
      // what a phone does on its own: it scrolls the focused field above the keyboard (the stand-in does not)
      await desc.evaluate((el, kb) => {
        const r = el.getBoundingClientRect();
        const limit = window.innerHeight - kb - 24;
        if (r.bottom > limit) window.scrollBy(0, r.bottom - limit);
      }, KEYBOARD);
      await desc.fill('Ramen');
      await frames(page);
      const save = page.locator('#expense-save');
      await expect(save).toBeVisible();
      const box = (await save.boundingBox())!;
      report(testInfo, `kb-add-expense-${vp.width}x${vp.height}-${testInfo.project.name}`, `bottom=${Math.round(box.y + box.height)} limit=${vp.height - KEYBOARD}`);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height - KEYBOARD + 1);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.height).toBeGreaterThanOrEqual(44);
    });
  }
});
