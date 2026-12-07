// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { __setPlannerDeps, describeError, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { AI_PROVIDERS, providerById } from '../src/data/aiProviders';
import { AiProviderError } from '../src/modules/ai/providers';
import { getAiKey } from '../src/modules/ai/keyStore';
import { detectProvider, forgetRememberedKey, loadRememberedKey, maskKey, rememberKey } from '../src/modules/ai/rememberedKey';
import { isAiRememberEnabled } from '../src/modules/aiRememberFlag';
import { AI_KEY_STORAGE_PREFIX, USER_STORAGE_PREFIXES, clearUserStorage } from '../src/auth/clientState';
import { errorOf, flush, outlineOf, router, stop, streamOf, untilPane, visiblePane } from './helpers/aiStaged';

// WP-17: the short first step and the opt-in "Remember my key on this device". Nothing here talks to a real provider.

let sub = 'user-one';
vi.mock('@/auth/keycloak', async (orig) => ({ ...(await orig<typeof import('../src/auth/keycloak')>()), getUserInfo: () => (sub ? { id: sub, email: '', name: '', preferredUsername: '' } : null) }));

const KEY = 'YOUR_KEY_HERE_remember_0001';
const KEY_2 = 'YOUR_KEY_HERE_remember_0002';
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const STORE_KEY = (s: string): string => `${AI_KEY_STORAGE_PREFIX}${s}`;
const ROUTE = outlineOf([stop('Tokyo', '2026-04-01', '2026-04-04')], 'Japan');
const root = resolve(__dirname, '../..');

function fill(over: { key?: string; prompt?: string } = {}): void {
  if (over.key !== undefined) byId<HTMLInputElement>('ai-key').value = over.key;
  byId<HTMLTextAreaElement>('ai-prompt').value = over.prompt ?? 'Food and temples';
}
async function submit(): Promise<void> {
  byId<HTMLFormElement>('ai-setup-form').requestSubmit();
  await flush();
}
/** Every string any storage holds, so "the key is nowhere" is one assertion. */
const everythingStored = (): string => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie]);

beforeEach(() => {
  sub = 'user-one';
  document.body.innerHTML = '<div class="container"></div>';
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  resetAiPlanner();
  __setPlannerDeps({});
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the build switch VITE_FEATURE_AI_REMEMBER', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['anything', true],
    ['false', false], ['FALSE', false], ['0', false], ['off', false], ['no', false], [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isAiRememberEnabled(flag)).toBe(expected);
  });

  it('is wired like the other switches: Dockerfile ARG and ENV, compose build arg, .env.example', () => {
    const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_AI_REMEMBER=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_AI_REMEMBER=${VITE_FEATURE_AI_REMEMBER}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_AI_REMEMBER: ${FEATURE_AI_REMEMBER:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_AI_REMEMBER=true$/m);
  });
});

describe('the remembered key store', () => {
  it('saves and loads one key per account, as plain JSON under the per-account prefix', () => {
    expect(rememberKey('a', 'openai', KEY)).toBe(true);
    expect(loadRememberedKey('a')).toEqual({ provider: 'openai', key: KEY });
    expect(loadRememberedKey('b')).toBeNull();
    expect(localStorage.getItem(STORE_KEY('a'))).toBe(JSON.stringify({ v: 1, provider: 'openai', key: KEY }));
    expect(Object.keys(localStorage)).toEqual([STORE_KEY('a')]);
  });

  it('forgets only this account\'s key', () => {
    rememberKey('a', 'gemini', KEY);
    rememberKey('b', 'gemini', KEY_2);
    forgetRememberedKey('a');
    expect(loadRememberedKey('a')).toBeNull();
    expect(loadRememberedKey('b')?.key).toBe(KEY_2);
  });

  it('drops an entry it cannot understand instead of keeping it', () => {
    for (const bad of ['not json', '{"v":2,"provider":"gemini","key":"x"}', '{"v":1,"provider":"nope","key":"x"}', '{"v":1,"provider":"gemini","key":""}', 'null']) {
      localStorage.setItem(STORE_KEY('a'), bad);
      expect(loadRememberedKey('a'), bad).toBeNull();
      expect(localStorage.getItem(STORE_KEY('a')), bad).toBeNull();
    }
  });

  it('refuses an empty account, an empty key and an unknown provider; answers false when the browser blocks storage', () => {
    expect(rememberKey('', 'gemini', KEY)).toBe(false);
    expect(rememberKey('a', 'gemini', '  ')).toBe(false);
    expect(rememberKey('a', 'nope' as never, KEY)).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(rememberKey('a', 'gemini', KEY)).toBe(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(loadRememberedKey('a')).toBeNull();
  });

  it('masks the key: never the whole of it, and a short one not at all', () => {
    const long = 'YOUR_KEY_HERE_0123456789';
    const shown = maskKey(long);
    expect(shown).toBe('••••6789');
    expect(shown).not.toContain(long.slice(0, 8));
    expect(maskKey('short-key')).toBe('••••');
  });

  it('guesses the provider from a public key prefix, and only then', () => {
    expect(detectProvider('AIzaYOUR_KEY_HERE')).toBe('gemini');
    expect(detectProvider('sk-or-YOUR_KEY_HERE')).toBe('openrouter');
    expect(detectProvider('sk-YOUR_KEY_HERE')).toBe('openai');
    expect(detectProvider('YOUR_KEY_HERE')).toBeNull();
  });
});

describe('what sign-out and account deletion do', () => {
  it('the prefix is registered with clientState, so clearUserStorage removes every account\'s remembered key', () => {
    expect(USER_STORAGE_PREFIXES).toContain(AI_KEY_STORAGE_PREFIX);
    rememberKey('a', 'gemini', KEY);
    rememberKey('b', 'openai', KEY_2);
    localStorage.setItem('travelmap.theme', 'dark');
    expect(clearUserStorage()).toBe(2);
    expect(Object.keys(localStorage)).toEqual(['travelmap.theme']);
  });

  it('logout and accountDeleted both go through it (and logout also drops the key held in memory)', () => {
    const src = readFileSync(resolve(root, 'frontend/src/auth/keycloak.ts'), 'utf8');
    const logout = src.slice(src.indexOf('export async function logout('), src.indexOf('export async function getToken'));
    expect(logout).toContain('clearAiKey()');
    expect(logout).toContain('clearUserStorage()');
    const deleted = src.slice(src.indexOf('export function accountDeleted('), src.indexOf('export async function logout'));
    expect(deleted).toContain('clearUserStorage()');
  });

  it('the saved trip (WP-10) and the change queue (WP-11) never touch the key or its store', () => {
    const files = (dir: string): string[] => readdirSync(resolve(root, dir)).map((f) => resolve(root, dir, f)).filter((f) => f.endsWith('.ts'));
    for (const f of [...files('frontend/src/modules/offlineTrip'), ...files('frontend/src/modules/changeQueue')]) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/rememberedKey|keyStore|aiKey|AI_KEY_STORAGE_PREFIX/);
    }
  });
});

describe('the short first step (switch on, signed in)', () => {
  it('asks the trip question first; the connection row follows it, closed, and More options holds the rest', () => {
    openAiPlanner();
    const more = byId('ai-more');
    expect(more.hasAttribute('open')).toBe(false);
    for (const id of ['ai-key', 'ai-provider', 'ai-remember', 'ai-prompt']) expect(more.contains(byId(id)), id).toBe(false);
    for (const id of ['ai-start', 'ai-days', 'ai-model', 'ai-load-models', 'ai-test-connection']) expect(more.contains(byId(id)), id).toBe(true);
    expect(more.querySelector('input[name="ai-pace"]')).not.toBeNull();
    expect(byId<HTMLInputElement>('ai-key').type).toBe('password');
    // Order on the first screen: the trip, then the connection row, then the honesty notice, then the rest.
    const order = ['ai-prompt', 'ai-connection', 'ai-privacy', 'ai-more', 'ai-generate'].map((id) => byId(id));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `${i}`).toBeTruthy();
    const connection = byId('ai-connection');
    expect(connection.hasAttribute('open')).toBe(false);
    for (const id of ['ai-key', 'ai-provider', 'ai-remember']) expect(connection.contains(byId(id)), id).toBe(true);
    expect(connection.contains(byId('ai-privacy'))).toBe(false);
    // Day chips, the prompt and the two primary actions stay.
    expect(document.querySelectorAll('input[name="ai-days-chip"]')).toHaveLength(5);
    expect(byId('ai-generate').textContent).toBe('Plan my trip');
    expect(byId('ai-express').textContent).toBe('Surprise me');
  });

  it('starts 30 days from today, says so in words, and keeps the field under More options', () => {
    openAiPlanner();
    const start = byId<HTMLInputElement>('ai-start').value;
    const expected = new Date();
    expected.setUTCDate(expected.getUTCDate() + 30);
    expect(start).toBe(expected.toISOString().slice(0, 10));
    expect(byId('ai-start-note').textContent).toMatch(/^First day: .+\. Change it under More options\.$/);
    byId<HTMLInputElement>('ai-start').value = '';
    byId('ai-start').dispatchEvent(new Event('input'));
    expect(byId('ai-start-note').textContent).toBe('No first day yet. Choose it under More options.');
  });

  it('says plainly what leaves the device, with the provider named, and follows the picker', () => {
    openAiPlanner();
    const first = AI_PROVIDERS[0]!.label;
    expect(byId('ai-privacy').textContent).toContain(`Your trip details and preferences go to ${first}. Your key goes only to ${first}, never to TravelMap.`);
    byId<HTMLSelectElement>('ai-provider').value = 'openai';
    byId('ai-provider').dispatchEvent(new Event('change'));
    expect(byId('ai-privacy').textContent).toContain('go to OpenAI. Your key goes only to OpenAI');
    expect(document.body.textContent).not.toMatch(/zero-knowledge|encrypted on your device|unlimited/i);
  });

  it('offers the opt-in as an unticked, labelled checkbox that says where the key goes and who could read it', () => {
    openAiPlanner();
    const box = byId<HTMLInputElement>('ai-remember');
    expect(box.type).toBe('checkbox');
    expect(box.checked).toBe(false);
    expect(document.querySelector('label[for="ai-remember"]')!.textContent).toBe('Remember my key on this device');
    const hint = byId('ai-remember-hint').textContent!;
    expect(hint).toMatch(/this browser on this device only, never on TravelMap/);
    expect(hint).toMatch(/any script running on this page/);
    expect(hint).toMatch(/Signing out removes it/);
    expect(box.getAttribute('aria-describedby')).toBe('ai-remember-hint');
  });

  it('offers no checkbox without an account (there would be nothing to file the key under)', () => {
    sub = '';
    openAiPlanner();
    expect(document.getElementById('ai-remember')).toBeNull();
    expect(byId('ai-key')).not.toBeNull();
  });

  it('switches the provider when the pasted key shows whose it is, and says so', () => {
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = 'sk-or-YOUR_KEY_HERE';
    byId('ai-key').dispatchEvent(new Event('input'));
    expect(byId<HTMLSelectElement>('ai-provider').value).toBe('openrouter');
    expect(byId('ai-key-status').textContent).toContain('looks like a OpenRouter key');
  });

  it('the connection row says its state in words, with the provider named', () => {
    openAiPlanner();
    expect(byId('ai-connection-state').textContent).toBe('not set up yet. Add your API key to plan.');
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-key').dispatchEvent(new Event('input'));
    expect(byId('ai-connection-state').textContent).toBe(`${AI_PROVIDERS[0]!.label}, key ready in this tab only.`);
    expect(byId('ai-connection').textContent).not.toContain(KEY);
  });

  it('a saved key shows as saved on this device in the closed row, and Forget key opens it again', () => {
    rememberKey('user-one', 'openai', KEY);
    openAiPlanner();
    expect(byId('ai-connection').hasAttribute('open')).toBe(false);
    expect(byId('ai-connection-state').textContent).toBe('OpenAI, key saved on this device.');
    byId('ai-forget-key').click();
    expect(byId('ai-connection').hasAttribute('open')).toBe(true);
    expect(byId('ai-connection-state').textContent).toBe('not set up yet. Add your API key to plan.');
  });

  it('a missing key is a field error that names the provider and opens the connection row, not More options', async () => {
    openAiPlanner();
    fill({ key: '' });
    await submit();
    expect(byId('ai-key-error').textContent).toBe(`Paste your API key. It goes only to ${AI_PROVIDERS[0]!.label}.`);
    expect(byId('ai-connection').hasAttribute('open')).toBe(true);
    expect(byId('ai-more').hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(byId('ai-key'));
  });

  it('an error inside More options (no first day) opens it', async () => {
    openAiPlanner();
    fill({ key: KEY });
    byId<HTMLInputElement>('ai-start').value = '';
    await submit();
    expect(byId('ai-more').hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(byId('ai-start'));
  });
});

describe('without opting in', () => {
  it('the key is in no storage, no URL and no request body; the key is gone when the dialog is reset', async () => {
    const r = router({ route: () => streamOf(ROUTE) });
    __setPlannerDeps({ fetchImpl: r.fetch, retryDelaysMs: [] });
    openAiPlanner();
    fill({ key: KEY });
    byId<HTMLButtonElement>('ai-express').click();
    await flush();
    expect(r.of('route')).toHaveLength(1);
    expect(r.of('route')[0]!.headers['x-goog-api-key']).toBe(KEY);
    expect(r.of('route')[0]!.url).not.toContain(KEY);
    expect(r.of('route')[0]!.body).not.toContain(KEY);
    expect(everythingStored()).not.toContain(KEY);
    expect(localStorage.length).toBe(0);
    resetAiPlanner();
    expect(getAiKey()).toBe('');
  });
});

describe('opting in', () => {
  async function remember(): Promise<ReturnType<typeof router>> {
    const r = router({ route: () => streamOf(ROUTE) });
    __setPlannerDeps({ fetchImpl: r.fetch, retryDelaysMs: [] });
    openAiPlanner();
    fill({ key: KEY });
    byId<HTMLInputElement>('ai-remember').checked = true;
    byId<HTMLButtonElement>('ai-express').click();
    await flush();
    return r;
  }

  it('saves the key for this account only, shows it masked, and says it was saved', async () => {
    await remember();
    expect(loadRememberedKey('user-one')).toEqual({ provider: 'gemini', key: KEY });
    expect(Object.keys(localStorage)).toEqual([STORE_KEY('user-one')]);
    expect(sessionStorage.length).toBe(0);
    expect(byId('ai-key-saved').hidden).toBe(false);
    expect(byId('ai-key-entry').hidden).toBe(true);
    const shown = byId('ai-key-saved-text').textContent!;
    expect(shown).toContain(`Using the key saved on this device for ${AI_PROVIDERS[0]!.label} (`);
    expect(shown).not.toContain(KEY);
    expect(byId('ai-key-status').textContent).toBe('Key saved on this device.');
  });

  it('the next time: no key to type, the request carries the saved key to the provider only', async () => {
    rememberKey('user-one', 'openai', KEY);
    const calls: Array<{ url: string; auth: string; body: string }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: String((init?.headers as Record<string, string>)['Authorization']), body: String(init?.body ?? '') });
      return streamOf(ROUTE);
    });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, retryDelaysMs: [] });
    openAiPlanner();
    expect(byId('ai-key-entry').hidden).toBe(true);
    expect(byId<HTMLSelectElement>('ai-provider').value).toBe('openai');
    expect(byId('ai-privacy').textContent).toContain('go to OpenAI');
    expect(byId('ai-key-saved-hint').textContent).toContain('Forget key deletes the key saved in this browser');
    byId<HTMLTextAreaElement>('ai-prompt').value = 'Food and temples';
    await submit();
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.url.startsWith(providerById('openai')!.origin)).toBe(true);
      expect(c.url).not.toContain(KEY);
      expect(c.body).not.toContain(KEY);
      expect(c.auth).toBe(`Bearer ${KEY}`);
    }
    expect(everythingStored()).toContain(KEY); // only the opt-in entry, nowhere else
    expect(Object.keys(localStorage)).toEqual([STORE_KEY('user-one')]);
  });

  it('another account on the same browser does not get it', () => {
    rememberKey('user-one', 'gemini', KEY);
    sub = 'user-two';
    openAiPlanner();
    expect(byId('ai-key-entry').hidden).toBe(false);
    expect(byId<HTMLInputElement>('ai-key').value).toBe('');
    expect(getAiKey()).toBe('');
  });

  it('Forget key deletes the saved key and the one in memory, brings the entry back and puts the cursor in it', () => {
    rememberKey('user-one', 'gemini', KEY);
    openAiPlanner();
    expect(getAiKey()).toBe(KEY);
    expect(byId('ai-forget-key').textContent).toBe('Forget key');
    byId('ai-forget-key').click();
    expect(loadRememberedKey('user-one')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(getAiKey()).toBe('');
    expect(byId<HTMLInputElement>('ai-key').value).toBe('');
    expect(byId('ai-key-entry').hidden).toBe(false);
    expect(byId('ai-key-saved').hidden).toBe(true);
    expect(byId('ai-key-status').textContent).toBe('Key forgotten. It is no longer saved on this device.');
    expect(document.activeElement).toBe(byId('ai-key'));
    expect(byId<HTMLInputElement>('ai-remember').checked).toBe(false);
  });

  it('when the browser blocks storage the key is used for this tab only and the person is told', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const r = await remember();
    expect(r.of('route')).toHaveLength(1);
    expect(byId('ai-key-status').textContent).toBe('This browser would not save the key, so it is used in this tab only.');
    expect(byId('ai-key-entry').hidden).toBe(false);
  });

  it('never logs the key', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    await remember();
    byId('ai-forget-key').click();
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map(String))));
    expect(logged).not.toContain(KEY);
  });
});

describe('when the provider says no', () => {
  it('a key it refuses: plain words, no key in them (even when the provider echoes it), and a way to replace the saved one', async () => {
    rememberKey('user-one', 'gemini', KEY);
    const r = router({ route: () => errorOf(401, `API key not valid: ${KEY}`) });
    __setPlannerDeps({ fetchImpl: r.fetch, retryDelaysMs: [] });
    openAiPlanner();
    byId<HTMLTextAreaElement>('ai-prompt').value = 'Food and temples';
    byId<HTMLButtonElement>('ai-express').click();
    await untilPane('error');
    expect(visiblePane()).toBe('error');
    const shown = document.body.textContent!;
    expect(shown).not.toContain(KEY);
    expect(byId('ai-error-hint').textContent).toContain('wrong, expired or revoked');
    expect(byId('ai-back').textContent).toBe('Back to request');
    expect(byId('ai-error-key').hidden).toBe(false);
    byId('ai-error-key').click();
    await flush();
    expect(visiblePane()).toBe('setup');
    expect(loadRememberedKey('user-one')).toBeNull();
    expect(byId('ai-key-entry').hidden).toBe(false);
    expect(byId('ai-key-status').textContent).toBe('The saved key was removed from this device. Paste a new one.');
  });

  it('rate limited: the provider\'s wait, the account note and a way back; the saved key stays', async () => {
    rememberKey('user-one', 'gemini', KEY);
    const r = router({ route: () => errorOf(429, 'Quota exceeded', { 'retry-after': '30' }) });
    __setPlannerDeps({ fetchImpl: r.fetch, retryDelaysMs: [] });
    openAiPlanner();
    byId<HTMLTextAreaElement>('ai-prompt').value = 'Food and temples';
    byId<HTMLButtonElement>('ai-express').click();
    await untilPane('error');
    expect(byId('ai-error-title').textContent).toContain('is limiting your requests');
    expect(byId('ai-error-hint').textContent).toContain('30 seconds');
    expect(byId('ai-error-key').hidden).toBe(true);
    expect(loadRememberedKey('user-one')?.key).toBe(KEY);
  });

  it('offline: says so, says nothing was sent, and keeps the key', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const text = describeError(new AiProviderError('network', 'Failed to fetch'), AI_PROVIDERS[0]!);
    expect(text.title).toBe('You are offline');
    expect(text.hint).toBe(`Nothing was sent to ${AI_PROVIDERS[0]!.label} and nothing was saved. Reconnect and try again.`);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    expect(describeError(new AiProviderError('network', 'Failed to fetch'), AI_PROVIDERS[0]!).title).toBe('Could not reach the provider');
  });
});

describe('with the switch off (the dialog as it was)', () => {
  beforeEach(() => vi.stubEnv('VITE_FEATURE_AI_REMEMBER', 'false'));

  it('has the provider, key, model and dates in the one open fold, no checkbox, no Forget key, no default date', () => {
    openAiPlanner();
    const more = byId('ai-more');
    expect(more.hasAttribute('open')).toBe(true);
    for (const id of ['ai-provider', 'ai-key', 'ai-model', 'ai-start', 'ai-days']) expect(more.contains(byId(id)), id).toBe(true);
    expect(more.querySelector('summary')!.textContent).toBe('AI provider, key and dates');
    expect(more.querySelector('.ai-privacy')!.textContent).toContain("Your key stays in this tab's memory");
    expect(document.getElementById('ai-remember')).toBeNull();
    expect(document.getElementById('ai-forget-key')).toBeNull();
    expect(document.getElementById('ai-error-key')!.hidden).toBe(true);
    expect(byId<HTMLInputElement>('ai-start').value).toBe('');
    expect(document.querySelector('.ai-modal')!.classList.contains('ai-mobile')).toBe(false);
  });

  it('writes nothing to storage and does not use a key an earlier build remembered: it deletes it', async () => {
    rememberKey('user-one', 'gemini', KEY_2);
    const r = router({ route: () => streamOf(ROUTE) });
    __setPlannerDeps({ fetchImpl: r.fetch, retryDelaysMs: [] });
    openAiPlanner();
    expect(localStorage.length).toBe(0);
    expect(byId<HTMLInputElement>('ai-key').value).toBe('');
    fill({ key: KEY });
    byId<HTMLInputElement>('ai-start').value = '2026-04-01';
    byId<HTMLButtonElement>('ai-express').click();
    await flush();
    expect(r.of('route')).toHaveLength(1);
    expect(everythingStored()).not.toContain(KEY);
    expect(localStorage.length).toBe(0);
  });

  it('keeps the earlier wording of an auth failure and of a network failure', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(describeError(new AiProviderError('network', 'x'), AI_PROVIDERS[0]!).title).toBe('Could not reach the provider');
    expect(describeError(new AiProviderError('auth', 'x'), AI_PROVIDERS[0]!).hint).toBe('Check that the key is complete and active, and that the model name exists for your account.');
  });

  it('still shows the old key error, which opens the fold', async () => {
    openAiPlanner();
    byId<HTMLDetailsElement>('ai-more').open = false;
    fill({ key: '' });
    await submit();
    expect(byId('ai-key-error').textContent).toBe('Paste your API key. It is used only for this request.');
    expect(byId('ai-more').hasAttribute('open')).toBe(true);
  });
});
