// SESSION-MEASURE-01: the "checking session" duration is measured with User Timing, kept as the last
// MAX_TIMINGS records, and readable only in debug mode. keycloak-js is mocked as in auth-init.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

interface Deferred { resolve: (v: boolean) => void; promise: Promise<boolean> }
function deferred(): Deferred {
  let resolve!: (v: boolean) => void;
  const promise = new Promise<boolean>((res) => { resolve = res; });
  return { resolve, promise };
}

const h = vi.hoisted(() => ({ nextInit: [] as Array<() => Promise<boolean>> }));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    tokenParsed: Record<string, unknown> | undefined;
    refreshToken = 'refresh-token';
    onTokenExpired?: () => void;
    init = vi.fn(() => {
      const impl = h.nextInit.shift() ?? (() => new Promise<boolean>(() => {}));
      return impl().then((auth) => {
        this.authenticated = auth;
        this.token = auth ? 'tok' : undefined;
        return auth;
      });
    });
    login = vi.fn(async () => {});
    updateToken = vi.fn(async () => { throw new Error('refresh failed'); });
    isTokenExpired = vi.fn(() => true);
  },
}));

import * as auth from '@/auth/keycloak';
import {
  DEBUG_FLAG_KEY,
  MAX_TIMINGS,
  MEASURE_NAME,
  SESSION_CHECK_THRESHOLD_MS,
  TIMINGS_KEY,
  __resetSessionTimingForTests,
  endSessionCheck,
  getSessionCheckTimings,
  isSessionDebug,
  startSessionCheck,
  summarizeTimings,
  type SessionCheckTiming,
} from '@/auth/sessionTiming';

const w = window as unknown as Record<string, unknown>;
const measure = vi.fn();
const mark = vi.fn();

function setSearch(search: string): void {
  window.history.replaceState(null, '', `/${search}`);
}

/** One check that takes `ms` according to a controlled performance.now(). */
function runCheck(ms: number, outcome: Parameters<typeof endSessionCheck>[0] = 'authenticated'): void {
  let now = 1000;
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
  startSessionCheck();
  now += ms;
  endSessionCheck(outcome);
  spy.mockRestore();
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  setSearch('');
  measure.mockReset();
  mark.mockReset();
  // jsdom has no User Timing marks/measures: stand in for them so the calls can be asserted.
  (performance as unknown as Record<string, unknown>)['mark'] = mark;
  (performance as unknown as Record<string, unknown>)['measure'] = measure;
  (performance as unknown as Record<string, unknown>)['clearMarks'] = vi.fn();
  h.nextInit.length = 0;
  auth.__resetAuthForTests();
});

afterEach(() => {
  vi.useRealTimers();
  setSearch('');
});

describe('debug switch', () => {
  it('is off by default and exposes nothing on window', () => {
    expect(isSessionDebug()).toBe(false);
    runCheck(120);
    expect(w['__sessionCheckTimings']).toBeUndefined();
    expect(w['__sessionCheckSummary']).toBeUndefined();
    expect(getSessionCheckTimings()).toHaveLength(1);
  });

  it('writes nothing to storage when debug is off', () => {
    runCheck(120);
    expect(window.sessionStorage.getItem(TIMINGS_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(DEBUG_FLAG_KEY)).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it('?debug=session turns it on and remembers it for the tab; ?debug=off clears it', () => {
    setSearch('?debug=session');
    expect(isSessionDebug()).toBe(true);
    setSearch('');
    expect(isSessionDebug()).toBe(true);
    setSearch('?debug=off');
    expect(isSessionDebug()).toBe(false);
    setSearch('');
    expect(isSessionDebug()).toBe(false);
  });

  it('the localStorage flag turns it on', () => {
    window.localStorage.setItem(DEBUG_FLAG_KEY, '1');
    expect(isSessionDebug()).toBe(true);
  });

  it('an unrelated debug value does nothing', () => {
    setSearch('?debug=1');
    expect(isSessionDebug()).toBe(false);
  });

  it('exposes __sessionCheckTimings and __sessionCheckSummary in debug mode', () => {
    setSearch('?debug=session');
    runCheck(250, 'anonymous');
    expect(w['__sessionCheckTimings']).toEqual([expect.objectContaining({ ms: 250, outcome: 'anonymous' })]);
    expect((w['__sessionCheckSummary'] as () => { answered: number })().answered).toBe(1);
  });

  it('the exposed array is a copy: editing it does not change the records', () => {
    setSearch('?debug=session');
    runCheck(100);
    (w['__sessionCheckTimings'] as SessionCheckTiming[])[0]!.ms = 99999;
    expect(getSessionCheckTimings()[0]!.ms).toBe(100);
  });
});

describe('records', () => {
  it('hold only a duration, an outcome word and a timestamp (nothing identifying)', () => {
    runCheck(321);
    const [t] = getSessionCheckTimings();
    expect(Object.keys(t!).sort()).toEqual(['at', 'ms', 'outcome']);
    expect(t!.ms).toBe(321);
  });

  it('keeps only the last MAX_TIMINGS', () => {
    for (let i = 0; i < MAX_TIMINGS + 5; i++) runCheck(i);
    const list = getSessionCheckTimings();
    expect(list).toHaveLength(MAX_TIMINGS);
    expect(list[0]!.ms).toBe(5);
    expect(list[list.length - 1]!.ms).toBe(MAX_TIMINGS + 4);
  });

  it('survive a full page load in debug mode (sessionStorage), and are only read when debug is on', () => {
    setSearch('?debug=session');
    runCheck(111);
    runCheck(222);
    // A new document: module memory is gone, the tab's storage is not.
    __resetSessionTimingForTests();
    expect(getSessionCheckTimings()).toEqual([]);
    runCheck(333);
    expect(getSessionCheckTimings().map((t) => t.ms)).toEqual([111, 222, 333]);
  });

  it('ignores a corrupted persisted value', () => {
    setSearch('?debug=session');
    window.sessionStorage.setItem(TIMINGS_KEY, '{"not":"a list"');
    runCheck(10);
    expect(getSessionCheckTimings().map((t) => t.ms)).toEqual([10]);
    window.sessionStorage.setItem(TIMINGS_KEY, JSON.stringify([{ ms: 'x' }, { ms: 5, at: 1, outcome: 'anonymous' }]));
    __resetSessionTimingForTests();
    runCheck(11);
    expect(getSessionCheckTimings().map((t) => t.ms)).toEqual([5, 11]);
  });

  it('an end without a start records nothing', () => {
    endSessionCheck('anonymous');
    expect(getSessionCheckTimings()).toEqual([]);
  });

  it('marks and measures with User Timing, naming only the outcome', () => {
    runCheck(50, 'timeout');
    expect(mark).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledWith(MEASURE_NAME, expect.objectContaining({ detail: { outcome: 'timeout' } }));
  });

  it('falls back to the plain measure signature on engines without the options form', () => {
    measure.mockImplementationOnce(() => { throw new TypeError('options not supported'); });
    runCheck(50);
    expect(measure).toHaveBeenCalledTimes(2);
    expect(measure).toHaveBeenLastCalledWith(MEASURE_NAME, expect.any(String));
    expect(getSessionCheckTimings()).toHaveLength(1);
  });

  it('still records when User Timing is missing altogether', () => {
    mark.mockImplementation(() => { throw new Error('no User Timing'); });
    measure.mockImplementation(() => { throw new Error('no User Timing'); });
    runCheck(77);
    expect(getSessionCheckTimings()[0]!.ms).toBe(77);
  });
});

describe('summary and threshold', () => {
  const t = (ms: number, outcome: SessionCheckTiming['outcome'] = 'authenticated'): SessionCheckTiming => ({ ms, outcome, at: 0 });

  it('is empty-safe', () => {
    expect(summarizeTimings([])).toEqual({ answered: 0, medianMs: null, p90Ms: null, maxMs: null, overThreshold: 0, other: 0 });
  });

  it('counts only answered checks for the numbers and the rest as "other"', () => {
    const s = summarizeTimings([t(100), t(200, 'anonymous'), t(900), t(4000, 'timeout'), t(5, 'offline')]);
    expect(s.answered).toBe(3);
    expect(s.other).toBe(2);
    expect(s.medianMs).toBe(200);
    expect(s.maxMs).toBe(900);
    expect(s.overThreshold).toBe(1);
  });

  it('uses the 700 ms threshold of docs/design/SESSION-ARCHITECTURE-DECISION.md option B', () => {
    expect(SESSION_CHECK_THRESHOLD_MS).toBe(700);
    expect(summarizeTimings([t(700), t(701)]).overThreshold).toBe(1);
  });

  it('p90 of ten answers is the ninth', () => {
    const list = Array.from({ length: 10 }, (_, i) => t((i + 1) * 100));
    expect(summarizeTimings(list).p90Ms).toBe(900);
  });
});

describe('wired into the auth init', () => {
  it('records an "anonymous" check when Keycloak answers no session', async () => {
    h.nextInit.push(() => Promise.resolve(false));
    await auth.initKeycloak();
    const list = getSessionCheckTimings();
    expect(list).toHaveLength(1);
    expect(list[0]!.outcome).toBe('anonymous');
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('records an "authenticated" check', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    await auth.initKeycloak();
    expect(getSessionCheckTimings().map((r) => r.outcome)).toEqual(['authenticated']);
  });

  it('records one check for many callers sharing the attempt', async () => {
    h.nextInit.push(() => Promise.resolve(true));
    await Promise.all([auth.initKeycloak(), auth.initKeycloak(), auth.initKeycloak()]);
    expect(getSessionCheckTimings()).toHaveLength(1);
  });

  it('records a "timeout" of about AUTH_INIT_TIMEOUT_MS and ignores the late answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    const d = deferred();
    h.nextInit.push(() => d.promise);
    const p = auth.initKeycloak();
    p.catch(() => {});
    await vi.advanceTimersByTimeAsync(auth.AUTH_INIT_TIMEOUT_MS);
    const [first] = getSessionCheckTimings();
    expect(first!.outcome).toBe('timeout');
    expect(first!.ms).toBeGreaterThanOrEqual(auth.AUTH_INIT_TIMEOUT_MS - 5);
    d.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(auth.getAuthStatus()).toBe('authenticated');
    expect(getSessionCheckTimings()).toHaveLength(1);
  });

  it('records an "offline" check without waiting', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
    await expect(auth.initKeycloak()).rejects.toMatchObject({ reason: 'offline' });
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
    expect(getSessionCheckTimings().map((r) => r.outcome)).toEqual(['offline']);
  });

  it('a Retry after a failure is measured as its own check', async () => {
    h.nextInit.push(() => Promise.reject(new Error('iframe timeout')));
    await expect(auth.initKeycloak()).rejects.toMatchObject({ reason: 'error' });
    h.nextInit.push(() => Promise.resolve(false));
    await auth.retryAuth();
    expect(getSessionCheckTimings().map((r) => r.outcome)).toEqual(['error', 'anonymous']);
  });
});
