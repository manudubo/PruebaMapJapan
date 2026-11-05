/**
 * The per-city mini questions that run while the stops are drafted in the background.
 *
 * Order, per city: (A) tastes ("What do you want more of in <city>?"), then (B) hotel. The tastes of a
 * city change its details, so that city's draft is queued the moment its tastes are answered or skipped
 * and not before. The hotel never blocks a draft: it is asked while the stop is already drafting and is
 * attached afterwards (or never, on "Later"). "Skip all" queues every stop that is still held, at once.
 *
 * Pure: no DOM, no network. It only drives a StagedSession (two requests at a time stay the session's rule).
 */

import type { DraftHotel } from './draft';
import type { StagedSession } from './staged';
import { sanitizeTastes } from './tastes';

export type CityStepKind = 'tastes' | 'hotel';

export interface CityStep {
  kind: CityStepKind;
  /** Index of the stop in the route. */
  stop: number;
}

type Session = Pick<StagedSession, 'stops' | 'startStop' | 'setTastes' | 'setHotel'>;

export class CityPlan {
  private cursor: CityStep | null;

  constructor(
    private readonly session: Session,
    /** Tastes already chosen in the general questions: they pre-fill the first card, not a second question. */
    readonly global: readonly string[] = [],
  ) {
    this.cursor = session.stops.length > 0 ? { kind: 'tastes', stop: 0 } : null;
  }

  get step(): CityStep | null {
    return this.cursor;
  }

  get done(): boolean {
    return this.cursor === null;
  }

  /** "Stop n of m" and the city, for the step indicator. */
  get position(): { n: number; of: number; city: string } | null {
    if (!this.cursor) return null;
    return { n: this.cursor.stop + 1, of: this.session.stops.length, city: this.session.stops[this.cursor.stop]!.stop.city_name };
  }

  /** Answer (or, with null, skip) the tastes of the current city and queue its draft. */
  answerTastes(tastes: readonly string[] | null): void {
    const c = this.cursor;
    if (!c || c.kind !== 'tastes') return;
    this.session.setTastes(c.stop, tastes ? sanitizeTastes([...tastes]) : []);
    this.session.startStop(c.stop);
    this.cursor = { kind: 'hotel', stop: c.stop };
  }

  /** Answer (or, with null, "Later") the hotel of the current city. */
  answerHotel(hotel: DraftHotel | null): void {
    const c = this.cursor;
    if (!c || c.kind !== 'hotel') return;
    this.session.setHotel(c.stop, hotel);
    this.cursor = c.stop + 1 < this.session.stops.length ? { kind: 'tastes', stop: c.stop + 1 } : null;
  }

  /** Stop asking: every stop still held starts now, with no tastes and no hotel. */
  skipAll(): void {
    const from = this.cursor ? (this.cursor.kind === 'tastes' ? this.cursor.stop : this.cursor.stop + 1) : this.session.stops.length;
    for (let i = from; i < this.session.stops.length; i++) this.session.startStop(i);
    this.cursor = null;
  }
}
