import { describe, it, expect } from 'vitest';
import { buildTripIcs, countIcsEvents, escapeIcsText, foldIcsLine, type CalendarTrip } from './ics';

const NOW = new Date(Date.UTC(2026, 0, 5, 8, 9, 10));

const trip = (over: Partial<CalendarTrip> = {}): CalendarTrip => ({
  name: 'Japan 2026',
  destinations: [
    {
      id: 1, city_name: 'Tokyo', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-25', lat: '35.68', lng: '139.76', order_index: 0,
      days: [{ date: '2026-02-22', order_index: 0, activities: [{ id: 9, name: 'Senso-ji', lat: null, lng: null, notes: null, is_optional: false, is_generic: false, maps_url: null, order_index: 0, time: '09:30' }] }],
    },
  ],
  ...over,
});

describe('escapeIcsText / foldIcsLine', () => {
  it('escapes backslash, semicolon, comma and newlines, and drops control characters', () => {
    expect(escapeIcsText('a\\b;c,d\ne\r\nf\u0000g')).toBe('a\\\\b\\;c\\,d\\ne\\nfg');
  });
  it('folds at 75 octets, never inside a multibyte character, and round-trips', () => {
    const line = 'SUMMARY:' + '東京'.repeat(40);
    const parts = foldIcsLine(line).split('\r\n');
    const enc = new TextEncoder();
    for (const p of parts) expect(enc.encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(line);
  });
});

describe('buildTripIcs (feed document)', () => {
  it('is a CRLF PUBLISH calendar with the refresh hints a subscriber reads', () => {
    const ics = buildTripIcs(trip(), NOW);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of ['METHOD:PUBLISH', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', 'X-WR-CALNAME:Japan 2026']) {
      expect(ics).toContain(`${line}\r\n`);
    }
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('keeps UIDs stable and the document byte-identical for the same input and time', () => {
    const uids = (s: string) => s.match(/^UID:.*$/gm);
    expect(uids(buildTripIcs(trip(), NOW))).toEqual(uids(buildTripIcs(trip(), new Date(0))));
    expect(buildTripIcs(trip(), NOW)).toBe(buildTripIcs(trip(), NOW));
  });

  it('puts only floating local times and dates in events: no zone, no UTC time', () => {
    const ics = buildTripIcs(trip(), NOW);
    expect(ics).toContain('DTSTART:20260222T093000\r\nDTEND:20260222T103000');
    expect(ics).not.toMatch(/DTSTART:\d{8}T\d{6}Z/);
    expect(ics).not.toContain('TZID');
  });

  it('writes a leg without its booking reference, even if the caller passes one by mistake', () => {
    const withRef = trip({
      transits: [
        { id: 3, from_destination_id: 1, to_destination_id: 1, mode: 'flight', carrier: 'ANA', number: '12', from_place: 'HND', to_place: 'ITM', depart_at: '2026-02-25 08:00:00', arrive_at: null, notes: null, order_index: 0, reference_code: 'PNR-SECRET' } as never,
      ],
    });
    const ics = buildTripIcs(withRef, NOW);
    expect(ics).toContain('SUMMARY:Flight: HND to ITM');
    expect(ics).not.toContain('PNR-SECRET');
  });

  it('counts events, and an empty trip is a valid empty calendar', () => {
    expect(countIcsEvents(trip())).toBe(2);
    expect(countIcsEvents(trip({ destinations: [] }))).toBe(0);
    expect(buildTripIcs(trip({ destinations: [] }), NOW)).toContain('END:VCALENDAR');
  });
});
