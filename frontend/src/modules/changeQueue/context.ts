/**
 * Where "today" is in the trip's data, for the quick actions (WP-11), and the one share link of a place. DOM-free.
 */
import type { Activity, ApiActivity, ApiDay, ApiDestination } from '@/types';
import { placeLinks } from '@/modules/activityLinks';
import { prefersAppleMaps } from '@/modules/mapsLink';

export interface TodayWhere {
  destId: string;
  dayId: string;
  dayKey: string;
  /** The day's label as the Today card shows it (the date, or the label the person wrote). */
  dayLabel: string;
  city: string;
  /** Places already in the day: the new place goes after them. */
  placeCount: number;
  /** The day's rows by position in the card's list, for "Edit note" (ids and versions). */
  rows: ApiActivity[];
}

/**
 * The API day behind a Today day key. Mirrors modules/tripAdapter.ts: calendar order, key = the date or the id, and a
 * second day with the same date is keyed `<date>#<id>`. null when the key matches no day.
 */
export function apiDayForKey(stop: ApiDestination, dayKey: string): ApiDay | null {
  const sorted = stop.days
    .slice()
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.order_index - b.order_index);
  const seen = new Set<string>();
  for (const day of sorted) {
    const base = day.date ?? String(day.id);
    const key = seen.has(base) ? `${base}#${day.id}` : base;
    seen.add(base);
    if (key === dayKey) return day;
  }
  return null;
}

export function whereToday(stop: ApiDestination, dayKey: string, dayLabel: string): TodayWhere | null {
  const day = apiDayForKey(stop, dayKey);
  if (!day) return null;
  const rows = day.activities.slice().sort((a, b) => a.order_index - b.order_index);
  return { destId: String(stop.id), dayId: String(day.id), dayKey, dayLabel, city: stop.city_name, placeCount: rows.length, rows };
}

/** The link a shared place carries: Apple Maps where it is the phone's own app, else Google Maps. Null for a place with none. */
export function shareLinkFor(activity: Activity, city: string, apple: boolean = prefersAppleMaps()): string | null {
  const links = placeLinks(activity, city, apple);
  return links.apple ?? links.maps;
}
