/**
 * The one order a trip's stops are shown in, by the editor and by every viewer: by date.
 * ISO "YYYY-MM-DD" strings compare as text, so there is no date or timezone maths here.
 */

import { isIsoDate } from './dates';

export interface OrderedStop {
  start_date: string | null;
  end_date: string | null;
  order_index: number;
}

/** A stop with no dates at all: the only kind whose place in the list is set by hand (order_index). */
export function isUndatedDestination(d: Pick<OrderedStop, 'start_date' | 'end_date'>): boolean {
  return !d.start_date && !d.end_date;
}

/**
 * Chronological order of stops: arrival, then departure, undated last, and order_index only to break
 * ties (so same-day stops and undated stops keep the order the user gave them). Never mutates.
 */
export function sortDestinationsChronologically<T extends OrderedStop>(items: readonly T[]): T[] {
  const first = (d: T): string => d.start_date || d.end_date || '';
  const last = (d: T): string => d.end_date || d.start_date || '';
  const cmp = (x: string, y: string): number => (x === y ? 0 : x === '' ? 1 : y === '' ? -1 : x < y ? -1 : 1);
  return items.slice().sort((a, b) => cmp(first(a), first(b)) || cmp(last(a), last(b)) || a.order_index - b.order_index);
}

/**
 * A date the API stores: a real calendar day in YYYY-MM-DD, year 0001 or later
 * (isoDate() in backend/src/validation/schemas.ts rejects year 0000, which
 * Postgres cannot hold; zod's date() also needs exactly four year digits).
 */
export function isStorableDate(value: string | null | undefined): boolean {
  return typeof value === 'string' && isIsoDate(value) && !value.startsWith('0000-');
}

/**
 * The first fully dated sibling the range [start, end] overlaps, or null. Mirrors the database rule
 * (migration 0008): destinations may only share a boundary day (one's last day can be the next's
 * first), so [22, 24] and [24, 26] are fine and [22, 24] and [23, 26] are not. Ranges missing a
 * date are never checked (the API does not either).
 */
export function findDestinationOverlap<T extends { start_date: string | null; end_date: string | null }>(
  start: string | null,
  end: string | null,
  siblings: readonly T[],
): T | null {
  if (!start || !end) return null;
  for (const s of siblings) {
    if (s.start_date && s.end_date && s.start_date < end && start < s.end_date) return s;
  }
  return null;
}
