import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { LOGIN_DIR } from './fixtures/idp-theme/theme-dir.cjs';
const { POSTED_TTL_MS, canSignal, createPostedAssertion, signalIfRejected, signalUnknownCredential } = require(`${LOGIN_DIR}/resources/js/passkey-signal.js`); // eslint-disable-line @typescript-eslint/no-require-imports

/**
 * WebAuthn Signal API, the narrow use the theme makes of it (docs/design/PASSKEY-SIGNAL.md):
 * when the server says it does not know the passkey this tab just posted, call
 * PublicKeyCredential.signalUnknownCredential. Unit tests with stubs, then the real script on the
 * captured error / username pages with a stubbed PublicKeyCredential.
 *
 *   cd tests && SKIP_REAL_AUTH=1 PW_NO_WEBSERVER=1 npx playwright test e2e/idp-passkey-signal-unit --project=chromium
 */

const ID = 'Y3JlZGVudGlhbC1pZA';

function fakeStorage(fail: Partial<Record<'getItem' | 'setItem' | 'removeItem', Error>> = {}) {
  const map = new Map<string, string>();
  return {
    map,
    getItem(k: string) {
      if (fail.getItem) throw fail.getItem;
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      if (fail.setItem) throw fail.setItem;
      map.set(k, v);
    },
    removeItem(k: string) {
      if (fail.removeItem) throw fail.removeItem;
      map.delete(k);
    },
  };
}

test.describe('signalUnknownCredential wrapper', () => {
  test('calls the browser API with rpId and credentialId, fire and forget', () => {
    const calls: unknown[] = [];
    const ctor = { signalUnknownCredential: (arg: unknown) => (calls.push(arg), Promise.resolve()) };
    expect(signalUnknownCredential({ PublicKeyCredential: ctor, rpId: 'idp.example.com', credentialId: ID })).toBe(true);
    expect(calls).toEqual([{ rpId: 'idp.example.com', credentialId: ID }]);
  });

  test('is NOT called when the Signal API is absent (Firefox, older Chrome, Safari builds without it)', () => {
    expect(canSignal(undefined)).toBe(false);
    expect(canSignal({})).toBe(false);
    expect(canSignal({ signalUnknownCredential: 'nope' })).toBe(false);
    expect(signalUnknownCredential({ PublicKeyCredential: {}, rpId: 'a.example', credentialId: ID })).toBe(false);
    expect(signalUnknownCredential({ PublicKeyCredential: undefined, rpId: 'a.example', credentialId: ID })).toBe(false);
  });

  test('a synchronous throw is swallowed', () => {
    const ctor = {
      signalUnknownCredential: () => {
        throw new TypeError('SecurityError: rpId');
      },
    };
    expect(() => signalUnknownCredential({ PublicKeyCredential: ctor, rpId: 'a.example', credentialId: ID })).not.toThrow();
    expect(signalUnknownCredential({ PublicKeyCredential: ctor, rpId: 'a.example', credentialId: ID })).toBe(false);
  });

  test('a rejected promise is swallowed (no unhandled rejection)', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      const ctor = { signalUnknownCredential: () => Promise.reject(new DOMException('no', 'NotAllowedError')) };
      expect(signalUnknownCredential({ PublicKeyCredential: ctor, rpId: 'a.example', credentialId: ID })).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('never signals with a bad id or rpId (not base64url, empty, scheme or path in the rpId)', () => {
    const calls: unknown[] = [];
    const ctor = { signalUnknownCredential: (a: unknown) => calls.push(a) };
    for (const credentialId of ['', 'has space', 'a+b/c=', '<script>', 'x'.repeat(1400)]) {
      expect(signalUnknownCredential({ PublicKeyCredential: ctor, rpId: 'a.example', credentialId })).toBe(false);
    }
    for (const rpId of ['', 'https://a.example', 'a.example/path', 'a b']) {
      expect(signalUnknownCredential({ PublicKeyCredential: ctor, rpId, credentialId: ID })).toBe(false);
    }
    expect(calls).toEqual([]);
  });
});

test.describe('the posted assertion (sessionStorage)', () => {
  test('remembers id and rpId, reads them back, clears', () => {
    const s = fakeStorage();
    const posted = createPostedAssertion(s as unknown as Storage, () => 1000);
    expect(posted.remember(ID, 'idp.example.com')).toBe(true);
    expect(posted.read()).toEqual({ id: ID, rpId: 'idp.example.com' });
    posted.clear();
    expect(posted.read()).toBeNull();
  });

  test('an invalid id is not stored; an invalid rpId is dropped', () => {
    const posted = createPostedAssertion(fakeStorage() as unknown as Storage);
    expect(posted.remember('not base64url!', 'a.example')).toBe(false);
    posted.remember(ID, 'https://evil.example/');
    expect(posted.read()).toEqual({ id: ID, rpId: undefined });
  });

  test('expires after a few minutes and rejects a clock from the future; stale values are removed', () => {
    const s = fakeStorage();
    let now = 10_000;
    const posted = createPostedAssertion(s as unknown as Storage, () => now);
    posted.remember(ID);
    now += POSTED_TTL_MS;
    expect(posted.read()).toEqual({ id: ID, rpId: undefined });
    now += 1;
    expect(posted.read()).toBeNull();
    expect(s.map.size).toBe(0);
    now = 10_000;
    posted.remember(ID);
    now = 5_000;
    expect(posted.read()).toBeNull();
  });

  test('corrupt JSON, extra junk and throwing or missing storage never throw', () => {
    const s = fakeStorage();
    const posted = createPostedAssertion(s as unknown as Storage);
    s.map.set(posted.key, '{not json');
    expect(posted.read()).toBeNull();
    s.map.set(posted.key, JSON.stringify({ id: 42, t: Date.now() }));
    expect(posted.read()).toBeNull();
    const boom = createPostedAssertion(fakeStorage({ getItem: new Error('x'), setItem: new Error('x'), removeItem: new Error('x') }) as unknown as Storage);
    expect(boom.remember(ID)).toBe(false);
    expect(boom.read()).toBeNull();
    expect(() => boom.clear()).not.toThrow();
    const none = createPostedAssertion(null);
    expect(none.remember(ID)).toBe(false);
    expect(none.read()).toBeNull();
  });
});

test.describe('signalIfRejected', () => {
  const setup = (unknown: boolean, rpId?: string, withApi = true) => {
    const calls: unknown[] = [];
    const posted = createPostedAssertion(fakeStorage() as unknown as Storage);
    posted.remember(ID, rpId);
    const ctor = withApi ? { signalUnknownCredential: (a: unknown) => (calls.push(a), Promise.resolve()) } : {};
    return { calls, posted, run: () => signalIfRejected({ unknown, posted, PublicKeyCredential: ctor, hostname: 'host.example' }) };
  };

  test('only when the page says the server does not know the passkey', () => {
    const s = setup(false);
    expect(s.run()).toBe(false);
    expect(s.calls).toEqual([]);
    expect(s.posted.read()).not.toBeNull(); // untouched: not this page's business
  });

  test('uses the rpId of the request, else the host, and only once per post', () => {
    const a = setup(true, 'rp.example');
    expect(a.run()).toBe(true);
    expect(a.calls).toEqual([{ rpId: 'rp.example', credentialId: ID }]);
    expect(a.run()).toBe(false); // reload of the error page: nothing posted any more
    expect(a.calls).toHaveLength(1);
    const b = setup(true);
    b.run();
    expect(b.calls).toEqual([{ rpId: 'host.example', credentialId: ID }]);
  });

  test('no posted assertion (error page opened another way): nothing is signalled', () => {
    const calls: unknown[] = [];
    const posted = createPostedAssertion(fakeStorage() as unknown as Storage);
    const ctor = { signalUnknownCredential: (a: unknown) => calls.push(a) };
    expect(signalIfRejected({ unknown: true, posted, PublicKeyCredential: ctor, hostname: 'h.example' })).toBe(false);
    expect(calls).toEqual([]);
  });

  test('without the API the post is still consumed and nothing throws', () => {
    const s = setup(true, undefined, false);
    expect(s.run()).toBe(false);
    expect(s.posted.read()).toBeNull();
  });
});

// ---- the real script on the captured pages ---------------------------------------------------

const ROOT = path.resolve(__dirname, '../..');
const THEME = path.join(LOGIN_DIR, 'resources');
const SNAPSHOTS = path.join(__dirname, 'fixtures/idp-theme');
const ORIGIN = 'http://idp.test';
const TYPES: Record<string, string> = { '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html', '.js': 'text/javascript' };

type Api = 'present' | 'absent' | 'throws';

async function openPage(page: Page, file: string, { unknown, posted, api }: { unknown: boolean; posted: boolean; api: Api }) {
  await page.addInitScript(
    ({ posted, api }) => {
      const w = window as unknown as Record<string, unknown>;
      const signals: unknown[] = [];
      w['__signals'] = signals;
      const PKC = function () {} as unknown as Record<string, unknown>;
      if (api === 'present') PKC['signalUnknownCredential'] = (a: unknown) => (signals.push(a), Promise.resolve());
      if (api === 'throws') PKC['signalUnknownCredential'] = (a: unknown) => (signals.push(a), Promise.reject(new DOMException('x', 'NotAllowedError')));
      w['PublicKeyCredential'] = PKC;
      if (posted) sessionStorage.setItem('jp.passkey.posted', JSON.stringify({ id: 'Y3JlZGVudGlhbC1pZA', t: Date.now(), rp: 'localhost' }));
    },
    { posted, api },
  );
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const file2 = url.pathname.startsWith('/resources/login/japan-trip/')
      ? path.join(THEME, url.pathname.replace('/resources/login/japan-trip/', ''))
      : path.join(SNAPSHOTS, url.pathname.slice(1));
    if (!fs.existsSync(file2) || !fs.statSync(file2).isFile()) return route.fulfill({ status: 404, body: 'not found' });
    let body: string | Buffer = fs.readFileSync(file2);
    if (file2.endsWith(file)) {
      body = body.toString('utf8').replace(/data-unknown-credential="false"/, `data-unknown-credential="${unknown}"`);
    }
    return route.fulfill({ body, contentType: TYPES[path.extname(file2)] ?? 'text/plain' });
  });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.goto(`${ORIGIN}/${file}`);
  await page.addScriptTag({ type: 'module', url: '/resources/login/japan-trip/js/passkey-first.js' });
}

/** Let pending promise callbacks and timers of the page run (so "nothing happened" is a fact, not a hope). */
const drain = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
const signals = (page: Page) => page.evaluate(() => (window as unknown as { __signals: unknown[] }).__signals);
const postedLeft = (page: Page) => page.evaluate(() => sessionStorage.getItem('jp.passkey.posted'));

test.describe('rendered pages (stubbed PublicKeyCredential)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const file of ['webauthn-error-login.html', 'username.html']) {
    test(`${file}: the server does not know the passkey -> one signalUnknownCredential with the posted id`, async ({ page }) => {
      await openPage(page, file, { unknown: true, posted: true, api: 'present' });
      await expect.poll(() => signals(page)).toEqual([{ rpId: 'localhost', credentialId: 'Y3JlZGVudGlhbC1pZA' }]);
      expect(await postedLeft(page)).toBeNull();
    });

    test(`${file}: any other failure (flag false) signals nothing`, async ({ page }) => {
      await openPage(page, file, { unknown: false, posted: true, api: 'present' });
      await drain(page);
      expect(await signals(page)).toEqual([]);
      expect(await postedLeft(page)).not.toBeNull();
    });

    test(`${file}: no Signal API in the browser -> nothing breaks, page stays usable`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openPage(page, file, { unknown: true, posted: true, api: 'absent' });
      await drain(page);
      expect(errors).toEqual([]);
      await expect(page.locator('main')).toBeVisible();
    });

    test(`${file}: a signal that rejects is swallowed`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openPage(page, file, { unknown: true, posted: true, api: 'throws' });
      await expect.poll(async () => (await signals(page)).length).toBe(1);
      await drain(page);
      expect(errors).toEqual([]);
    });

    test(`${file}: nothing was posted by this tab -> nothing is signalled`, async ({ page }) => {
      await openPage(page, file, { unknown: true, posted: false, api: 'present' });
      await drain(page);
      expect(await signals(page)).toEqual([]);
    });
  }

  test('posting a passkey answer stores the id for the next page', async ({ page }) => {
    await openPage(page, 'username.html', { unknown: false, posted: false, api: 'present' });
    await page.evaluate(() => {
      (document.getElementById('credentialId') as HTMLInputElement).value = 'Y3JlZGVudGlhbC1pZA';
      document.addEventListener('submit', (e) => e.preventDefault(), true);
      (document.getElementById('webauth') as HTMLFormElement).requestSubmit();
    });
    const stored = JSON.parse((await postedLeft(page)) ?? 'null');
    expect(stored).toMatchObject({ id: 'Y3JlZGVudGlhbC1pZA', rp: 'localhost' });
  });
});
