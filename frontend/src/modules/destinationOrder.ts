/**
 * The one order a trip's stops are shown in, by the editor and by every viewer: by date.
 * ISO "YYYY-MM-DD" strings compare as text, so there is no date or timezone maths here.
 */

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
