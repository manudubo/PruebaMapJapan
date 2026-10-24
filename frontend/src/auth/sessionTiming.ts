/**
 * How long the "checking session" state lasts (SESSION-MEASURE-01, docs/design/SESSION-MEASURE.md).
 *
 * keycloak.ts calls startSessionCheck() when a check begins and endSessionCheck() when the status
 * leaves 'pending'. Every check leaves a User Timing measure named `travelmap:session-check`
 * (visible in Safari's and Chrome's timelines) and the last MAX_TIMINGS results are kept in memory.
 *
 * Privacy: a record holds only a duration in ms, a coarse outcome word and a timestamp. No URL,
 * user id, token, e-mail or page name is recorded, and nothing is sent anywhere. The numbers are
 * readable only in debug mode, which the owner switches on by hand: `?debug=session` in the address
 * (remembered for the tab, `?debug=off` clears it) or the localStorage flag
 * `travelmap.debug.session` = `1`. Then `window.__sessionCheckTimings` (the records) and
 * `window.__sessionCheckSummary()` exist. In debug mode the records are also kept in sessionStorage
 * for the tab, so they survive the full page loads the app makes between pages (each page is a new
 * document, which is exactly what is being measured).
 */

export type SessionCheckOutcome = 'authenticated' | 'anonymous' | 'timeout' | 'error' | 'offline' | 'recovery-redirect';

export interface SessionCheckTiming {
  /** Rounded milliseconds from the start of the check to the status leaving 'pending'. */
  ms: number;
  outcome: SessionCheckOutcome;
  /** Epoch ms when the check ended. */
  at: number;
}

export interface SessionCheckSummary {
  /** Checks that ended with an answer from Keycloak (signed in or not): the habitual ones. */
  answered: number;
  medianMs: number | null;
  p90Ms: number | null;
  maxMs: number | null;
  /** Checks that took longer than SESSION_CHECK_THRESHOLD_MS. */
  overThreshold: number;
  /** Everything that was not an answer (timeouts, errors, offline, redirect to recover). */
  other: number;
}

export const MAX_TIMINGS = 20;
/** Above this a habitual check means: start option B of docs/design/SESSION-ARCHITECTURE-DECISION.md. */
export const SESSION_CHECK_THRESHOLD_MS = 700;
export const MEASURE_NAME = 'travelmap:session-check';
export const DEBUG_FLAG_KEY = 'travelmap.debug.session';
export const TIMINGS_KEY = 'travelmap.debug.session.timings';
const START_MARK = 'travelmap:session-check:start';

let timings: SessionCheckTiming[] = [];
let startedAt: number | null = null;
let exposed = false;

function safeGet(store: 'localStorage' | 'sessionStorage', key: string): string | null {
  try {
    return window[store].getItem(key);
  } catch {
    return null; // blocked or unavailable: debug simply stays off
  }
}

function safeSet(store: 'localStorage' | 'sessionStorage', key: string, value: string | null): void {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch {
    /* blocked */
  }
}

/** Debug mode: `?debug=session` (remembered for this tab), `?debug=off` (forget it), or the localStorage flag. */
export function isSessionDebug(): boolean {
  if (typeof window === 'undefined') return false;
  const param = new URLSearchParams(window.location.search).get('debug');
  if (param === 'session') safeSet('sessionStorage', DEBUG_FLAG_KEY, '1');
  else if (param === 'off') safeSet('sessionStorage', DEBUG_FLAG_KEY, null);
  return safeGet('sessionStorage', DEBUG_FLAG_KEY) === '1' || safeGet('localStorage', DEBUG_FLAG_KEY) === '1';
}

function isTiming(v: unknown): v is SessionCheckTiming {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Record<string, unknown>;
  return typeof t['ms'] === 'number' && typeof t['at'] === 'number' && typeof t['outcome'] === 'string';
}

function loadPersisted(): SessionCheckTiming[] {
  const raw = safeGet('sessionStorage', TIMINGS_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isTiming).slice(-MAX_TIMINGS) : [];
  } catch {
    return [];
  }
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? null;
}

export function summarizeTimings(list: readonly SessionCheckTiming[]): SessionCheckSummary {
  const answered = list.filter((t) => t.outcome === 'authenticated' || t.outcome === 'anonymous');
  const ms = answered.map((t) => t.ms).sort((a, b) => a - b);
  return {
    answered: answered.length,
    medianMs: percentile(ms, 0.5),
    p90Ms: percentile(ms, 0.9),
    maxMs: ms.length ? ms[ms.length - 1]! : null,
    overThreshold: ms.filter((v) => v > SESSION_CHECK_THRESHOLD_MS).length,
    other: list.length - answered.length,
  };
}

function expose(): void {
  if (exposed) return;
  exposed = true;
  const w = window as unknown as Record<string, unknown>;
  Object.defineProperty(w, '__sessionCheckTimings', { configurable: true, get: () => timings.map((t) => ({ ...t })) });
  w['__sessionCheckSummary'] = () => summarizeTimings(timings);
}

/** The records kept so far (a copy). */
export function getSessionCheckTimings(): SessionCheckTiming[] {
  return timings.map((t) => ({ ...t }));
}

export function startSessionCheck(): void {
  if (typeof performance === 'undefined') return;
  startedAt = performance.now();
  if (isSessionDebug()) {
    // Expose at once so earlier pages' records are readable while this check is still pending.
    if (timings.length === 0) timings = loadPersisted();
    expose();
  }
  try {
    performance.mark(START_MARK);
  } catch {
    /* User Timing unavailable: the in-memory record still works */
  }
}

export function endSessionCheck(outcome: SessionCheckOutcome): void {
  if (startedAt === null || typeof performance === 'undefined') return;
  const ms = Math.round(performance.now() - startedAt);
  startedAt = null;
  try {
    // The options form (with detail) is Safari 14.1+; older engines take the start mark name.
    try {
      performance.measure(MEASURE_NAME, { start: START_MARK, detail: { outcome } });
    } catch {
      performance.measure(MEASURE_NAME, START_MARK);
    }
    performance.clearMarks(START_MARK);
  } catch {
    /* ignore */
  }
  const debug = isSessionDebug();
  if (debug && timings.length === 0) timings = loadPersisted();
  timings = [...timings, { ms, outcome, at: Date.now() }].slice(-MAX_TIMINGS);
  if (debug) {
    safeSet('sessionStorage', TIMINGS_KEY, JSON.stringify(timings));
    expose();
  }
}

/** Test-only: forget everything, including what was exposed on window. */
export function __resetSessionTimingForTests(): void {
  timings = [];
  startedAt = null;
  if (exposed && typeof window !== 'undefined') {
    const w = window as unknown as Record<string, unknown>;
    delete w['__sessionCheckTimings'];
    delete w['__sessionCheckSummary'];
  }
  exposed = false;
}
