/**
 * Edits the person makes to the route at the checkpoint (between the outline and the details): remove a
 * stop, change its dates, add a note. Dates follow the trip editor's rules (its own overlap and date
 * functions): a stop may share a boundary day with the next one but never overlap, and everything stays
 * inside the requested range. The order is chronological, as everywhere else in the app
 * (modules/destinationOrder.ts), so there is no separate reorder: the order is the dates.
 *
 * Pure: no DOM. Every function returns a new outline.
 */

import { t } from '@/i18n';
import { daysBetween } from '@/modules/dates';
import { findDestinationOverlap, isStorableDate } from '@/modules/destinationOrder';
import { DRAFT_LIMITS, type DraftWindow } from './draft';
import { MAX_STOP_NOTE_CHARS, type Outline } from './outline';
import { plainText } from './prompt';

/** The AI may be asked to adjust the route this many times. */
export const MAX_ADJUSTMENTS = 2;

export type RouteEdit = { ok: true; outline: Outline } | { ok: false; message: string };

export function removeStop(o: Outline, index: number): RouteEdit {
  if (index < 0 || index >= o.stops.length) return { ok: false, message: t('ai.routeEdit.gone') };
  if (o.stops.length === 1) return { ok: false, message: t('ai.routeEdit.keepOne') };
  return { ok: true, outline: { ...o, stops: o.stops.filter((_, i) => i !== index) } };
}

/** Why these dates are not allowed for stop `index`, or null when they are. */
export function dateProblem(o: Outline, index: number, start: string, end: string, window: DraftWindow): string | null {
  if (!start) return t('ai.routeEdit.firstMissing');
  if (!isStorableDate(start)) return t('ai.routeEdit.firstInvalid');
  if (!end) return t('ai.routeEdit.lastMissing');
  if (!isStorableDate(end)) return t('ai.routeEdit.lastInvalid');
  if (end < start) return t('ai.routeEdit.lastBeforeFirst');
  if (start < window.start || end > window.end) return t('ai.routeEdit.outside', { start: window.start, end: window.end });
  if ((daysBetween(start, end) ?? 0) + 1 > DRAFT_LIMITS.daysPerDestination) return t('ai.routeEdit.tooLong', { n: DRAFT_LIMITS.daysPerDestination });
  const siblings = o.stops.filter((_, i) => i !== index);
  const clash = findDestinationOverlap(start, end, siblings);
  if (clash) return t('ai.routeEdit.overlap', { city: clash.city_name, start: clash.start_date, end: clash.end_date });
  return null;
}

export function setStopDates(o: Outline, index: number, start: string, end: string, window: DraftWindow): RouteEdit {
  const message = dateProblem(o, index, start, end, window);
  if (message) return { ok: false, message };
  const stops = o.stops.map((s, i) => (i === index ? { ...s, start_date: start, end_date: end } : s));
  stops.sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : a.end_date < b.end_date ? -1 : a.end_date > b.end_date ? 1 : 0));
  return { ok: true, outline: { ...o, stops } };
}

export function setStopNote(o: Outline, index: number, note: string): Outline {
  const clean = plainText(note, MAX_STOP_NOTE_CHARS);
  return { ...o, stops: o.stops.map((s, i) => (i === index ? { ...s, note: clean || undefined } : s)) };
}

const key = (s: { city_name: string; start_date: string; end_date: string }): string => `${s.city_name}|${s.start_date}|${s.end_date}`;

/** True when the route differs from the AI's (a stop removed or re-dated): then asking the AI to adjust makes sense. */
export function routeChanged(original: Outline, current: Outline): boolean {
  if (original.stops.length !== current.stops.length) return true;
  return original.stops.some((s, i) => key(s) !== key(current.stops[i]!));
}

/** Carry the notes written on `before` onto `after` (an adjusted route) by city name. */
export function carryNotes(before: Outline, after: Outline): Outline {
  const notes = new Map(before.stops.filter((s) => s.note).map((s) => [s.city_name.toLowerCase(), s.note!]));
  return { ...after, stops: after.stops.map((s) => (notes.has(s.city_name.toLowerCase()) ? { ...s, note: notes.get(s.city_name.toLowerCase())! } : s)) };
}
