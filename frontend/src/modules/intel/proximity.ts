/**
 * "Sort by proximity" (V4-07): a nearest-neighbour order of a day's places, as a PROPOSAL.
 *
 * Pure, no DOM, no network. The rules, all explained in the preview so the person can judge them:
 *  - the first place of the day stays first when it can move (it is where the day starts, usually near the hotel);
 *    when the first place is an anchor, the start is the hotel when one is given, else the first located place;
 *  - a place WITHOUT a location and a place WITH A TIME are anchors: they keep their position in the list
 *    (a time is a promise to somebody, a place with no location cannot be measured);
 *  - the remaining places fill the free positions, each time the nearest not yet used one (ties: the earlier one in the list);
 *  - nothing is proposed unless it saves at least MIN_SAVING_KM and MIN_SAVING_RATIO of the current path.
 *
 * Nearest neighbour is a greedy heuristic, not the optimum: for the 3 to 10 places of a day it is close to the best
 * order and easy to explain. The proposal is always compared with the current order, never assumed better.
 */

import { distanceKm, toPoint, type MaybePoint } from './travel';

export const PROXIMITY = {
  /** Fewer movable places than this and there is nothing to sort. */
  MIN_MOVABLE: 3,
  /** The new order must save at least this many km (300 m) ... */
  MIN_SAVING_KM: 0.3,
  /** ... and at least this share of the current path (10 %), otherwise the day is "close enough". */
  MIN_SAVING_RATIO: 0.1,
} as const;

export interface ProximityItem {
  key: string;
  lat?: number | null;
  lng?: number | null;
  /** "HH:MM" when the place has a time: such a place keeps its position. */
  time?: string | null;
}

export interface ProximityProposal {
  /** Keys in the proposed order. */
  order: string[];
  /** Keys in the current order. */
  before: string[];
  beforeKm: number;
  afterKm: number;
  savedKm: number;
  /** Places that stayed where they were because they have a time or no location. */
  anchored: string[];
}

/** Length of the path through `items` in order, straight lines; a place with no location adds no leg. */
export function pathKm(items: readonly MaybePoint[]): number {
  let total = 0;
  let prev: MaybePoint = null;
  for (const it of items) {
    if (!toPoint(it)) continue;
    if (prev) total += distanceKm(prev, it) ?? 0;
    prev = it;
  }
  return total;
}

const hasTime = (i: ProximityItem): boolean => typeof i.time === 'string' && i.time.trim() !== '';
const isAnchor = (i: ProximityItem): boolean => hasTime(i) || !toPoint(i);

/** The nearest-neighbour order of `items`, without any threshold (see `proposeProximityOrder`). Keys in, keys out. */
export function nearestNeighbourOrder(items: readonly ProximityItem[], start?: MaybePoint): string[] {
  const out: Array<ProximityItem | null> = items.map((i) => (isAnchor(i) ? i : null));
  const slots = out.map((v, idx) => (v === null ? idx : -1)).filter((idx) => idx >= 0);
  const pool = items.filter((i) => !isAnchor(i));

  let from: MaybePoint = toPoint(start) ? start : null;
  const first = items[0];
  if (first && slots[0] === 0) {
    // The day starts at its first place: it stays there and is the point the walk starts from.
    out[0] = first;
    pool.shift();
    slots.shift();
    from = first;
  }

  for (const slot of slots) {
    if (pool.length === 0) break;
    // The place before this slot (an anchor or one just placed) is where the walk is; before the first slot, the hotel.
    const before = out[slot - 1];
    if (before && toPoint(before)) from = before;
    let best = 0;
    if (from) {
      let bestKm = Infinity;
      pool.forEach((cand, i) => {
        const km = distanceKm(from, cand) ?? Infinity;
        if (km < bestKm) { bestKm = km; best = i; } // strict: ties keep the earlier place
      });
    }
    out[slot] = pool.splice(best, 1)[0]!;
  }
  return out.map((i) => i!.key);
}

/**
 * The proposal for a day, or null when there is nothing worth proposing: too few movable places, no measurable
 * saving, or the order would not change. `start` is the hotel (optional).
 */
export function proposeProximityOrder(items: readonly ProximityItem[], start?: MaybePoint): ProximityProposal | null {
  if (items.filter((i) => !isAnchor(i)).length < PROXIMITY.MIN_MOVABLE) return null;
  const before = items.map((i) => i.key);
  const order = nearestNeighbourOrder(items, start);
  if (order.every((k, i) => k === before[i])) return null;
  const byKey = new Map(items.map((i) => [i.key, i]));
  const beforeKm = pathKm(items);
  const afterKm = pathKm(order.map((k) => byKey.get(k)!));
  const savedKm = beforeKm - afterKm;
  if (savedKm < PROXIMITY.MIN_SAVING_KM || savedKm < beforeKm * PROXIMITY.MIN_SAVING_RATIO) return null;
  return { order, before, beforeKm, afterKm, savedKm, anchored: items.filter(isAnchor).map((i) => i.key) };
}

/**
 * The moves that turn `current` into `target` one place at a time: `move(key, to)` for each, in order.
 * Same call the editor's keyboard reorder makes (`store.moveActivity`), so autosave and the preview need nothing new.
 * Returns [] when the lists are the same or do not hold the same places.
 */
export function movesToOrder(current: readonly string[], target: readonly string[]): Array<{ key: string; to: number }> {
  if (current.length !== target.length || new Set(target).size !== target.length || !target.every((k) => current.includes(k))) return [];
  const work = [...current];
  const steps: Array<{ key: string; to: number }> = [];
  target.forEach((key, to) => {
    if (work[to] === key) return;
    work.splice(work.indexOf(key), 1);
    work.splice(to, 0, key);
    steps.push({ key, to });
  });
  return steps;
}
