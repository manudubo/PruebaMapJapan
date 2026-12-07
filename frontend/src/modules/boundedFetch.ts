import { parseRetryAfter } from './retryAfter';

/**
 * fetch with ONE time budget that covers the headers and the body (same AbortController
 * pattern as tripWeather.requestForecast). A server that accepts the connection and never
 * answers, or stalls mid-body, rejects with a TimeoutError after `timeoutMs` instead of
 * keeping a loader busy until the browser gives up, so callers can fail over.
 */
export class FetchTimeoutError extends Error {
  constructor(url: string, timeoutMs: number) {
    super(`No complete response from ${new URL(url, 'http://localhost').host} within ${timeoutMs} ms`);
    this.name = 'TimeoutError';
  }
}

/** Non-2xx answer; `status` lets callers keep their own messages. */
export class FetchStatusError extends Error {
  constructor(
    readonly status: number,
    /** Seconds the server asked to wait (Retry-After), or null. */
    readonly retryAfterSec: number | null = null,
  ) {
    super(`HTTP ${status}`);
    this.name = 'FetchStatusError';
  }
}

export async function fetchBounded<T>(
  url: string,
  read: (res: Response) => Promise<T>,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  // A caller's own signal (a newer keystroke made this request stale) cancels the same request, and is NOT a timeout.
  const outer = init.signal ?? null;
  const onOuterAbort = (): void => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new FetchStatusError(res.status, parseRetryAfter(res.headers?.get('retry-after')));
    return await read(res);
  } catch (err) {
    if (timedOut) throw new FetchTimeoutError(url, timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}
