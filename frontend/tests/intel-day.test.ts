// V4-07: day hints (overload, long transfers), the proximity proposal and the suggestion "why" (modules/intel/*).
import { describe, expect, it } from 'vitest';
import { DAY_LIMITS, analyzeDay, estimateDayMinutes, transfers, type DayStop } from '@/modules/intel/dayHints';
import { PROXIMITY, movesToOrder, nearestNeighbourOrder, pathKm, proposeProximityOrder, type ProximityItem } from '@/modules/intel/proximity';
import { ROOM_BELOW, suggestionWhy } from '@/modules/intel/suggestWhy';

const at = (key: string, lat?: number, lng?: number, time?: string): DayStop & ProximityItem => ({ key, name: key.toUpperCase(), lat, lng, time });
// Points on a line going east, one km apart (at 35 N one degree of longitude is about 91 km).
const east = (km: number): [number, number] => [35, 135 + km / 91.1];
const p = (key: string, km: number, time?: string) => { const [lat, lng] = east(km); return at(key, lat, lng, time); };

describe('DAY_LIMITS', () => {
  it('are the documented numbers', () => {
    expect(DAY_LIMITS).toEqual({ MAX_STOPS: 7, MAX_HOURS: 10, DEFAULT_STAY_MIN: 60, LONG_TRANSFER_MIN: 45 });
  });
});

describe('transfers and estimateDayMinutes', () => {
  it('measures each consecutive pair and gives null for a pair with a missing location', () => {
    const t = transfers([p('a', 0), p('b', 1), at('c'), p('d', 3)]);
    expect(t).toHaveLength(3);
    expect(t[0]!.minutes).toBeGreaterThan(0);
    expect(t[1]).toBeNull();
    expect(t[2]).toBeNull();
  });
  it('is 0 for an empty day and one stay for one place', () => {
    expect(estimateDayMinutes([])).toBe(0);
    expect(estimateDayMinutes([p('a', 0)])).toBe(DAY_LIMITS.DEFAULT_STAY_MIN);
  });
  it('adds the stays and the transfers', () => {
    const stops = [p('a', 0), p('b', 4)];
    const move = transfers(stops)[0]!.minutes;
    expect(estimateDayMinutes(stops)).toBe(120 + move);
  });
  it('takes the span between the first and last time when that is longer', () => {
    const stops = [p('a', 0, '08:00'), p('b', 0.1), p('c', 0.2, '20:00')];
    expect(estimateDayMinutes(stops)).toBe(12 * 60 + 60);
  });
  it('ignores a single time (no span) and an invalid one', () => {
    expect(estimateDayMinutes([p('a', 0, '08:00'), p('b', 0.1)])).toBeLessThan(200);
    expect(estimateDayMinutes([p('a', 0, 'xx'), p('b', 0.1, 'yy')])).toBeLessThan(200);
  });
});

describe('analyzeDay', () => {
  it('has no hints for a calm day, an empty day and a one-place day', () => {
    expect(analyzeDay([])).toEqual([]);
    expect(analyzeDay([p('a', 0)])).toEqual([]);
    expect(analyzeDay([p('a', 0), p('b', 0.4), p('c', 0.8)])).toEqual([]);
  });
  it('flags more than 7 places, not exactly 7', () => {
    const seven = Array.from({ length: 7 }, (_, i) => p(`s${i}`, i * 0.1));
    expect(analyzeDay(seven).map((h) => h.kind)).not.toContain('overload-stops');
    const eight = Array.from({ length: 8 }, (_, i) => p(`s${i}`, i * 0.1));
    const hint = analyzeDay(eight).find((h) => h.kind === 'overload-stops');
    expect(hint).toMatchObject({ stops: 8, max: 7 });
  });
  it('flags more than 10 estimated hours (here 11 places x 1 h is also over the stop limit)', () => {
    const stops = [p('a', 0, '07:00'), p('b', 0.1), p('c', 0.2, '19:00')]; // 12 h span + 1 h stay = 13 h
    const hint = analyzeDay(stops).find((h) => h.kind === 'overload-hours');
    expect(hint).toMatchObject({ hours: 13, max: 10 });
  });
  it('does not flag exactly 10 hours', () => {
    const stops = [p('a', 0, '08:00'), p('b', 0.1), p('c', 0.2, '17:00')]; // 9 h + 1 h = 10 h
    expect(analyzeDay(stops).map((h) => h.kind)).not.toContain('overload-hours');
  });
  it('flags a transfer over 45 minutes and says between which places', () => {
    const hints = analyzeDay([p('a', 0), p('b', 0.5), p('c', 100)]);
    const long = hints.filter((h) => h.kind === 'long-transfer');
    expect(long).toHaveLength(1);
    expect(long[0]).toMatchObject({ kind: 'long-transfer', fromKey: 'b', toKey: 'c', from: 'B', to: 'C' });
    expect(long[0]!.id).toBe('long-transfer:b:c');
  });
  it('does not flag a transfer of exactly the limit or shorter, nor one it cannot measure', () => {
    expect(analyzeDay([p('a', 0), p('b', 7)]).filter((h) => h.kind === 'long-transfer')).toEqual([]);
    expect(analyzeDay([p('a', 0), at('b'), p('c', 500)]).filter((h) => h.kind === 'long-transfer')).toEqual([]);
  });
  it('lists overload before transfers and gives every hint a distinct id', () => {
    const stops = Array.from({ length: 9 }, (_, i) => p(`s${i}`, i * 60));
    const hints = analyzeDay(stops);
    expect(hints[0]!.kind).toBe('overload-stops');
    expect(new Set(hints.map((h) => h.id)).size).toBe(hints.length);
  });
});

describe('pathKm', () => {
  it('sums the legs and skips places with no location', () => {
    expect(pathKm([p('a', 0), p('b', 2), at('x'), p('c', 5)])).toBeCloseTo(5, 1);
  });
  it('is 0 for none, one, or unlocated places', () => {
    expect(pathKm([])).toBe(0);
    expect(pathKm([p('a', 0)])).toBe(0);
    expect(pathKm([at('a'), at('b')])).toBe(0);
  });
});

describe('nearestNeighbourOrder', () => {
  it('keeps the first place first and walks to the nearest each time', () => {
    const items = [p('a', 0), p('far', 10), p('mid', 4), p('near', 1)];
    expect(nearestNeighbourOrder(items)).toEqual(['a', 'near', 'mid', 'far']);
  });
  it('returns the same order for 0, 1 and already-ordered places', () => {
    expect(nearestNeighbourOrder([])).toEqual([]);
    expect(nearestNeighbourOrder([p('a', 0)])).toEqual(['a']);
    expect(nearestNeighbourOrder([p('a', 0), p('b', 1), p('c', 2)])).toEqual(['a', 'b', 'c']);
  });
  it('breaks ties and equal points by the earlier place in the list', () => {
    const items = [p('a', 0), p('x', 3), p('y', 3), p('z', 3)];
    expect(nearestNeighbourOrder(items)).toEqual(['a', 'x', 'y', 'z']);
  });
  it('keeps a place with no location and a place with a time where they are', () => {
    const items = [p('a', 0), at('nowhere'), p('far', 10), p('timed', 5, '12:00'), p('near', 1)];
    const order = nearestNeighbourOrder(items);
    expect(order[1]).toBe('nowhere');
    expect(order[3]).toBe('timed');
    expect(order).toEqual(['a', 'nowhere', 'near', 'timed', 'far']);
  });
  it('starts from the hotel when the first place cannot move', () => {
    const items = [p('timed', 0, '09:00'), p('far', 10), p('near', 1), p('mid', 4)];
    const [lat, lng] = east(0.5);
    expect(nearestNeighbourOrder(items, { lat, lng })).toEqual(['timed', 'near', 'mid', 'far']);
  });
  it('without a hotel and with an immovable first place, continues from that place', () => {
    const items = [p('timed', 8, '09:00'), p('far', 0), p('near', 7)];
    expect(nearestNeighbourOrder(items)).toEqual(['timed', 'near', 'far']);
  });
  it('is a permutation of the input', () => {
    const items = [p('a', 3), at('b'), p('c', 1), p('d', 9, '10:00'), p('e', 2), p('f', 7)];
    expect([...nearestNeighbourOrder(items)].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('is idempotent: sorting a sorted day changes nothing', () => {
    const items = [p('a', 0), p('far', 10), p('mid', 4), p('near', 1)];
    const once = nearestNeighbourOrder(items);
    const again = nearestNeighbourOrder(once.map((k) => items.find((i) => i.key === k)!));
    expect(again).toEqual(once);
  });
});

describe('proposeProximityOrder', () => {
  it('proposes a shorter order with before and after distances', () => {
    const items = [p('a', 0), p('b', 10), p('c', 1), p('d', 11), p('e', 2)];
    const prop = proposeProximityOrder(items)!;
    expect(prop.before).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(prop.order).not.toEqual(prop.before);
    expect(prop.afterKm).toBeLessThan(prop.beforeKm);
    expect(prop.savedKm).toBeCloseTo(prop.beforeKm - prop.afterKm, 9);
  });
  it('never proposes a longer path than the current one', () => {
    for (let seed = 1; seed <= 25; seed++) {
      let s = seed * 9301;
      const rnd = () => { s = (s * 49297 + 233280) % 233280; return s / 233280; };
      const items = Array.from({ length: 6 }, (_, i) => p(`k${i}`, rnd() * 20));
      const prop = proposeProximityOrder(items);
      if (prop) expect(prop.afterKm).toBeLessThan(prop.beforeKm);
    }
  });
  it('proposes nothing for fewer than three movable places', () => {
    expect(proposeProximityOrder([])).toBeNull();
    expect(proposeProximityOrder([p('a', 0)])).toBeNull();
    expect(proposeProximityOrder([p('a', 0), p('b', 5)])).toBeNull();
    expect(PROXIMITY.MIN_MOVABLE).toBe(3);
  });
  it('proposes nothing when places have no location or all have times', () => {
    expect(proposeProximityOrder([at('a'), at('b'), at('c'), at('d')])).toBeNull();
    expect(proposeProximityOrder([p('a', 0, '09:00'), p('b', 9, '10:00'), p('c', 1, '11:00')])).toBeNull();
  });
  it('proposes nothing when the saving is under 300 m or under 10 %', () => {
    // 0, 0.4, 0.2: the sorted order saves 0.2 km only.
    expect(proposeProximityOrder([p('a', 0), p('b', 0.4), p('c', 0.2)])).toBeNull();
    // a long path where the sort saves 0.5 km of 100 km (0.5 %)
    expect(proposeProximityOrder([p('a', 0), p('b', 50.3), p('c', 50)])).toBeNull();
  });
  it('proposes nothing for equal points', () => {
    expect(proposeProximityOrder([p('a', 1), p('b', 1), p('c', 1), p('d', 1)])).toBeNull();
  });
  it('lists the anchored places', () => {
    const prop = proposeProximityOrder([p('a', 0), at('x'), p('b', 10), p('c', 1), p('d', 11), p('e', 2)])!;
    expect(prop.anchored).toEqual(['x']);
    expect(prop.order[1]).toBe('x');
  });
});

describe('movesToOrder', () => {
  const apply = (current: string[], moves: Array<{ key: string; to: number }>): string[] => {
    const w = [...current];
    for (const m of moves) { w.splice(w.indexOf(m.key), 1); w.splice(m.to, 0, m.key); }
    return w;
  };
  it('turns the current order into the target one place at a time', () => {
    const cur = ['a', 'b', 'c', 'd', 'e'];
    const target = ['a', 'c', 'e', 'b', 'd'];
    expect(apply(cur, movesToOrder(cur, target))).toEqual(target);
  });
  it('is empty for the same order', () => {
    expect(movesToOrder(['a', 'b'], ['a', 'b'])).toEqual([]);
  });
  it('is empty when the lists hold different places or repeat one', () => {
    expect(movesToOrder(['a', 'b'], ['a', 'c'])).toEqual([]);
    expect(movesToOrder(['a', 'b'], ['a'])).toEqual([]);
    expect(movesToOrder(['a', 'b'], ['a', 'a'])).toEqual([]);
  });
  it('undoes itself: applying the moves to the target back to the start restores the day', () => {
    const cur = ['a', 'b', 'c', 'd'];
    const target = ['d', 'c', 'b', 'a'];
    expect(apply(target, movesToOrder(target, cur))).toEqual(cur);
  });
  it('uses at most one move per place', () => {
    const cur = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(movesToOrder(cur, ['f', 'e', 'd', 'c', 'b', 'a']).length).toBeLessThanOrEqual(cur.length);
  });
});

describe('suggestionWhy', () => {
  const centre = { lat: 35, lng: 135 };
  const [lat, lng] = east(0.3);
  const cand = { lat, lng };
  it('is "near" with the closest planned place when one is within walking distance', () => {
    const why = suggestionWhy(cand, [p('far', 8), p('close', 0.2)].map((x) => ({ name: x.name, lat: x.lat, lng: x.lng })), centre);
    expect(why).toMatchObject({ kind: 'near', place: 'CLOSE' });
    if (why.kind === 'near') expect(why.km).toBeLessThan(0.5);
  });
  it('is "room" when nothing is near and the day has fewer than 5 places', () => {
    const day = [p('far', 8)].map((x) => ({ name: x.name, lat: x.lat, lng: x.lng }));
    expect(suggestionWhy(cand, day, centre)).toEqual({ kind: 'room', places: 1 });
    expect(suggestionWhy(cand, [], centre)).toEqual({ kind: 'room', places: 0 });
  });
  it('is "city" with the distance from the centre when the day is full and nothing is near', () => {
    const day = Array.from({ length: ROOM_BELOW }, (_, i) => ({ name: `p${i}`, lat: east(10 + i * 5)[0], lng: east(10 + i * 5)[1] }));
    const why = suggestionWhy(cand, day, centre);
    expect(why.kind).toBe('city');
    if (why.kind === 'city') expect(why.km).toBeGreaterThan(0);
  });
  it('without a location of its own it is room, or city with no distance', () => {
    expect(suggestionWhy({}, [], centre)).toEqual({ kind: 'room', places: 0 });
    const full = Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, lat: 36, lng: 136 + i }));
    expect(suggestionWhy({}, full, centre)).toEqual({ kind: 'city', km: null });
  });
  it('ignores planned places with no location', () => {
    expect(suggestionWhy(cand, [{ name: 'x' }], centre)).toEqual({ kind: 'room', places: 1 });
  });
});
