import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildTripIcs, type CalendarTrip } from './ics';

// EXPORT-02: the server half of contracts/calendar-feed-corpus.json. The browser half is
// frontend/tests/calendar-feed-corpus.test.ts and runs the SAME cases through the twin generator
// (frontend/src/modules/icsExport.ts): both must write exactly `expected`.

interface Case {
  id: string;
  note: string;
  now: string;
  trip: CalendarTrip;
  expected: string[];
}

const corpus = JSON.parse(readFileSync(resolve(__dirname, '../../../contracts/calendar-feed-corpus.json'), 'utf8')) as {
  cases: Case[];
};

describe('calendar feed corpus (server)', () => {
  it('is not empty and covers both id shapes', () => {
    expect(corpus.cases.length).toBeGreaterThanOrEqual(5);
    const ids = corpus.cases.map((c) => c.id);
    expect(ids).toContain('itinerary-with-numeric-ids');
    expect(ids).toContain('itinerary-with-string-ids');
  });

  describe.each(corpus.cases)('$id', (c) => {
    it('writes exactly the pinned document', () => {
      expect(buildTripIcs(c.trip, new Date(c.now)).split('\r\n')).toEqual(c.expected);
    });

    it('never writes a booking reference, whatever the input carries', () => {
      const refs: string[] = [];
      for (const leg of (c.trip.transits ?? []) as unknown as { reference_code?: string | null }[]) {
        if (leg.reference_code) refs.push(leg.reference_code);
      }
      const text = c.expected.join('\n');
      for (const ref of refs) expect(text).not.toContain(ref);
      expect(text).not.toMatch(/reference|PNR|public_slug|00000000-0000/i);
    });
  });
});
