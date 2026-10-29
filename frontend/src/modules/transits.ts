/**
 * Transit legs between two stops of a trip (TRANSIT-01): the pure rules shared by the editor and
 * the viewers. No DOM, no network.
 *
 * Times are wall-clock readings at the place they refer to ("depart Tokyo 09:30, arrive Osaka
 * 12:05"), never converted: the API stores them without a time zone. They travel as
 * `YYYY-MM-DDTHH:MM` (what <input type="datetime-local"> produces) and come back as
 * `YYYY-MM-DD HH:MM:SS`; `toLocalInput` makes both the same.
 *
 * `reference_code` is the owner's booking reference: it is never logged, never put in a title or
 * an aria-label, and the public share payload does not carry it.
 */

import type { ApiTransit, ApiTransitMode } from '@/types';
import { formatIsoDate, isIsoDate } from '@/modules/dates';

export const TRANSIT_MODES: ReadonlyArray<{ value: ApiTransitMode; label: string }> = [
  { value: 'flight', label: 'Flight' },
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'car', label: 'Car' },
  { value: 'ferry', label: 'Ferry' },
  { value: 'other', label: 'Other' },
];

/** The API's column limits (backend/src/validation/schemas.ts). */
export const TRANSIT_LIMITS = { carrier: 100, number: 40, place: 255, reference: 64, notes: 2000 } as const;

export function transitModeLabel(mode: string): string {
  return TRANSIT_MODES.find((m) => m.value === mode)?.label ?? 'Transport';
}

export function isTransitMode(value: unknown): value is ApiTransitMode {
  return TRANSIT_MODES.some((m) => m.value === value);
}

const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;

/**
 * `YYYY-MM-DDTHH:MM` for a stored or typed local time, or '' when it is empty or not a real local
 * date and time. Seconds are dropped (the editor works to the minute). A value with a zone suffix
 * ("Z", "+09:00") is not a wall-clock reading and reads as ''.
 */
export function toLocalInput(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  const m = LOCAL_RE.exec(value.trim());
  if (!m || !isIsoDate(m[1]!) || m[1]!.startsWith('0000-')) return '';
  return `${m[1]}T${m[2]}:${m[3]}`;
}

export interface TransitDraft {
  mode: string;
  carrier: string;
  number: string;
  from_place: string;
  to_place: string;
  /** `YYYY-MM-DDTHH:MM` or ''. */
  depart_at: string;
  arrive_at: string;
  reference_code: string;
  notes: string;
}

export type TransitField = keyof TransitDraft;
export type TransitErrors = Partial<Record<TransitField, string>>;

const textLimit: Array<[TransitField, number]> = [
  ['carrier', TRANSIT_LIMITS.carrier],
  ['number', TRANSIT_LIMITS.number],
  ['from_place', TRANSIT_LIMITS.place],
  ['to_place', TRANSIT_LIMITS.place],
  ['reference_code', TRANSIT_LIMITS.reference],
  ['notes', TRANSIT_LIMITS.notes],
];

/**
 * Client-side mirror of CreateTransitSchema (blocking problems) plus, apart, notes that do not
 * block saving. Same date rules as the rest of the editor: a real calendar date, and the end not
 * before the start (equal is fine, like a one-day stop).
 */
export function validateTransitFields(
  f: TransitDraft,
  trip?: { start_date: string | null; end_date: string | null },
): { errors: TransitErrors; warnings: TransitErrors } {
  const errors: TransitErrors = {};
  const warnings: TransitErrors = {};

  if (!isTransitMode(f.mode)) errors.mode = 'Choose the kind of transport.';
  for (const [field, max] of textLimit) {
    if (f[field].length > max) errors[field] = `Keep it under ${max} characters.`;
  }

  const depart = f.depart_at.trim();
  const arrive = f.arrive_at.trim();
  if (depart && !toLocalInput(depart)) errors.depart_at = 'Enter a valid departure date and time.';
  if (arrive && !toLocalInput(arrive)) errors.arrive_at = 'Enter a valid arrival date and time.';
  if (!errors.depart_at && !errors.arrive_at && depart && arrive && toLocalInput(arrive) < toLocalInput(depart)) {
    errors.arrive_at = 'Arrival cannot be before departure.';
  }

  // Not blocking (the API does not enforce it): a leg that leaves before the trip starts or
  // arrives after it ends is usually a typo, but also a legitimate flight home the next morning.
  if (trip && !errors.depart_at && depart) {
    const day = toLocalInput(depart).slice(0, 10);
    if ((trip.start_date && day < trip.start_date) || (trip.end_date && day > trip.end_date)) {
      warnings.depart_at = 'This is outside the trip dates.';
    }
  }
  if (trip && !errors.arrive_at && arrive) {
    const day = toLocalInput(arrive).slice(0, 10);
    if ((trip.start_date && day < trip.start_date) || (trip.end_date && day > trip.end_date)) {
      warnings.arrive_at = 'This is outside the trip dates.';
    }
  }
  return { errors, warnings };
}

/** Plain-language messages for the `issues` of a 422 from the transit endpoints, by draft field. */
export function mapTransitIssues(issues: ReadonlyArray<{ path: string; message: string }> | undefined): TransitErrors {
  const out: TransitErrors = {};
  for (const issue of issues ?? []) {
    const field = issue.path.split('.')[0] as string;
    if (field === 'arrive_at' && !out.arrive_at) out.arrive_at = 'Arrival cannot be before departure.';
    else if (field === 'depart_at' && !out.depart_at) out.depart_at = 'Enter a valid departure date and time.';
    else if (field === 'mode' && !out.mode) out.mode = 'Choose the kind of transport.';
    else if (field in LABELS && !out[field as TransitField]) out[field as TransitField] = `Check the ${LABELS[field]}.`;
  }
  return out;
}

const LABELS: Record<string, string> = {
  carrier: 'carrier',
  number: 'number',
  from_place: 'departure place',
  to_place: 'arrival place',
  reference_code: 'booking reference',
  notes: 'notes',
};

// ---------------------------------------------------------------------------
// Reading legs
// ---------------------------------------------------------------------------

/** Legs ordered the way the route reads: order_index, then id. A copy. */
export function sortTransits<T extends Pick<ApiTransit, 'order_index' | 'id'>>(legs: readonly T[]): T[] {
  return [...legs].sort((a, b) => a.order_index - b.order_index || Number(a.id) - Number(b.id) || a.id.localeCompare(b.id));
}

/** "Sun 1 Mar" for a stored local time; '' when unusable. */
function dayLabel(local: string): string {
  return formatIsoDate(local.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' }, 'en-GB');
}

/**
 * When a leg runs, as text: "Sun 1 Mar, 09:30 to 11:45", "Sun 1 Mar, 22:00 to Mon 2 Mar, 06:10",
 * "Sun 1 Mar, 09:30" (departure only), "Arrives Sun 1 Mar, 11:45", or '' with no times.
 * Wall-clock readings, so no duration is derived (the stops may sit in different time zones).
 */
export function describeTransitTimes(leg: Pick<ApiTransit, 'depart_at' | 'arrive_at'>): string {
  const dep = toLocalInput(leg.depart_at);
  const arr = toLocalInput(leg.arrive_at);
  const part = (v: string): string => `${dayLabel(v)}, ${v.slice(11)}`;
  if (dep && arr) {
    return dep.slice(0, 10) === arr.slice(0, 10) ? `${part(dep)} to ${arr.slice(11)}` : `${part(dep)} to ${part(arr)}`;
  }
  if (dep) return part(dep);
  if (arr) return `Arrives ${part(arr)}`;
  return '';
}

/** "Flight JL 082" / "Hikari 503" / "Train": what the leg is called. */
export function describeTransitName(leg: Pick<ApiTransit, 'mode' | 'carrier' | 'number'>): string {
  const mode = transitModeLabel(leg.mode);
  const carrier = (leg.carrier ?? '').trim();
  const number = (leg.number ?? '').trim();
  const name = [carrier, number].filter(Boolean).join(' ');
  if (!name) return mode;
  return `${mode} ${name}`;
}

// ---------------------------------------------------------------------------
// The trip viewer
// ---------------------------------------------------------------------------

/** One leg as the viewers show it: plain strings, no markup. '' means "nothing to show". */
export interface TransitLegView {
  id: string;
  mode: ApiTransitMode;
  /** "Train Hikari 503" */
  name: string;
  /** "Tokyo to Kyoto" */
  route: string;
  /** Position in the route (0-based) of the stop the leg leaves / reaches. */
  fromIndex: number;
  toIndex: number;
  /** "Tokyo Station to Kyoto Station" */
  places: string;
  /** "Sun 1 Mar, 09:30 to 11:45" */
  when: string;
  /** Owner only: the API leaves it out of the public payload. */
  reference: string;
  notes: string;
}

/**
 * The legs of a trip for display, in route order (by the stop they leave, then their own order).
 * `destinations` must be in the order the viewer lists them. A leg whose stop is not in the list is
 * skipped; an unknown mode reads as "Other".
 */
export function transitLegViews(
  legs: readonly ApiTransit[] | undefined,
  destinations: ReadonlyArray<{ id: string | number; city_name: string }>,
): TransitLegView[] {
  const index = new Map(destinations.map((d, i) => [String(d.id), i]));
  const out: TransitLegView[] = [];
  for (const t of sortTransits(legs ?? [])) {
    const fromIndex = index.get(String(t.from_destination_id));
    const toIndex = index.get(String(t.to_destination_id));
    if (fromIndex === undefined || toIndex === undefined) continue;
    const mode: ApiTransitMode = isTransitMode(t.mode) ? t.mode : 'other';
    const fromPlace = (t.from_place ?? '').trim();
    const toPlace = (t.to_place ?? '').trim();
    out.push({
      id: String(t.id),
      mode,
      name: describeTransitName({ mode, carrier: t.carrier, number: t.number }),
      route: `${destinations[fromIndex]!.city_name} to ${destinations[toIndex]!.city_name}`,
      fromIndex,
      toIndex,
      places: fromPlace && toPlace ? `${fromPlace} to ${toPlace}` : fromPlace || toPlace,
      when: describeTransitTimes(t),
      reference: (t.reference_code ?? '').trim(),
      notes: (t.notes ?? '').trim(),
    });
  }
  // Array.prototype.sort is stable: legs from one stop keep their own order.
  return out.sort((a, b) => a.fromIndex - b.fromIndex);
}
