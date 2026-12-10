/**
 * Logic of the in-trip "Today" view (WP-09), DOM-free: which day is today in a stop, which place is next, which
 * places the traveller ticked as done on this phone, and which time zone the destination uses.
 *
 * Privacy: the "done" marks live in this browser's localStorage only (one key per trip). Nothing is sent to the
 * server and no location is read. The key prefix is listed in auth/clientState.ts so signing out forgets them.
 */
import type { Activity, ApiDestination } from '@/types';
import { daysBetween } from './dates';
import { apiDestinationToCityData } from './tripAdapter';
import { codeForCountryName, displayCountryName } from './countries';
import { JAPAN_TIME_ZONE, knownStopZone, type StopZoneInput } from './stopZone';

export { JAPAN_TIME_ZONE };

/**
 * The IANA time zone of a stop when it is known without a request: Asia/Tokyo for Japan, else the zone learned from
 * the free weather response and remembered on this device (modules/stopZone.ts); null when not (yet) known, and then
 * no clock is shown rather than a wrong one. The card asks `resolveStopZone` for the rest.
 */
export function destinationTimeZone(stop: StopZoneInput, now?: Date): string | null {
  return knownStopZone(stop, now);
}

/** What the clock calls the place: the stop's country (in the interface language), else its country as written, else its city. */
export function destinationPlaceName(stop: Pick<ApiDestination, 'country' | 'city_name'>): string {
  const written = (stop.country ?? '').trim();
  const code = written ? codeForCountryName(written) : null;
  return code ? displayCountryName(code) : written || stop.city_name;
}

export interface TodayDay {
  /** Key of the day in the city view (`day` parameter, `#day-<key>`): the date, or the id of an undated day. */
  dayKey: string;
  label: string;
  activities: Activity[];
}

/**
 * The day of `stop` that is `today` (YYYY-MM-DD), or null when the stop has no such day. Days saved without a
 * date are keyed by id: the n-th of them is the n-th day of the stay. A day that has a real date for another day is
 * never taken for today.
 */
export function findTodayDay(stop: ApiDestination, today: string): TodayDay | null {
  const data = apiDestinationToCityData(stop);
  const exact = data.days[today];
  if (exact) return { dayKey: today, label: exact.label, activities: exact.activities };
  const offset = stop.start_date ? daysBetween(stop.start_date, today) : null;
  const key = offset === null ? undefined : Object.keys(data.days)[offset];
  const day = key && !/^\d{4}-\d{2}-\d{2}/.test(key) ? data.days[key] : undefined;
  return key && day ? { dayKey: key, label: day.label, activities: day.activities } : null;
}

/** Stable identity of a place for the "done" marks: its id, else its position in the day. */
export function placeKey(dayKey: string, index: number, activity: Activity): string {
  return activity.id ? `a:${activity.id}` : `d:${dayKey}:${index}`;
}

export const DONE_KEY_PREFIX = 'travelmap.today.done.';
const MAX_DONE = 500;

const memory = new Map<string, Set<string>>();

/** The places marked done for a trip. A blocked or corrupt storage reads as "none" (and marks then last for the page). */
export function loadDone(tripId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(DONE_KEY_PREFIX + tripId);
    if (raw === null) return new Set(memory.get(tripId) ?? []);
    const parsed: unknown = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string').slice(0, MAX_DONE) : []);
  } catch {
    return new Set(memory.get(tripId) ?? []);
  }
}

export function saveDone(tripId: string, done: ReadonlySet<string>): void {
  memory.set(tripId, new Set(done));
  try {
    const key = DONE_KEY_PREFIX + tripId;
    if (done.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify([...done].slice(-MAX_DONE)));
  } catch {
    /* storage blocked or full: the marks last until the page closes */
  }
}

export interface NextPlace {
  index: number;
  activity: Activity;
  /** Places of the day (all of them, done or not). */
  total: number;
}

/** The first place of the day, in the day's order, that is not marked done; null when all are (or there are none). */
export function nextPlace(dayKey: string, activities: readonly Activity[], done: ReadonlySet<string>): NextPlace | null {
  const index = activities.findIndex((a, i) => !done.has(placeKey(dayKey, i, a)));
  return index < 0 ? null : { index, activity: activities[index]!, total: activities.length };
}
