/**
 * The Retry-After header as whole seconds: "120", or an HTTP date (seconds until then). Null when absent, empty, not
 * a number or in the past, so a caller never waits on a value it cannot trust. Shared by the API client and the
 * bounded fetch of the public widgets, so a 429 from either says how long to wait.
 */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  const seconds = /^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw) - now) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}
