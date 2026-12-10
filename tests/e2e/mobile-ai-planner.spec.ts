import { test, expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedIn } from './fixtures/mockKeycloak';
import { mockApi } from './fixtures/mockApi';
import { stubMapThirdParty } from './fixtures/mockThirdParty';
import { mockGemini, type GeminiMock } from './fixtures/mockGemini';
import { KEY, fillRequest, openConnection } from './fixtures/aiPlannerHelpers';
import { KEYBOARD_INIT, frames, setKeyboard } from './fixtures/mobile';

/**
 * WP-17, "Plan with AI" on a phone (docs/design/mobile-ux-v2/WP-17-ai-planner-mobile.md): the short first step (key, trip
 * description, number of days; the rest under "More options"), and the opt-in "Remember my key on this device".
 * Hermetic: fake Keycloak and API, the fake Gemini of fixtures/mockGemini.ts (never a real provider), obviously fake keys.
 *
 * The first-run flow on a 390x844 phone is: open the planner -> key (once, with the opt-in) -> description -> Plan my trip.
 * Fields and taps are measured here (the page is counted, not estimated); taps that need an operating-system picker are not.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test mobile-ai-planner --project=mobile
 */

test.use({ storageState: { cookies: [], origins: [] } });

const SUB = 'test-user-id'; // the mocked account (fixtures/mockKeycloak.ts)
const STORE = `travelmap.aiKey.${SUB}`;
const PHONE = { width: 390, height: 844 };

const stored = (page: Page): Promise<string | null> => page.evaluate((k) => window.localStorage.getItem(k), STORE);
const storedKeys = (page: Page): Promise<string[]> => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith('travelmap.aiKey.')));

async function open(page: Page, opts: { seed?: boolean; extra?: (page: Page) => Promise<void> } = {}): Promise<GeminiMock> {
  await page.addInitScript(KEYBOARD_INIT);
  await page.setViewportSize(PHONE);
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [] });
  await stubMapThirdParty(page);
  const gem = await mockGemini(page);
  await opts.extra?.(page);
  await page.goto('dashboard.html');
  if (opts.seed) await page.evaluate(([k, v]) => window.localStorage.setItem(k!, v!), [STORE, JSON.stringify({ v: 1, provider: 'gemini', key: KEY })]);
  await page.locator('#empty-state-create-btn').tap();
  await page.locator('#plan-with-ai-btn').tap();
  await expect(page.locator('#ai-planner-overlay')).toBeVisible();
  await expect(page.locator('#ai-setup-form')).toBeVisible();
  return gem;
}

/** The form controls (inputs, selects, textareas) that are on screen in the request pane, and the distinct questions they make. */
async function visibleControls(page: Page): Promise<{ inputs: number; questions: number }> {
  return page.evaluate(() => {
    const pane = document.querySelector('[data-pane="setup"]')!;
    const shown = (e: Element): boolean => {
      const r = (e as HTMLElement).getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]') && !(e.closest('details:not([open])') && !e.closest('summary'));
    };
    const inputs = Array.from(pane.querySelectorAll('input, select, textarea')).filter(shown) as HTMLInputElement[];
    // Radios of one group are one question; everything else is its own.
    const names = new Set(inputs.map((i) => (i.type === 'radio' ? `radio:${i.name}` : `${i.tagName}:${i.id || i.name}`)));
    return { inputs: inputs.length, questions: names.size };
  });
}

test.describe('Plan with AI on a phone: the short first step', () => {
  test('first run: the trip question comes first, the connection row is closed and says its state, Generate is in the thumb zone, Generate is in the thumb zone, nothing scrolls sideways', async ({ page }, info) => {
    await open(page);
    const { inputs, questions } = await visibleControls(page);
    // Before WP-17, measured on main: 15 inputs in the pane, 14 on screen (8 questions), the fold with the provider open.
    info.annotations.push({ type: 'measured', description: `first run: ${inputs} inputs on screen, ${questions} questions (before: 14 inputs, 8 questions)` });
    expect(questions, 'description, days (the provider and the key sit in the closed connection row)').toBe(2);
    expect(inputs, 'description and the five day chips').toBe(6);
    const promptBox = (await page.locator('#ai-prompt').boundingBox())!;
    const rowBox = (await page.locator('#ai-connection').boundingBox())!;
    expect(promptBox.y, 'the trip question is above the connection row').toBeLessThan(rowBox.y);
    await expect(page.locator('#ai-connection')).not.toHaveAttribute('open', '');
    await expect(page.locator('#ai-connection-state')).toHaveText('not set up yet. Add your API key to plan.');
    await expect(page.locator('#ai-privacy')).toBeVisible(); // the honesty notice stays on the first screen
    await expect(page.locator('#ai-more')).not.toHaveAttribute('open', '');
    await expect(page.locator('#ai-more')).toBeVisible();
    await expect(page.locator('#ai-remember')).not.toBeChecked();
    for (const id of ['ai-start', 'ai-days', 'ai-model']) await expect(page.locator(`#${id}`)).toBeHidden();

    const gen = (await page.locator('#ai-generate').boundingBox())!;
    expect(gen.y + gen.height, 'Generate is fully on screen').toBeLessThanOrEqual(PHONE.height);
    expect(gen.y, 'Generate is in the bottom third').toBeGreaterThanOrEqual((PHONE.height * 2) / 3);
    expect(gen.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('every control on the first screen is at least 44 px tall, and the provider and the key are named', async ({ page }) => {
    await open(page);
    await openConnection(page);
    const small = await page.evaluate(() => {
      const pane = document.querySelector('[data-pane="setup"]')!;
      const out: string[] = [];
      for (const e of Array.from(pane.querySelectorAll('button, summary, label.ai-chip, label.ai-switch, select, input[type="password"], input[type="text"], textarea')) as HTMLElement[]) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || e.closest('[hidden]')) continue;
        if (r.height < 43.5) out.push(`${e.tagName.toLowerCase()}#${e.id || e.className} ${Math.round(r.height)}px`);
      }
      return out;
    });
    expect(small).toEqual([]);
    await expect(page.getByLabel('Your API key')).toBeVisible();
    await expect(page.getByLabel('AI provider', { exact: true })).toBeVisible();
    await expect(page.locator('#ai-privacy')).toContainText('Your trip details and preferences go to Google AI Studio (Gemini). Your key goes only to Google AI Studio (Gemini), never to TPlan.');
  });

  test('first run with the opt-in: key, remember, description, Generate; the key is then kept for this account only', async ({ page }, info) => {
    const gem = await open(page);
    expect(await storedKeys(page)).toEqual([]);
    await openConnection(page);
    await page.locator('#ai-key').fill(KEY);
    await page.locator('#ai-remember').check();
    await page.locator('#ai-prompt').fill('Food and temples, one quiet day');
    await page.locator('#ai-generate').tap();
    await expect(page.locator('#ai-questions-title')).toBeVisible();
    // Taps: key field, remember, description, Generate. The first day (30 days from today) and 5 days need none.
    info.annotations.push({ type: 'measured', description: 'first run: 4 taps from the open planner (connection row, key, remember, description, Generate); before: 5 or more (key, description, a first-day picker of 2 or more, Generate)' });
    await expect.poll(() => stored(page)).toBe(JSON.stringify({ v: 1, provider: 'gemini', key: KEY }));
    expect(await storedKeys(page)).toEqual([STORE]);
    expect(gem.of('questions')[0]!.keyHeader).toBe(KEY);
    expect(gem.calls.every((c) => !c.url.includes(KEY))).toBe(true);
    await expect(page.locator('#ai-key-saved')).toBeHidden(); // the working pane is showing
  });

  test('without the opt-in nothing is stored, and the next visit asks for the key again', async ({ page }) => {
    await open(page);
    await openConnection(page);
    await page.locator('#ai-key').fill(KEY);
    await fillRequest(page, 'Food and temples'); // the fake provider's route starts on 2026-04-01
    await page.locator('#ai-express').tap();
    await expect(page.locator('#ai-route-title')).toBeVisible();
    expect(await storedKeys(page)).toEqual([]);
    expect(await page.evaluate((k) => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie]).includes(k), KEY)).toBe(false);
    await page.reload();
    await page.locator('#empty-state-create-btn').tap();
    await page.locator('#plan-with-ai-btn').tap();
    await openConnection(page);
    await expect(page.locator('#ai-key')).toBeVisible();
    await expect(page.locator('#ai-key')).toHaveValue('');
  });

  test('a remembered key: no key field, one line that says so, essentials only; Generate sends the key to the provider only', async ({ page }, info) => {
    const gem = await open(page, { seed: true });
    await expect(page.locator('#ai-connection-state')).toHaveText('Google AI Studio (Gemini), key saved on this device.');
    await openConnection(page);
    await expect(page.locator('#ai-key-saved')).toBeVisible();
    await expect(page.locator('#ai-key')).toBeHidden();
    await expect(page.locator('#ai-key-saved-text')).toContainText('Using the key saved on this device for Google AI Studio (Gemini)');
    await expect(page.locator('#ai-key-saved-text')).not.toContainText(KEY);
    await expect(page.locator('#ai-key-saved-hint')).toContainText('Forget key deletes the key saved in this browser');
    const { inputs, questions } = await visibleControls(page);
    info.annotations.push({ type: 'measured', description: `key remembered: ${inputs} inputs on screen, ${questions} questions (before: 14 and 8)` });
    expect(questions, 'description and days').toBe(2);
    expect(inputs, 'description and the five day chips').toBe(6);
    await page.locator('#ai-prompt').fill('Food and temples');
    await page.locator('#ai-generate').tap();
    info.annotations.push({ type: 'measured', description: 'key remembered: 2 taps from the open planner (description, Generate); before: 5 or more' });
    await expect(page.locator('#ai-questions-title')).toBeVisible();
    expect(gem.calls.length).toBeGreaterThan(0);
    expect(gem.calls.every((c) => c.keyHeader === KEY && c.url.startsWith('https://generativelanguage.googleapis.com/') && !c.url.includes(KEY))).toBe(true);
  });

  test('Forget key says what it deletes, deletes it, and puts the cursor in the key field', async ({ page }) => {
    await open(page, { seed: true });
    await openConnection(page);
    const forget = page.getByRole('button', { name: 'Forget key' });
    expect((await forget.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await forget.tap();
    await expect.poll(() => stored(page)).toBeNull();
    await expect(page.locator('#ai-key')).toBeVisible();
    await expect(page.locator('#ai-key')).toBeFocused();
    await expect(page.locator('#ai-key')).toHaveValue('');
    await expect(page.locator('#ai-key-status')).toHaveText('Key forgotten. It is no longer saved on this device.');
    await expect(page.locator('#ai-remember')).not.toBeChecked();
  });

  test('the key the provider refuses: plain words, no key on screen, a way to replace it and a way back', async ({ page }) => {
    await open(page, {
      seed: true,
      extra: async (p) => {
        // Registered after mockGemini, so it answers first: the provider refuses the key (and echoes it, as some do).
        await p.route('https://generativelanguage.googleapis.com/**', (route) => {
          const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
          if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
          return route.fulfill({ status: 401, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: `API key not valid: ${KEY}` } }) });
        });
      },
    });
    await page.locator('#ai-prompt').fill('Food and temples');
    await page.locator('#ai-express').tap();
    await expect(page.locator('#ai-error-title')).toBeVisible();
    await expect(page.locator('#ai-error-hint')).toContainText('wrong, expired or revoked');
    expect(await page.locator('#ai-planner-overlay').innerText()).not.toContain(KEY);
    await expect(page.getByRole('button', { name: 'Back to request' })).toBeVisible();
    await page.getByRole('button', { name: 'Use a different key' }).tap();
    await expect.poll(() => stored(page)).toBeNull();
    await expect(page.locator('#ai-key')).toBeFocused();
    await expect(page.locator('#ai-setup-form')).toBeVisible();
  });

  test('offline: it says so, nothing was sent, and the key stays', async ({ page, context }) => {
    const gem = await open(page, {
      seed: true,
      extra: async (p) => {
        // The connection is down: the provider request fails before any answer (registered last, so it wins).
        await p.route('https://generativelanguage.googleapis.com/**', (route) => route.abort('internetdisconnected'));
      },
    });
    await page.locator('#ai-prompt').fill('Food and temples');
    await context.setOffline(true);
    await page.locator('#ai-express').tap();
    await expect(page.locator('#ai-error-title')).toHaveText('You are offline');
    await expect(page.locator('#ai-error-hint')).toContainText('Nothing was sent to Google AI Studio (Gemini) and nothing was saved.');
    expect(gem.calls).toEqual([]);
    expect(await stored(page)).toBe(JSON.stringify({ v: 1, provider: 'gemini', key: KEY }));
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Back to request' }).tap();
    await expect(page.locator('#ai-generate')).toBeVisible();
  });

  test('a 336 px keyboard: the field in focus and Generate stay above it', async ({ page }) => {
    await open(page);
    await page.locator('#ai-prompt').focus();
    await setKeyboard(page, 336);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jp-kb').trim())).toBe('336px');
    await frames(page);
    const limit = PHONE.height - 336;
    const prompt = (await page.locator('#ai-prompt').boundingBox())!;
    const gen = (await page.locator('#ai-generate').boundingBox())!;
    expect(prompt.y, 'the description is not above the screen').toBeGreaterThanOrEqual(0);
    expect(gen.y + gen.height, 'Generate stays above the keyboard').toBeLessThanOrEqual(limit + 1);
    await openConnection(page);
    await page.locator('#ai-key').focus();
    await frames(page);
    const key = (await page.locator('#ai-key').boundingBox())!;
    expect(key.y + key.height, 'the key field in focus is visible above the keyboard').toBeLessThanOrEqual(limit + 1);
    expect(key.y).toBeGreaterThanOrEqual(0);
    await setKeyboard(page, 0);
  });

  for (const [width, height] of [[320, 640], [195, 422]] as const) {
    test(`reflow at ${width}x${height}: no sideways scroll, the saved-key line and Forget key fit`, async ({ page }) => {
      await open(page, { seed: true });
      await page.setViewportSize({ width, height });
      await frames(page);
      await openConnection(page);
      await expect(page.locator('#ai-forget-key')).toBeVisible();
      await page.locator('#ai-more > summary').tap();
      await expect(page.locator('#ai-start')).toBeVisible();
      await frames(page);
      const wide = await page.evaluate((vw) => {
        const modal = document.querySelector('.ai-modal')!;
        const over = Array.from(modal.querySelectorAll('*')).filter((e) => !e.closest('[hidden]') && (e as HTMLElement).getBoundingClientRect().right > vw + 1).map((e) => `${e.tagName.toLowerCase()}#${e.id || e.className}`);
        return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, modal: modal.scrollWidth - modal.clientWidth, over };
      }, width);
      expect(wide.page).toBeLessThanOrEqual(0);
      expect(wide.modal).toBeLessThanOrEqual(0);
      expect(wide.over).toEqual([]);
    });
  }

  test('"More options" still reaches the whole old form: pace, first day, number of days and model', async ({ page }) => {
    const gem = await open(page);
    await page.locator('#ai-more > summary').tap();
    for (const id of ['ai-start', 'ai-days', 'ai-model', 'ai-load-models', 'ai-test-connection']) await expect(page.locator(`#${id}`)).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Packed' })).toBeAttached();
    await openConnection(page);
    await page.locator('#ai-key').fill(KEY);
    await page.locator('#ai-prompt').fill('Food and temples');
    await page.locator('#ai-start').fill('2026-04-01');
    await page.locator('#ai-days').fill('8');
    await page.getByRole('radio', { name: 'Packed' }).check({ force: true });
    await page.locator('#ai-generate').tap();
    await expect(page.locator('#ai-questions-title')).toBeVisible();
    await page.locator('#ai-q-skip-all').tap();
    await expect(page.locator('#ai-route-title')).toBeVisible();
    const route = gem.of('route')[0]!;
    expect(route.system + route.user).toContain('2026-04-01');
    expect(route.system + route.user).toContain('2026-04-08');
    expect(route.system).toContain('5 to 8 activities');
  });
});

test.describe('Plan with AI on a phone: the key goes with the account', () => {
  test('signing out deletes the remembered key', async ({ page }) => {
    await open(page, { seed: true });
    expect(await storedKeys(page)).toEqual([STORE]);
    await page.goto('profile.html');
    await page.locator('#btn-logout').tap();
    await expect
      .poll(async () => {
        try {
          return await storedKeys(page);
        } catch {
          return ['navigating'];
        }
      })
      .toEqual([]);
  });
});
