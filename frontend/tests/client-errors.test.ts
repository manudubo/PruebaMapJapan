import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MAX_MESSAGE,
  MAX_PER_PAGE_LOAD,
  MAX_STACK,
  OPT_OUT_KEY,
  __resetClientErrorReporterForTests,
  createReporter,
  installClientErrorReporter,
  isNavigationAbortedImport,
  isOptedOut,
  pagePath,
  reportingEndpoint,
  sendReport,
  signatureOf,
  stripUrlTails,
} from '@/modules/clientErrors';
import { buildCsp } from '../build/cspPlugin';

const ENDPOINT = 'https://box.ts.net/api/client-errors';

function reporter(over: Partial<Parameters<typeof createReporter>[0]> = {}) {
  const send = vi.fn();
  const r = createReporter({ endpoint: ENDPOINT, online: () => true, optedOut: () => false, path: () => '/dashboard.html', send, ...over });
  return { r, send };
}
const sentBodies = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map((c) => JSON.parse(c[1] as string) as Record<string, unknown>);

describe('reportingEndpoint', () => {
  it('is the API base plus /client-errors; a root-relative base resolves against the page origin', () => {
    expect(reportingEndpoint('https://box.ts.net/api')).toBe(ENDPOINT);
    expect(reportingEndpoint('https://box.ts.net/api/')).toBe(ENDPOINT);
    expect(reportingEndpoint('/api')).toBe(`${window.location.origin}/api/client-errors`);
  });
  it('is null with no backend (demo-only build) and in development', () => {
    expect(reportingEndpoint(undefined)).toBeNull();
    expect(reportingEndpoint('')).toBeNull();
    expect(reportingEndpoint('   ')).toBeNull();
    expect(reportingEndpoint('https://box.ts.net/api', true)).toBeNull();
  });
});

describe('isOptedOut', () => {
  const win = (nav: Record<string, unknown>, stored: string | null | 'throws') =>
    ({
      navigator: nav,
      localStorage: {
        getItem: () => {
          if (stored === 'throws') throw new Error('blocked');
          return stored;
        },
      },
    }) as unknown as Window;

  it('honours Do Not Track, Global Privacy Control and the local switch', () => {
    expect(isOptedOut(win({ doNotTrack: '1' }, null))).toBe(true);
    expect(isOptedOut(win({ globalPrivacyControl: true }, null))).toBe(true);
    expect(isOptedOut(win({}, 'off'))).toBe(true);
    expect(isOptedOut(win({ doNotTrack: '0' }, null))).toBe(false);
    expect(isOptedOut(win({}, 'on'))).toBe(false);
  });
  it('blocked storage does not break it', () => {
    expect(isOptedOut(win({}, 'throws'))).toBe(false);
    expect(isOptedOut(win({ doNotTrack: '1' }, 'throws'))).toBe(true);
  });
  it('the local switch has a stable name (documented for visitors)', () => {
    expect(OPT_OUT_KEY).toBe('travelmap.errorReports');
  });
});

describe('createReporter: what is sent', () => {
  it('kind, message, stack and path, and nothing else', () => {
    const { r, send } = reporter();
    expect(r.report('error', 'x is not a function', 'TypeError\n    at f (https://a.example/a.js:1:2)')).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toBe(ENDPOINT);
    expect(sentBodies(send)[0]).toEqual({
      kind: 'error',
      message: 'x is not a function',
      path: '/dashboard.html',
      stack: 'TypeError\n    at f (https://a.example/a.js:1:2)',
    });
  });

  it('no stack key when there is no stack', () => {
    const { r, send } = reporter();
    r.report('unhandledrejection', 'nope');
    expect(Object.keys(sentBodies(send)[0]!).sort()).toEqual(['kind', 'message', 'path']);
  });

  it('URL queries and fragments never leave the page; line and column stay', () => {
    const { r, send } = reporter();
    r.report('error', 'load https://api.example/x?code=OIDC#frag failed', 'Error\n    at a (https://app.example/m.js?v=9:3:4)');
    const body = sentBodies(send)[0]!;
    expect(JSON.stringify(body)).not.toMatch(/OIDC|frag|v=9/);
    expect(body['message']).toBe('load https://api.example/x failed');
    expect(body['stack']).toContain('(https://app.example/m.js:3:4)');
  });

  it('message and stack are clipped', () => {
    const { r, send } = reporter();
    r.report('error', 'm'.repeat(5000), 'frame\n'.repeat(2000));
    const body = sentBodies(send)[0]!;
    expect((body['message'] as string).length).toBeLessThanOrEqual(MAX_MESSAGE);
    expect((body['stack'] as string).length).toBeLessThanOrEqual(MAX_STACK);
  });

  it('an empty message still reports something', () => {
    const { r, send } = reporter();
    r.report('error', '');
    expect(sentBodies(send)[0]!['message']).toBe('unknown error');
  });
});

describe('createReporter: good citizen rules', () => {
  it('sends the same error once (kind + message + first frame)', () => {
    const { r, send } = reporter();
    const stack = 'E\n    at f (https://a.example/a.js:1:2)\n    at g (x:1:1)';
    expect(r.report('error', 'boom', stack)).toBe(true);
    expect(r.report('error', 'boom', stack)).toBe(false);
    expect(r.report('error', 'boom', `${stack}\n    at h (y:2:2)`)).toBe(false); // same first frame
    expect(r.report('error', 'boom', 'E\n    at other (https://a.example/a.js:9:9)')).toBe(true);
    expect(r.report('unhandledrejection', 'boom', stack)).toBe(true); // another kind
    expect(send).toHaveBeenCalledTimes(3);
  });

  it(`caps at ${MAX_PER_PAGE_LOAD} reports per page load`, () => {
    const { r, send } = reporter();
    for (let i = 0; i < 50; i++) r.report('error', `distinct error ${i}`);
    expect(send).toHaveBeenCalledTimes(MAX_PER_PAGE_LOAD);
  });

  it('a duplicate does not use up the cap', () => {
    const { r, send } = reporter({ max: 2 });
    r.report('error', 'a');
    r.report('error', 'a');
    r.report('error', 'a');
    r.report('error', 'b');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never while offline, and the error is not remembered as sent', () => {
    let online = false;
    const { r, send } = reporter({ online: () => online });
    expect(r.report('error', 'boom')).toBe(false);
    expect(send).not.toHaveBeenCalled();
    online = true;
    expect(r.report('error', 'boom')).toBe(true);
  });

  it('nothing when opted out, and nothing with no endpoint', () => {
    expect(reporter({ optedOut: () => true }).r.report('error', 'boom')).toBe(false);
    expect(reporter({ endpoint: null }).r.report('error', 'boom')).toBe(false);
  });

  it('an error raised while reporting is not reported (no loops), and report() never throws', () => {
    let inner: ((k: 'error', m: string) => boolean) | undefined;
    let nested: boolean | undefined;
    let first = true;
    const send = vi.fn(() => {
      if (!first) return;
      first = false;
      nested = inner?.('error', 'raised while sending');
      throw new Error('send blew up');
    });
    const { r } = reporter({ send });
    inner = (k, m) => r.report(k, m);
    expect(() => r.report('error', 'outer')).not.toThrow();
    expect(nested).toBe(false); // the nested error was not reported
    expect(send).toHaveBeenCalledTimes(1);
    expect(r.report('error', 'raised while sending')).toBe(true); // and not consumed either
  });
});

describe('signatureOf', () => {
  it('uses kind, message and the first frame', () => {
    expect(signatureOf({ kind: 'error', message: 'm', stack: 'E: m\n  at f (a:1:1)\n  at g (b:2:2)' })).toBe('error|m|at f (a:1:1)');
    expect(signatureOf({ kind: 'error', message: 'm' })).toBe('error|m|');
  });
});

describe('stripUrlTails / pagePath', () => {
  it('cuts query and fragment, keeps line and column', () => {
    expect(stripUrlTails('see https://x.example/a?b=1&c=2 end')).toBe('see https://x.example/a end');
    expect(stripUrlTails('at f (https://x.example/a.js?v=1:10:5)')).toBe('at f (https://x.example/a.js:10:5)');
  });
  it('the page path never has the search or the hash', () => {
    expect(pagePath({ pathname: '/trip.html' })).toBe('/trip.html');
    expect(pagePath({ pathname: 'weird' })).toBe('/');
    expect(pagePath({ pathname: `/${'a'.repeat(500)}` }).length).toBeLessThanOrEqual(200);
  });
});

describe('sendReport', () => {
  it('POSTs JSON without credentials, referrer or cache, and swallows every failure', async () => {
    const doFetch = vi.fn(async () => new Response(null, { status: 204 }));
    sendReport(ENDPOINT, '{"a":1}', doFetch as unknown as typeof fetch);
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}', keepalive: true, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' }); // no Authorization, no cookie header
    expect(() => sendReport(ENDPOINT, '{}', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).not.toThrow();
    expect(() => sendReport(ENDPOINT, '{}', (() => { throw new Error('sync'); }) as unknown as typeof fetch)).not.toThrow();
    await Promise.resolve();
  });
});

describe('installClientErrorReporter (window listeners)', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let uninstall: () => void = () => {};
  const install = () => {
    uninstall = installClientErrorReporter();
  };
  beforeEach(() => {
    __resetClientErrorReporterForTests();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_URL', 'https://box.ts.net/api');
    fetchSpy = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchSpy);
    window.localStorage.removeItem(OPT_OUT_KEY);
  });
  afterEach(() => {
    uninstall();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    __resetClientErrorReporterForTests();
  });

  const fire = (type: 'error' | 'unhandledrejection', init: Record<string, unknown>) => {
    const ev = new Event(type) as Event & Record<string, unknown>;
    Object.assign(ev, init);
    window.dispatchEvent(ev);
  };
  const bodies = () => fetchSpy.mock.calls.map((c) => JSON.parse((c as [string, RequestInit])[1].body as string) as Record<string, unknown>);

  it('reports an uncaught error and an unhandled rejection; installing twice adds no second listener', () => {
    install();
    installClientErrorReporter(); // the second call changes nothing
    fire('error', { message: 'Uncaught TypeError: x', filename: '', error: new TypeError('x') });
    fire('unhandledrejection', { reason: new Error('async boom') });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0]![0]).toBe(ENDPOINT);
    expect(bodies().map((b) => [b['kind'], b['message']])).toEqual([
      ['error', 'Uncaught TypeError: x'],
      ['unhandledrejection', 'async boom'],
    ]);
    expect(bodies()[0]!['path']).toBe(window.location.pathname);
  });

  it('sends nothing for opaque cross-origin script errors, foreign scripts or expected API failures', () => {
    install();
    fire('error', { message: 'Script error.', filename: '' });
    fire('error', { message: 'ext broke', filename: 'chrome-extension://abc/content.js' });
    fire('unhandledrejection', { reason: Object.assign(new Error('401'), { name: 'ApiError', status: 401 }) });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a non-Error rejection reports a generic message, never the value', () => {
    install();
    fire('unhandledrejection', { reason: { secret: 'token-abc', toString: () => 'token-abc' } });
    expect(bodies()[0]!['message']).toBe('non-error rejection');
    expect(JSON.stringify(bodies())).not.toContain('token-abc');
  });

  describe('dynamic imports aborted by a navigation', () => {
    const MESSAGES = [
      'Importing a module script failed.',
      'Failed to fetch dynamically imported module: https://x/assets/a.js',
      'error loading dynamically imported module: https://x/assets/a.js',
    ];
    const setVisibility = (state: 'visible' | 'hidden') =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    afterEach(() => setVisibility('visible'));

    it('is not reported once the page is hiding (pagehide)', () => {
      install();
      window.dispatchEvent(new Event('pagehide'));
      for (const m of MESSAGES) fire('unhandledrejection', { reason: new TypeError(m) });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('is not reported while the page is hidden', () => {
      install();
      setVisibility('hidden');
      fire('unhandledrejection', { reason: new TypeError(MESSAGES[0]) });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('is still reported when the page stays alive (a genuine load failure), after a short grace', () => {
      vi.useFakeTimers();
      try {
        install();
        for (const m of MESSAGES) fire('unhandledrejection', { reason: new TypeError(m) });
        expect(fetchSpy).not.toHaveBeenCalled(); // not at once: the navigation that caused it may be ending the page
        vi.advanceTimersByTime(1000);
        expect(bodies().map((b) => b['message'])).toEqual(MESSAGES);
      } finally {
        vi.useRealTimers();
      }
    });

    it('WebKit order: the import rejects BEFORE pagehide fires, and the page then goes away: nothing is reported', () => {
      vi.useFakeTimers();
      try {
        install();
        fire('unhandledrejection', { reason: new TypeError(MESSAGES[0]) });
        window.dispatchEvent(new Event('pagehide'));
        vi.advanceTimersByTime(5000);
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('is reported again after the page is restored from the back/forward cache', () => {
      vi.useFakeTimers();
      try {
        install();
        window.dispatchEvent(new Event('pagehide'));
        window.dispatchEvent(new Event('pageshow'));
        fire('unhandledrejection', { reason: new TypeError(MESSAGES[1]) });
        vi.advanceTimersByTime(1000);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('other rejections while hiding are still reported', () => {
      install();
      window.dispatchEvent(new Event('pagehide'));
      fire('unhandledrejection', { reason: new Error('async boom') });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('isNavigationAbortedImport needs both the message and a leaving page', () => {
      expect(isNavigationAbortedImport(new TypeError(MESSAGES[0]), true)).toBe(true);
      expect(isNavigationAbortedImport(new TypeError(MESSAGES[0]), false)).toBe(false);
      expect(isNavigationAbortedImport(new Error('boom'), true)).toBe(false);
      expect(isNavigationAbortedImport('Importing a module script failed.', true)).toBe(false);
    });
  });

  it('the opt-out switch stops reporting', () => {
    window.localStorage.setItem(OPT_OUT_KEY, 'off');
    install();
    fire('error', { message: 'boom', filename: '' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stays silent in development and in a build with no backend', () => {
    vi.stubEnv('DEV', true);
    install();
    fire('error', { message: 'boom', filename: '' });
    expect(fetchSpy).not.toHaveBeenCalled();
    uninstall();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_URL', '');
    install();
    fire('error', { message: 'boom', filename: '' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('CSP and service worker implications', () => {
  it('connect-src already allows the API origin the reporter posts to', () => {
    const csp = buildCsp({ apiUrl: 'https://box.ts.net/api', keycloakUrl: 'https://box.ts.net/auth', target: 'build' });
    const connect = /connect-src ([^;]+)/.exec(csp)![1]!.split(' ');
    expect(connect).toContain('https://box.ts.net');
    expect(connect).toContain("'self'");
  });

  it('the service worker only handles GET, so a POST report never goes through its cache', () => {
    const sw = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8');
    expect(sw).toMatch(/request\.method !== 'GET'[^\n]*return;/);
  });

  it('every page that installs the global error handler also reports (one place: toast.ts)', () => {
    const toast = readFileSync(resolve(__dirname, '../src/modules/toast.ts'), 'utf8');
    expect(toast).toMatch(/export function installGlobalErrorHandler\(\): void \{[\s\S]*?installClientErrorReporter\(\);/);
    const main = readFileSync(resolve(__dirname, '../src/main.ts'), 'utf8');
    expect(main).toContain('installClientErrorReporter();');
  });
});
