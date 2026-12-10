// WP-09: the destination clock. Fixed instants, never "now"; the home zones include ones with daylight saving
// (Madrid, New York, Sydney) and a half-hour one (Kolkata). Tokyo has no daylight saving: its offset is always 9 h.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clockText, formatDifference, readClock, startMinuteTicker, zoneOffsetMinutes } from '@/modules/tripClock';
import { setLocale } from '@/i18n/locale';

const TOKYO = 'Asia/Tokyo';
const at = (iso: string): Date => new Date(iso);
const read = (iso: string, home: string | null) => readClock(at(iso), TOKYO, home, 'en-GB')!;

describe('zoneOffsetMinutes', () => {
  it('knows Tokyo is +9 all year and follows the daylight saving of other zones', () => {
    expect(zoneOffsetMinutes(at('2026-01-15T00:00:00Z'), TOKYO)).toBe(540);
    expect(zoneOffsetMinutes(at('2026-07-15T00:00:00Z'), TOKYO)).toBe(540);
    expect(zoneOffsetMinutes(at('2026-01-15T00:00:00Z'), 'Europe/Madrid')).toBe(60);
    expect(zoneOffsetMinutes(at('2026-07-15T00:00:00Z'), 'Europe/Madrid')).toBe(120);
    expect(zoneOffsetMinutes(at('2026-03-01T00:00:00Z'), 'Asia/Kolkata')).toBe(330);
  });

  it('is exact to the second around a change (Madrid moves to summer time at 01:00 UTC on 29 March 2026)', () => {
    expect(zoneOffsetMinutes(at('2026-03-29T00:59:59Z'), 'Europe/Madrid')).toBe(60);
    expect(zoneOffsetMinutes(at('2026-03-29T01:00:00Z'), 'Europe/Madrid')).toBe(120);
  });
});

describe('readClock and the difference with home', () => {
  it('shows the Tokyo wall clock', () => {
    expect(read('2026-03-01T12:40:00Z', 'Europe/Madrid').time).toBe('21:40');
    expect(read('2026-03-01T15:05:00Z', 'Europe/Madrid').time).toBe('00:05');
  });

  it.each([
    ['Madrid in winter', '2026-03-01T12:00:00Z', 'Europe/Madrid', 480],
    ['Madrid in summer time', '2026-03-30T12:00:00Z', 'Europe/Madrid', 420],
    ['Madrid, the minute before the change', '2026-03-29T00:59:00Z', 'Europe/Madrid', 480],
    ['Madrid, the minute of the change', '2026-03-29T01:00:00Z', 'Europe/Madrid', 420],
    ['New York in winter', '2026-03-01T12:00:00Z', 'America/New_York', 840],
    ['New York after its change (8 March)', '2026-03-09T12:00:00Z', 'America/New_York', 780],
    ['Kolkata, a half hour zone', '2026-03-01T12:00:00Z', 'Asia/Kolkata', 210],
    ['Sydney in its summer: Tokyo is behind', '2026-02-10T12:00:00Z', 'Australia/Sydney', -120],
    ['Tokyo itself', '2026-03-01T12:00:00Z', 'Asia/Tokyo', 0],
  ])('%s', (_label, iso, home, minutes) => {
    expect(read(iso, home).deltaMinutes).toBe(minutes);
  });

  it('gives nothing for a destination zone the browser does not know, and a bare time for an unknown home', () => {
    expect(readClock(at('2026-03-01T12:00:00Z'), 'Not/AZone', 'Europe/Madrid', 'en-GB')).toBeNull();
    const bare = read('2026-03-01T12:00:00Z', null);
    expect(Number.isNaN(bare.deltaMinutes)).toBe(true);
    expect(clockText(bare, 'Japan')).toBe('Japan 21:00');
    expect(readClock(at('2026-03-01T12:00:00Z'), TOKYO, 'Bogus/Zone', 'en-GB')!.deltaMinutes).toBeNaN();
  });
});

describe('the sentence', () => {
  beforeEach(() => setLocale('en'));
  afterEach(() => setLocale('en'));

  it('says ahead, behind and the same, in words', () => {
    expect(clockText(read('2026-03-01T12:40:00Z', 'Europe/Madrid'), 'Japan')).toBe('Japan 21:40, 8 h ahead of you');
    expect(clockText(read('2026-03-30T12:40:00Z', 'Europe/Madrid'), 'Japan')).toBe('Japan 21:40, 7 h ahead of you');
    expect(clockText(read('2026-03-01T12:00:00Z', 'Asia/Kolkata'), 'Japan')).toBe('Japan 21:00, 3 h 30 min ahead of you');
    expect(clockText(read('2026-02-10T12:00:00Z', 'Australia/Sydney'), 'Japan')).toBe('Japan 21:00, 2 h behind you');
    expect(clockText(read('2026-03-01T12:00:00Z', TOKYO), 'Japan')).toBe('Japan 21:00, the same time as you');
  });

  it('names the place of any country, not just Japan', () => {
    const lisbon = readClock(at('2026-07-01T20:40:00Z'), 'Europe/Lisbon', 'Europe/Madrid', 'en-GB')!;
    expect(lisbon.time).toBe('21:40');
    expect(clockText(lisbon, 'Portugal')).toBe('Portugal 21:40, 1 h behind you');
    const ny = readClock(at('2026-03-01T12:00:00Z'), 'America/New_York', 'Europe/Madrid', 'en-GB')!;
    expect(clockText(ny, 'United States')).toBe('United States 07:00, 6 h behind you');
    setLocale('es');
    expect(clockText(lisbon, 'Portugal')).toBe('Portugal 21:40, 1 h menos que tu hora');
    const same = readClock(at('2026-03-01T12:00:00Z'), 'Europe/Lisbon', 'Europe/Lisbon', 'es-ES')!;
    expect(clockText(same, 'Portugal')).toBe('Portugal 12:00, la misma hora que la tuya');
  });

  it('formats a difference of under an hour', () => {
    expect(formatDifference(45)).toBe('45 min');
    expect(formatDifference(-90)).toBe('1 h 30 min');
  });

  it('speaks Spanish too', () => {
    setLocale('es');
    expect(clockText(read('2026-03-01T12:40:00Z', 'Europe/Madrid'), 'Japón')).toBe('Japón 21:40, 8 h más que tu hora');
    expect(clockText(read('2026-02-10T12:00:00Z', 'Australia/Sydney'), 'Japón')).toBe('Japón 21:00, 2 h menos que tu hora');
  });
});

describe('startMinuteTicker', () => {
  function fakeDoc(state: 'visible' | 'hidden' = 'visible') {
    const listeners = new Set<() => void>();
    return {
      visibilityState: state as DocumentVisibilityState,
      addEventListener: (_type: string, fn: () => void) => { listeners.add(fn); },
      removeEventListener: (_type: string, fn: () => void) => { listeners.delete(fn); },
      set(next: DocumentVisibilityState) {
        this.visibilityState = next;
        listeners.forEach((fn) => fn());
      },
      count: () => listeners.size,
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at('2026-03-01T12:00:30Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('ticks now and at the start of every minute while the page is visible', () => {
    const doc = fakeDoc();
    const tick = vi.fn();
    const stop = startMinuteTicker(tick, Date.now, doc);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(29_000);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_100); // 12:01:00 reached
    expect(tick).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(tick).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(300_000);
    expect(tick).toHaveBeenCalledTimes(3);
    expect(doc.count()).toBe(0);
  });

  it('runs no timer while hidden and catches up at once when shown again', () => {
    const doc = fakeDoc();
    const tick = vi.fn();
    startMinuteTicker(tick, Date.now, doc);
    doc.set('hidden');
    vi.advanceTimersByTime(10 * 60_000);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    doc.set('visible');
    expect(tick).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('does not start a timer on a page that opens hidden', () => {
    const tick = vi.fn();
    startMinuteTicker(tick, Date.now, fakeDoc('hidden'));
    expect(tick).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
