/**
 * Time arithmetic of the Today card's "in X min" (V4-07). Pure; the only impurity is Intl.
 *
 * A place's time is a wall-clock "HH:MM" at the place, with no zone and no date (the day is the Today day). "Now" is read
 * on the clock of the stop's zone when it is known (modules/stopZone.ts), else on the viewer's own clock, which is the place's when the
 * traveller is there.
 */

/** "HH:MM" (or "H:MM") to minutes since midnight; null when it is not a valid time. */
export function parseHHMM(time: string | null | undefined): number | null {
  if (typeof time !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** Minutes since midnight on the wall clock of `zone` (the viewer's local clock when `zone` is null or unknown). */
export function wallMinutes(at: Date, zone: string | null): number {
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(at);
      const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? NaN);
      const h = n('hour');
      const m = n('minute');
      if (Number.isFinite(h) && Number.isFinite(m)) return (h % 24) * 60 + m;
    } catch {
      /* an unknown zone: fall back to the local clock */
    }
  }
  return at.getHours() * 60 + at.getMinutes();
}

/** Minutes from `now` to `time` today (negative: it was earlier); null when the time is not valid. */
export function minutesUntil(time: string | null | undefined, now: Date, zone: string | null): number | null {
  const target = parseHHMM(time);
  return target === null ? null : target - wallMinutes(now, zone);
}

/**
 * "in 25 minutes", "in 2 hours", "5 minutes ago", "now": Intl.RelativeTimeFormat, so the words and the grammar are the
 * locale's own. Under an hour the unit is minutes; beyond it, hours (rounded).
 */
export function formatRelativeMinutes(minutes: number, intlTag: string): string {
  const rtf = new Intl.RelativeTimeFormat(intlTag, { numeric: 'auto' });
  const abs = Math.abs(minutes);
  return abs < 60 ? rtf.format(Math.trunc(minutes), 'minute') : rtf.format(Math.round(minutes / 60), 'hour');
}
