/**
 * Local time at the destination next to the viewer's own (WP-09): "Japan 21:40, 8 h ahead of you" (any country).
 *
 * Everything is computed from the instant with Intl and IANA zone names, never from fixed offsets, so a daylight
 * saving change of the viewer's home zone (Japan has none) moves the difference by itself. Pure apart from `t()`.
 * No geolocation: the home zone is the one the browser already reports (`Intl.DateTimeFormat().resolvedOptions()`).
 */
import { t } from '@/i18n';

/** What the minute clock shows: the destination's wall clock and how far it is from the viewer's. */
export interface ClockReading {
  /** "21:40" in the destination zone, in the viewer's locale. */
  time: string;
  /** Destination wall clock minus the viewer's, in minutes (positive: the destination is ahead); NaN when the home zone is unknown. */
  deltaMinutes: number;
}

/** True when `zone` is an IANA name this browser knows. */
export function isTimeZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The viewer's own zone, or null when the browser does not say. */
export function homeTimeZone(): string | null {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}

/** UTC offset of `zone` at `instant`, in minutes (Tokyo: 540). Follows the daylight saving of that zone. */
export function zoneOffsetMinutes(instant: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(instant);
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wallAsUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((wallAsUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The reading for `instant`, or null when the destination zone is unknown (the caller then shows no clock). */
export function readClock(instant: Date, destZone: string, homeZone: string | null, intlTag: string): ClockReading | null {
  if (!isTimeZone(destZone)) return null;
  const time = new Intl.DateTimeFormat(intlTag, { timeZone: destZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
  const deltaMinutes = isTimeZone(homeZone) ? zoneOffsetMinutes(instant, destZone) - zoneOffsetMinutes(instant, homeZone) : NaN;
  return { time, deltaMinutes };
}

/** "8 h", "3 h 30 min", "45 min" (an absolute amount). */
export function formatDifference(minutes: number): string {
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return t('todayNow.diffMin', { m });
  return m === 0 ? t('todayNow.diffH', { h }) : t('todayNow.diffHM', { h, m });
}

/** The sentence under the heading, naming the place ("Portugal 21:40, 1 h behind you"). Without a known home zone only the destination time is said. */
export function clockText(reading: ClockReading, place: string): string {
  if (Number.isNaN(reading.deltaMinutes)) return t('todayNow.clockOnly', { place, time: reading.time });
  if (reading.deltaMinutes === 0) return t('todayNow.clockSame', { place, time: reading.time });
  const diff = formatDifference(reading.deltaMinutes);
  return t(reading.deltaMinutes > 0 ? 'todayNow.clockAhead' : 'todayNow.clockBehind', { place, time: reading.time, diff });
}

/** The part of `document` the ticker needs (a fake in the tests). */
export interface VisibilitySource {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Calls `tick` now and then at the start of every minute, but only while the page is visible: a hidden tab or a
 * locked phone runs no timer, and coming back to the page ticks at once. Returns the stop function.
 */
export function startMinuteTicker(
  tick: () => void,
  clock: () => number = Date.now,
  doc: VisibilitySource = document,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (): void => {
    clear();
    if (doc.visibilityState === 'hidden') return;
    timer = setTimeout(() => {
      tick();
      schedule();
    }, 60_000 - (clock() % 60_000) + 20);
  };
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') clear();
    else {
      tick();
      schedule();
    }
  };
  doc.addEventListener('visibilitychange', onVisibility);
  tick();
  schedule();
  return () => {
    clear();
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
