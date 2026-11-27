import type { APIRequestContext, APIResponse } from '@playwright/test';

/**
 * A precondition probe that survives a busy host: up to 3 tries of 5 s, 1 s apart. A single 5 s request failed once in
 * 35 tests on a loaded CI host (the backend was fine, only the probe timed out); a real outage still fails all three.
 *
 * Every precondition of the real-stack specs goes through here (a one-shot `request.get(...).catch(() => null)` turns
 * a transient stall into `health?.ok() === undefined`, which says nothing). What each try saw is kept per URL:
 * `probeReport(url)` is the text to put in the `expect` message, so a failure names the status or the error and how
 * long each try took. A refused connection is not retried: it is a stack that is not there, not a stall.
 */
const PROBE_TRIES = 3;
const PROBE_TIMEOUT_MS = 5000;
const PROBE_GAP_MS = 1000;

const reports = new Map<string, string>();

export async function probe(request: APIRequestContext, url: string): Promise<APIResponse | null> {
  const tries: string[] = [];
  let last: APIResponse | null = null;
  for (let attempt = 1; attempt <= PROBE_TRIES; attempt++) {
    const started = Date.now();
    let note: string;
    let refused = false;
    last = null;
    try {
      last = await request.get(url, { timeout: PROBE_TIMEOUT_MS });
      note = `HTTP ${last.status()}`;
    } catch (err) {
      note = (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? 'error';
      refused = note.includes('ECONNREFUSED');
    }
    tries.push(`#${attempt} ${note} after ${Date.now() - started} ms`);
    // Nothing listens there (no stack at all, e.g. the mocked-IdP jobs, where these specs are fixme): retrying only costs time.
    if (last?.ok() || refused) break;
    if (attempt < PROBE_TRIES) await new Promise((resolve) => setTimeout(resolve, PROBE_GAP_MS));
  }
  reports.set(url, `${url}: ${tries.join('; ')}`);
  return last;
}

/** What the last `probe(url)` saw, one line: for an assertion message, e.g. `backend at ${probeReport(url)}`. */
export function probeReport(url: string): string {
  return reports.get(url) ?? `${url}: not probed`;
}
