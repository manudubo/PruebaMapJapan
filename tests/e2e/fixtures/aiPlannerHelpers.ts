import { expect, type Page } from '@playwright/test';
import { mockApi } from './mockApi';
import { mockKeycloakLoggedIn } from './mockKeycloak';
import { stubMapThirdParty } from './mockThirdParty';
import { mockGemini, type GeminiMock, type GeminiOptions } from './mockGemini';

/** Shared steps of the "Plan with AI" specs: open the dialog on the mocked dashboard and walk the whole flow. */

export const KEY = 'YOUR_KEY_HERE_e2e';

export async function openPlanner(page: Page, gem: GeminiOptions = {}): Promise<GeminiMock> {
  await mockKeycloakLoggedIn(page);
  await mockApi(page, { trips: [] });
  await stubMapThirdParty(page);
  const mock = await mockGemini(page, gem);
  await page.goto('dashboard.html');
  await page.locator('#empty-state-create-btn').click(); // no trips: the one create action is in the empty state
  await page.locator('#plan-with-ai-btn').click();
  await expect(page.locator('#ai-planner-overlay')).toBeVisible();
  return mock;
}

/** Open the "AI connection" row (provider, key, Remember my key) when it is closed: the trip question comes first and the row follows it. */
export async function openConnection(page: Page): Promise<void> {
  const row = page.locator('#ai-connection');
  await page.locator('#ai-connection, #ai-key').first().waitFor({ state: 'attached' }); // the dialog fills in after it opens
  if ((await row.count()) === 0) return; // the dialog as it was (switch off): the key is inside "More options"
  if (!(await row.evaluate((el) => (el as HTMLDetailsElement).open))) await row.locator('summary').click();
  await expect(row.locator('#ai-key-block')).toBeVisible();
}

/** Open "More options" when it is closed (the short first step keeps the first day, the exact day count, pace and model in it). */
export async function openMore(page: Page): Promise<void> {
  const more = page.locator('#ai-more');
  if (!(await more.evaluate((el) => (el as HTMLDetailsElement).open))) await more.locator('summary').click();
  await expect(page.locator('#ai-start')).toBeVisible();
}

/** The request of the fake Gemini route: key, prompt, 8 days from 2026-04-01 (the first day and the count are under "More options"). */
export async function fillRequest(page: Page, prompt = 'Food and temples, one quiet day'): Promise<void> {
  if (prompt) await page.locator('#ai-prompt').fill(prompt);
  await openMore(page);
  await page.locator('#ai-start').fill('2026-04-01');
  await page.locator('#ai-days').fill('8');
}

export async function fillStart(page: Page, prompt = 'Food and temples, one quiet day'): Promise<void> {
  await openConnection(page);
  await page.locator('#ai-key').fill(KEY);
  await fillRequest(page, prompt);
}

export const chip = (page: Page, label: string) => page.locator('#ai-planner-overlay label.ai-chip', { hasText: new RegExp(`^\\s*${label}\\s*$`) });
export const title = (page: Page, id: string) => page.locator(`#${id}`);

/** Walk the whole flow once (answers fixed) and call `visit` at every stage. */
export async function walk(page: Page, visit: (stage: string) => Promise<void>): Promise<void> {
  await visit('start');
  await fillStart(page);
  await page.locator('#ai-generate').click();
  await expect(title(page, 'ai-questions-title')).toBeVisible();
  await visit('question-choice');
  await chip(page, 'Food and markets').click();
  await page.locator('#ai-q-continue').click();
  await chip(page, 'Family').click();
  await page.locator('#ai-q-continue').click();
  await expect(title(page, 'ai-questions-title')).toHaveText('How old are the children?');
  await page.locator('#ai-q-skip').click();
  await page.locator('#ai-q-skip').click(); // budget
  await expect(title(page, 'ai-questions-title')).toHaveText('Anything you must see?');
  await visit('question-text');
  await page.locator('#ai-questions-fields input[type="text"]').fill('Fushimi Inari');
  await page.locator('#ai-q-continue').click();
  await expect(title(page, 'ai-route-title')).toBeVisible();
  await visit('route');
  await page.locator('#ai-route-go').click();
  await expect(title(page, 'ai-cities-title')).toHaveText('What do you want more of in Tokyo?');
  await visit('city-tastes');
  await chip(page, 'Photography').click();
  await page.locator('#ai-cities-next').click();
  await expect(title(page, 'ai-cities-title')).toHaveText('Do you have a hotel in mind for Tokyo?');
  await chip(page, 'Suggest 3').click();
  await page.locator('#ai-cities-next').click();
  await expect(page.locator('.ai-option')).toHaveCount(3);
  await visit('city-hotel-suggestions');
  await page.locator('label.ai-option-main', { hasText: 'Riverside Inn Asakusa' }).click();
  await page.locator('#ai-cities-next').click();
  await page.locator('#ai-cities-skip').click(); // Kyoto tastes
  await chip(page, 'I have one').click();
  await page.locator('#ai-hotel-name').fill('Kyoto Machiya Stay');
  await visit('city-hotel-typed');
  await page.locator('#ai-cities-next').click();
  await expect(page.locator('#ai-build-title')).toBeVisible();
  await visit('drafting');
  await expect(page.locator('#ai-save')).toBeVisible({ timeout: 15_000 });
  await visit('review');
}

