import { t } from '@/i18n';
import DOMPurify from 'dompurify';
import type { ApiDestination, ApiTrip, Activity } from '@/types';
import { daysBetween, toIsoDate } from './dates';
import { sortDestinationsChronologically } from './destinationOrder';
import { apiDestinationToCityData } from './tripAdapter';
import { formatShortRange, summarizeTrip } from './tripView';
import { escapeHtml } from './utils';

/**
 * F7: the card above the trip on trip.html.
 *
 *  - active   : "Today in <city>" with the day's activities (the stop whose dates contain today);
 *  - upcoming : "Trip starts in N days" (or "tomorrow") and the first stop;
 *  - past / undated / a gap between stops: no card.
 *
 * Time zone convention (the same as modules/dates.ts, countdown.ts and summarizeTrip): trip and
 * stop dates are zone-less calendar days and "today" is the viewer's LOCAL calendar day
 * (`toIsoDate(now)`), never `toISOString()`, which is UTC and shows tomorrow's card in the evening
 * anywhere west of Greenwich. Day counts are calendar differences (`daysBetween`), never
 * millisecond maths, so a DST change cannot move them. The card is rendered once at load and is
 * deliberately static (no timer, no aria-live): the live days/hours/minutes countdown is in the
 * overview, and a screen reader is not interrupted by this one.
 */

export type TodayCardState = 'active' | 'upcoming' | 'hidden';

const CALENDAR_ICON =
  '<svg class="today-card-icon" aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

/** The stop whose dates contain `today` (YYYY-MM-DD), in visiting order; null in a gap or when undated. */
export function findActiveStop(trip: ApiTrip, today: string): ApiDestination | null {
  for (const d of sortDestinationsChronologically(trip.destinations ?? [])) {
    if (d.start_date && d.end_date && d.start_date <= today && today <= d.end_date) return d;
  }
  return null;
}

/** The first stop of a trip that has not started: earliest dated stop, else the first one in order. */
export function findFirstStop(trip: ApiTrip): ApiDestination | null {
  const sorted = sortDestinationsChronologically(trip.destinations ?? []);
  return sorted.find((d) => d.start_date || d.end_date) ?? sorted[0] ?? null;
}

export function todayCardState(trip: ApiTrip, now: Date): TodayCardState {
  const phase = summarizeTrip(trip, now).phase;
  if (phase === 'upcoming') return 'upcoming';
  if (phase === 'active' && findActiveStop(trip, toIsoDate(now))) return 'active';
  return 'hidden';
}

function activitiesForToday(stop: ApiDestination, today: string): Activity[] {
  const data = apiDestinationToCityData(stop);
  const exact = data.days[today];
  if (exact) return exact.activities;
  // Days saved without a date are keyed by id: the n-th of them is the n-th day of the stay. A day that
  // has a real date for another day is never shown as today's.
  const offset = stop.start_date ? daysBetween(stop.start_date, today) : null;
  const key = offset === null ? undefined : Object.keys(data.days)[offset];
  return key && !/^\d{4}-\d{2}-\d{2}/.test(key) ? (data.days[key]?.activities ?? []) : [];
}

function activeHtml(stop: ApiDestination, today: string): string {
  const acts = activitiesForToday(stop, today);
  const items = acts.length
    ? acts.map((a) => `<li>${escapeHtml(a.name)}</li>`).join('')
    : `<li>${escapeHtml(t('todayCard.none'))}</li>`;
  return `<div class="today-card"><h2>${escapeHtml(t('todayCard.today', { city: stop.city_name }))}</h2><ul class="today-activities">${items}</ul></div>`;
}

function upcomingHtml(trip: ApiTrip, daysUntil: number): string {
  const title = daysUntil === 1 ? t('todayCard.startsTomorrow') : t('todayCard.startsIn', { n: daysUntil });
  const first = findFirstStop(trip);
  const dates = first ? formatShortRange(first.start_date, first.end_date) : '';
  const line = first
    ? `<p class="today-widget-line">${escapeHtml(dates ? t('todayCard.firstStopDates', { city: first.city_name, dates }) : t('todayCard.firstStop', { city: first.city_name }))}</p>`
    : '';
  return `<div class="today-card today-card-upcoming">${CALENDAR_ICON}<h2>${escapeHtml(title)}</h2>${line}</div>`;
}

/** Fill (or hide) `el` for `trip` as of `now`. */
export function renderTodayCard(el: HTMLElement, trip: ApiTrip, now: Date = new Date()): TodayCardState {
  const state = todayCardState(trip, now);
  if (state === 'hidden') {
    el.hidden = true;
    el.innerHTML = '';
    return state;
  }
  const today = toIsoDate(now);
  const html =
    state === 'active'
      ? activeHtml(findActiveStop(trip, today)!, today)
      : upcomingHtml(trip, summarizeTrip(trip, now).daysUntil ?? 0);
  el.innerHTML = DOMPurify.sanitize(html);
  el.hidden = false;
  return state;
}
