/**
 * Hints about a day's plan (V4-07): too much in one day, a long transfer between two places.
 *
 * Pure. A hint PROPOSES in context and says why (the numbers it was computed from); it never blocks, never edits and
 * can be dismissed. Every threshold is in DAY_LIMITS, named and justified, so none is hidden in a view.
 */

import { estimateTravel, toPoint, type MaybePoint } from './travel';
import { parseHHMM } from './clock';

export const DAY_LIMITS = {
  /** More than 7 places in one day is a rushed day: with 45 min a place and the moves between, that is a full day. */
  MAX_STOPS: 7,
  /** More than 10 estimated hours on the move and at the places is more than one day of sightseeing (wake-up to dinner is about 14 h, minus meals and rest). */
  MAX_HOURS: 10,
  /** A place without a time is assumed to take one hour (visit, queue, a snack). */
  DEFAULT_STAY_MIN: 60,
  /** A transfer longer than 45 min estimated between two consecutive places is worth a look (a day trip or a wrong order). */
  LONG_TRANSFER_MIN: 45,
} as const;

export interface DayStop {
  key: string;
  name: string;
  lat?: number | null;
  lng?: number | null;
  time?: string | null;
}

export type DayHint =
  | { id: 'overload-stops'; kind: 'overload-stops'; stops: number; max: number }
  | { id: 'overload-hours'; kind: 'overload-hours'; hours: number; max: number }
  | { id: string; kind: 'long-transfer'; fromKey: string; toKey: string; from: string; to: string; minutes: number; km: number };

/** Estimated transfers between consecutive places, in minutes; null for a pair that cannot be measured. */
export function transfers(stops: readonly DayStop[]): Array<{ from: DayStop; to: DayStop; minutes: number; km: number } | null> {
  const out: Array<{ from: DayStop; to: DayStop; minutes: number; km: number } | null> = [];
  for (let i = 1; i < stops.length; i++) {
    const est = estimateTravel(stops[i - 1] as MaybePoint, stops[i] as MaybePoint);
    out.push(est ? { from: stops[i - 1]!, to: stops[i]!, minutes: est.minutes, km: est.km } : null);
  }
  return out;
}

/**
 * Estimated length of the day in minutes: places x DEFAULT_STAY_MIN plus the measurable transfers, or, when at least two
 * places have a time, the span from the first time to the last time plus one stay, whichever is longer.
 */
export function estimateDayMinutes(stops: readonly DayStop[]): number {
  if (stops.length === 0) return 0;
  const moving = transfers(stops).reduce((sum, t) => sum + (t?.minutes ?? 0), 0);
  const built = stops.length * DAY_LIMITS.DEFAULT_STAY_MIN + moving;
  const times = stops.map((s) => parseHHMM(s.time)).filter((m): m is number => m !== null);
  if (times.length < 2) return built;
  const span = Math.max(...times) - Math.min(...times) + DAY_LIMITS.DEFAULT_STAY_MIN;
  return Math.max(built, span);
}

/** The hints for a day, in the order they are shown: overload first, then each long transfer. [] for a calm day. */
export function analyzeDay(stops: readonly DayStop[]): DayHint[] {
  const hints: DayHint[] = [];
  if (stops.length > DAY_LIMITS.MAX_STOPS) {
    hints.push({ id: 'overload-stops', kind: 'overload-stops', stops: stops.length, max: DAY_LIMITS.MAX_STOPS });
  }
  const minutes = estimateDayMinutes(stops);
  if (minutes > DAY_LIMITS.MAX_HOURS * 60) {
    hints.push({ id: 'overload-hours', kind: 'overload-hours', hours: Math.round(minutes / 60), max: DAY_LIMITS.MAX_HOURS });
  }
  for (const t of transfers(stops)) {
    if (t && t.minutes > DAY_LIMITS.LONG_TRANSFER_MIN) {
      hints.push({ id: `long-transfer:${t.from.key}:${t.to.key}`, kind: 'long-transfer', fromKey: t.from.key, toKey: t.to.key, from: t.from.name, to: t.to.name, minutes: t.minutes, km: t.km });
    }
  }
  return hints;
}

/** True for a stop that has a location (used by views to say how many places could be measured). */
export const isLocated = (s: DayStop): boolean => toPoint(s) !== null;
