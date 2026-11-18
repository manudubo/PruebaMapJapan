import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockTripStore, emptyTrip } from './fixtures/mockTripStore';
import { activityRow, dayRow, destinationRow } from './fixtures/apiRows';

/**
 * WP-08 measurement harness: how much the trip editor costs per keystroke and per reorder / delete, in the REAL
 * editor (mocked API, tiles blocked), with N places in one day. Same method as the framework spike
 * (docs/design/mobile-ux-v2/research/03, spike/real-editor/) so the numbers compare with its baselines:
 *   - latency = event.timeStamp -> one paint later (rAF + setTimeout 0), in the page, never the test's own clock
 *   - CPU throttled with CDP (Emulation.setCPUThrottlingRate), a new page per repetition, median of the runs
 * Each wait is a causal signal (a row moved, a count changed, a latency recorded), never a sleep.
 *
 * What CI asserts is STRUCTURAL, because absolute milliseconds depend on the machine:
 *   - the DOM mutations one keystroke causes are the same with 20 and with 200 rows
 *   - the time per keystroke at 1x with 200 rows is not proportional to N (ratio against 20 rows)
 *   - typing keeps focus, the caret and every character
 * The absolute numbers are printed, attached (perf-editor.json) and written to $PERF_OUT when set; PERF_STRICT=1
 * turns the WP-08 targets into assertions (typing <= 16 ms at 200 rows 1x; reorder and delete <= 150 ms at 20 rows 6x).
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test perf-editor --project=perf
 *   N=200 RATES=1,4,6 RUNS=5 ...                      the full spike grid (slow: 200 rows at 6x take minutes)
 *   WIDE=1 ...                                         a desktop window (preview beside the plan) instead of a phone
 *   CV_OFF=1 ...                                       a long day without content-visibility, to compare
 *
 * Runs only in the `perf` project (Chromium: CDP throttling), never in the per-PR run (docs/CI-COST.md).
 */

test.use({ storageState: { cookies: [], origins: [] } });
// WIDE=1: a desktop window, where the preview is on screen beside the plan (on a phone it is another tab).
if (process.env['WIDE'] === '1') test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

const STRICT = process.env['PERF_STRICT'] === '1';
const RUNS = Number(process.env['RUNS'] || 3);

function tripWith(n: number) {
  return {
    ...emptyTrip(), name: 'Perf',
    destinations: [{
      ...destinationRow({ id: 11, trip_id: 1, city_name: 'Tokyo', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-26', lat: 35.6768, lng: 139.7638, zoom_level: 12, order_index: 0 }),
      hotel: null,
      days: [{
        ...dayRow({ id: 31, destination_id: 11, date: '2026-02-23', label: 'Day 2', color_hex: '#ff3b30', order_index: 0 }),
        activities: Array.from({ length: n }, (_, i) => activityRow({ id: 1000 + i, day_id: 31, name: `Place ${i + 1}`, lat: 35.7 + i * 0.0001, lng: 139.79, notes: 'n', time: i % 2 ? '09:30' : '10:00', order_index: i })),
      }],
    }],
  };
}

declare global {
  interface Window { __lat: Array<{ l: string; d: number; mut: number }>; __long: number[]; __mut: number; __listMut: number; }
}

/** Observers installed before the page's own scripts: latency per click / input, long tasks, DOM mutations. */
// A click counts until the list it acted on has CHANGED and been painted (a View Transition applies the change one
// frame after the click, and that frame is part of what the person waits for).
const INIT = `
window.__lat = []; window.__long = []; window.__mut = 0; window.__listMut = 0;
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch {}
for (const type of ['click', 'input']) document.addEventListener(type, (e) => {
  const ts = e.timeStamp; const m0 = window.__mut; const l0 = window.__listMut;
  const el = e.target && e.target.closest ? e.target.closest('[data-role],#undo-btn') : null;
  const lb = type + ':' + (el ? (el.getAttribute('data-role') || el.id) : '?');
  const fin = () => requestAnimationFrame(() => setTimeout(() => window.__lat.push({ l: lb, d: performance.now() - ts, mut: window.__mut - m0 }), 0));
  const wait = () => (type === 'input' || window.__listMut > l0 || performance.now() - ts > 3000 ? fin() : requestAnimationFrame(wait));
  requestAnimationFrame(wait);
}, true);
document.addEventListener('DOMContentLoaded', () => new MutationObserver((r) => {
  window.__mut += r.length;
  for (const m of r) if (m.target.nodeType === 1 && m.target.closest && m.target.closest('#activity-list')) { window.__listMut += 1; break; }
}).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true }));
`;

const med = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n === 0 ? NaN : n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
};

async function openEditor(context: BrowserContext, n: number, rate: number): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(INIT);
  // CV_OFF=1 measures a long day without content-visibility (the WP-08 step 6 comparison).
  if (process.env['CV_OFF'] === '1') await page.addInitScript(`document.addEventListener('DOMContentLoaded', () => { const s = new CSSStyleSheet(); s.replaceSync('.te-acts.is-long > .te-act { content-visibility: visible !important; }'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; });`);
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  await mockTripStore(page, { trips: [tripWith(n)] });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto('trip-edit.html?tripId=1#city/11');
  await expect(page.locator('.te-act')).toHaveCount(n, { timeout: 120000 });
  // The page is idle once the first-paint work (map, cards, suggestions) has run: no more mutations for a frame.
  await expect.poll(() => page.evaluate(() => new Promise<number>((r) => { const m = window.__mut; requestAnimationFrame(() => requestAnimationFrame(() => r(window.__mut - m))); })), { timeout: 120000 }).toBe(0);
  return page;
}

/** Run `act`, then wait (causally) until its latency record exists; returns the record. */
async function measured(page: Page, label: string, act: () => Promise<void>, after: () => Promise<void>): Promise<{ d: number; mut: number }> {
  const before = await page.evaluate((l) => window.__lat.filter((x) => x.l === l).length, label);
  await act();
  await after();
  await expect.poll(() => page.evaluate((l) => window.__lat.filter((x) => x.l === l).length, label), { timeout: 60000 }).toBeGreaterThan(before);
  return page.evaluate(([l, i]) => window.__lat.filter((x) => x.l === l)[i as number]!, [label, before] as const);
}

interface Run { reorder: number; del: number; undo: number; more: number; typeMed: number; typeMax: number; typeSlow: number; mutPerKey: number; typeLong: number; actLong: number; actLongMs: number }

async function oneRun(context: BrowserContext, n: number, rate: number, actions: boolean): Promise<Run> {
  const page = await openEditor(context, n, rate);
  const A = Math.floor(n / 2), B = Math.floor(n * 0.6), C = Math.floor(n / 4);
  const row = (i: number, role: string) => page.locator('.te-act').nth(i).locator(`[data-role="${role}"]`);
  const nameAt = (i: number) => page.locator('.te-act').nth(i).locator('[data-role="name"]');
  const out: Run = { reorder: NaN, del: NaN, undo: NaN, more: NaN, typeMed: NaN, typeMax: NaN, typeSlow: 0, mutPerKey: NaN, typeLong: 0, actLong: 0, actLongMs: 0 };

  if (actions) {
    await page.evaluate(() => { window.__long.length = 0; });
    const menu = await row(A, 'more').isVisible(); // a list wide enough shows the row actions inline, with no More
    if (menu) out.more = (await measured(page, 'click:more', () => row(A, 'more').click(), () => expect(row(A, 'more')).toHaveAttribute('aria-expanded', 'true'))).d;
    out.reorder = (await measured(page, 'click:down', () => row(A, 'down').click(), () => expect(nameAt(A)).toHaveValue(`Place ${A + 2}`))).d;
    if (menu) {
      await page.keyboard.press('Escape'); // close the open menu so it cannot cover the next row (small N)
      await expect(row(A + 1, 'more')).toHaveAttribute('aria-expanded', 'false');
      await row(B, 'more').click();
    }
    out.del = (await measured(page, 'click:delete', () => row(B, 'delete').click(), () => expect(page.locator('.te-act')).toHaveCount(n - 1))).d;
    out.undo = (await measured(page, 'click:undo-btn', () => page.locator('#undo-btn').click(), () => expect(page.locator('.te-act')).toHaveCount(n))).d;
    const act = await page.evaluate(() => window.__long.slice());
    out.actLong = act.length;
    out.actLongMs = act.reduce((a, b) => a + b, 0);
  }

  // Typing: 20 characters, 60 ms apart (the pacing is the user's, not a wait), in one row's name field.
  const text = 'abcdefghijklmnopqrst';
  const input = nameAt(C);
  await input.click();
  await input.press('End');
  const typed = (await input.inputValue()) + text;
  await page.evaluate(() => { window.__lat.length = 0; window.__long.length = 0; });
  await page.keyboard.type(text, { delay: 60 });
  await expect.poll(() => page.evaluate(() => window.__lat.filter((x) => x.l === 'input:name').length), { timeout: 120000 }).toBe(text.length);
  const keys = await page.evaluate(() => window.__lat.filter((x) => x.l === 'input:name'));
  out.typeMed = med(keys.map((k) => k.d));
  out.typeMax = Math.max(...keys.map((k) => k.d));
  out.typeSlow = keys.filter((k) => k.d > 60).length; // a key slower than the 60 ms gap makes the next one queue
  out.mutPerKey = med(keys.map((k) => k.mut));
  out.typeLong = (await page.evaluate(() => window.__long.length));
  // Rendering must never cost the caret: same field still focused, every character there.
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(typed);
  await page.close();
  return out;
}

async function grid(context: BrowserContext, n: number, rate: number, actions: boolean): Promise<Record<string, number>> {
  const runs: Run[] = [];
  for (let r = 0; r < RUNS; r++) runs.push(await oneRun(context, n, rate, actions));
  const pick = (k: keyof Run) => med(runs.map((x) => x[k]));
  return { n, rate, runs: RUNS, more: pick('more'), reorder: pick('reorder'), del: pick('del'), undo: pick('undo'), typeMed: pick('typeMed'), typeMax: pick('typeMax'), typeSlow: pick('typeSlow'), mutPerKey: pick('mutPerKey'), typeLong: pick('typeLong'), actLong: pick('actLong'), actLongMs: pick('actLongMs') };
}

const results: Array<Record<string, number>> = [];
test.afterAll(() => {
  const file = process.env['PERF_OUT'];
  if (file && results.length) {
    const old = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Array<Record<string, number>>) : [];
    fs.writeFileSync(file, JSON.stringify([...old, ...results], null, 1));
  }
});

async function report(testInfo: import('@playwright/test').TestInfo, rows: Array<Record<string, number>>): Promise<void> {
  results.push(...rows);
  const body = JSON.stringify(rows, null, 1);
  console.log(`[perf-editor] ${testInfo.title}\n${body}`);
  await testInfo.attach('perf-editor.json', { body, contentType: 'application/json' });
}

test.describe('editor performance (WP-08)', () => {
  test.setTimeout(900000);

  test('time per keystroke does not grow with the number of rows (1x CPU)', async ({ context }, testInfo) => {
    const small = await grid(context, 20, 1, false);
    const big = await grid(context, 200, 1, false);
    await report(testInfo, [small, big]);
    // The work of a keystroke is the same set of DOM changes, whatever the number of rows.
    expect(big['mutPerKey']!, 'DOM mutations per keystroke, 200 rows vs 20 rows').toBeLessThanOrEqual(small['mutPerKey']! + 2);
    // Not proportional to N: 10x the rows must not cost 10x the time (the floor is one frame, about 16 ms).
    expect(big['typeMed']!, 'ms per keystroke, 200 rows vs 20 rows').toBeLessThanOrEqual(small['typeMed']! * 2.5 + 16);
    if (STRICT) expect(big['typeMed']!).toBeLessThanOrEqual(16);
  });

  test('20 rows at CPU 6x: reorder, delete and typing (the framework gate numbers)', async ({ context }, testInfo) => {
    const g = await grid(context, 20, 6, true);
    await report(testInfo, [g]);
    expect(g['reorder']).toBeGreaterThan(0);
    expect(g['del']).toBeGreaterThan(0);
    if (STRICT) {
      expect(g['reorder']!).toBeLessThanOrEqual(150);
      expect(g['del']!).toBeLessThanOrEqual(150);
    }
  });

  const grids = process.env['N'] || process.env['RATES'];
  test('custom grid (N, RATES env)', async ({ context }, testInfo) => {
    test.fixme(!grids, 'set N and/or RATES to run the full grid');
    const ns = (process.env['N'] || '20').split(',').map(Number);
    const rates = (process.env['RATES'] || '1').split(',').map(Number);
    const rows: Array<Record<string, number>> = [];
    for (const n of ns) for (const rate of rates) rows.push(await grid(context, n, rate, true));
    await report(testInfo, rows);
  });
});
