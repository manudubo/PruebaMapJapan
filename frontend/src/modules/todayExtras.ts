/**
 * What the change queue (WP-11, modules/changeQueue/) adds to the Today card, as types only: the card (todayNowCard.ts, in the
 * page's entry chunk) knows this shape and nothing of the queue, whose code is a lazy chunk that is loaded after the trip is
 * on screen. With the queue off, or before it has loaded, there are no extras and the card is the one of WP-09.
 */
import type { Activity, ApiDestination, ApiTrip } from '@/types';

export interface TodayDraw {
  trip: ApiTrip;
  stop: ApiDestination;
  /** The day shown: the date, or the id of an undated day. */
  dayKey: string;
  /** The day's label as the card shows it. */
  dayLabel: string;
  /** Date of today, YYYY-MM-DD. */
  today: string;
  activities: readonly Activity[];
  /** The place the card calls "up next", if any. */
  next: { index: number; activity: Activity } | null;
}

/** Changes of the person that are not on the server yet, as the card shows them. */
export interface TodayOverlay {
  /** "Waiting to send", in the page's language (the card carries no queue text of its own). */
  waitingLabel: string;
  /** Places waiting to be sent, for the day shown, in the order they were made. */
  places: ReadonlyArray<{ name: string }>;
  /** A note waiting to be sent, by activity id. */
  notes: Readonly<Record<string, string>>;
}

export interface TodayExtras {
  /** A node appended after the day's list on every draw (the quick actions), or null. */
  render(draw: TodayDraw): Node | null;
  /** What is waiting for the day shown; read on every draw. */
  overlay(draw: TodayDraw): TodayOverlay;
}
