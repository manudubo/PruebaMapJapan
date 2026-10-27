/**
 * The trip a model drafted, checked before anyone sees it (docs/design/AI-ITINERARY-BYOK.md, section 8).
 *
 * Model output is untrusted input. This module is the browser half of the contract; the server
 * (backend/src/validation/import.ts, POST /api/trips/import) is the authority and checks again with the
 * same field rules. contracts/ai-draft-corpus.json holds both sides to the same verdicts.
 *
 * What it does, in order:
 *  - rebuilds the draft from known keys only (nothing the model adds survives), so no field it was not
 *    asked for can reach the preview or the API;
 *  - cleans every string (control and invisible characters out, length clamped to what the API stores);
 *  - rejects drafts that are too big (destinations, days, activities) or whose dates do not fit together
 *    (a day outside its destination, a destination outside the trip or the requested window, two
 *    overlapping destinations). Dates are never repaired;
 *  - clamps coordinates: out of range, (0,0), or far from the stop they belong to become "no
 *    coordinates" and say so in `warnings`. A place is never moved.
 *
 * Pure: no DOM, no network. The text it returns is rendered with textContent only.
 */

import { haversineKm, MAX_PLACE_DISTANCE_KM } from '../placeScope';

/** Same caps as backend/src/validation/import.ts (IMPORT_LIMITS). */
export const DRAFT_LIMITS = {
  destinations: 20,
  daysPerDestination: 31,
  activitiesPerDay: 12,
  totalDays: 120,
  totalActivities: 600,
} as const;

/** Column sizes (backend/src/validation/schemas.ts); notes has no column cap, this one keeps the preview readable. */
export const FIELD_MAX = { name: 255, city: 255, country: 100, label: 255, notes: 1000, description: 2000 } as const;

export interface DraftActivity {
  name: string;
  time: string | null;
  notes: string | null;
  is_optional: boolean;
  lat: number | null;
  lng: number | null;
}

export interface DraftDay {
  date: string;
  label: string | null;
  activities: DraftActivity[];
}

export interface DraftHotel {
  name: string;
  lat: number | null;
  lng: number | null;
}

export interface DraftDestination {
  city_name: string;
  country: string;
  start_date: string | null;
  end_date: string | null;
  lat: number | null;
  lng: number | null;
  hotel: DraftHotel | null;
  days: DraftDay[];
}

/** Body of POST /api/trips/import. */
export interface TripDraft {
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  countries: string[];
  destinations: DraftDestination[];
}

/** A place or field the checker changed or doubts. `path` is dotted (destinations.0.days.1.activities.2). */
export interface DraftWarning {
  path: string;
  message: string;
}

export type DraftResult =
  | { ok: true; draft: TripDraft; warnings: DraftWarning[] }
  | { ok: false; errors: string[] };

export interface DraftWindow {
  /** First and last date the person asked for (YYYY-MM-DD). The draft must stay inside. */
  start: string;
  end: string;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Control characters (NUL, tabs, newlines) become spaces; invisible formatting characters (bidi overrides, zero-width) are removed. */
const CONTROL = /[\p{Cc}\u2028\u2029]/gu;
const FORMAT = /\p{Cf}/gu;

/** A string the API can store: invisible characters out, whitespace collapsed, trimmed, at most `max` code points. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v.normalize('NFC').replace(FORMAT, '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join('').trim();
}

/** Free text that may keep line breaks (notes): same cleaning, newlines kept as single line feeds. */
export function cleanNotes(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(FORMAT, '')
    .replace(CONTROL, (c) => (c === '\n' ? c : ' '))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join('').trim();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A real calendar day, year 0001..9999 (the API refuses year 0000), exactly YYYY-MM-DD. */
export function isCalendarDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000-')) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function parseCoord(v: unknown, limit: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > limit) return null;
  return Math.round(n * 1e6) / 1e6;
}

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function normalizeTime(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(v.trim());
  if (!m) return null;
  const t = `${m[1]!.padStart(2, '0')}:${m[2]}`;
  return CLOCK.test(t) ? t : null;
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------

interface Located {
  lat: number | null;
  lng: number | null;
}

/**
 * The pair a model gave, or null/null with a warning. Both axes must be in range, (0,0) is the
 * "unknown" a model prints when it has no idea, and with an anchor (the stop) a point farther than
 * the editor's own place radius is dropped instead of drawn somewhere wrong.
 */
function clampPoint(
  rawLat: unknown,
  rawLng: unknown,
  anchor: Located | null,
  path: string,
  what: string,
  warnings: DraftWarning[],
): Located {
  const none: Located = { lat: null, lng: null };
  if ((rawLat === undefined || rawLat === null) && (rawLng === undefined || rawLng === null)) return none;
  const lat = parseCoord(rawLat, 90);
  const lng = parseCoord(rawLng, 180);
  if (lat === null || lng === null) {
    warnings.push({ path, message: `${what}: the coordinates were not valid and were removed.` });
    return none;
  }
  if (lat === 0 && lng === 0) {
    warnings.push({ path, message: `${what}: the coordinates were 0,0 (unknown) and were removed.` });
    return none;
  }
  if (anchor && anchor.lat !== null && anchor.lng !== null) {
    const km = haversineKm({ lat, lng }, { lat: anchor.lat, lng: anchor.lng });
    if (km > MAX_PLACE_DISTANCE_KM) {
      warnings.push({
        path,
        message: `${what}: the coordinates were ${Math.round(km)} km from the stop (more than ${MAX_PLACE_DISTANCE_KM} km) and were removed.`,
      });
      return none;
    }
  }
  return { lat, lng };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Parse the JSON a model returned: plain JSON, or JSON wrapped in a Markdown code fence. */
export function parseModelJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let body = text.trim();
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(body);
  if (fence) body = fence[1]!.trim();
  try {
    return { ok: true, value: JSON.parse(body) as unknown };
  } catch {
    return { ok: false, error: 'The answer was not valid JSON.' };
  }
}

function countryCodes(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const c of v) {
    const code = typeof c === 'string' ? c.trim().toUpperCase() : '';
    if (/^[A-Z]{2}$/.test(code) && !out.includes(code)) out.push(code);
    if (out.length >= 30) break;
  }
  return out;
}

/**
 * Check a parsed model answer against the contract. `window` is the date range the person asked for;
 * a draft whose dates leave it is rejected, not trimmed.
 */
export function validateDraft(raw: unknown, window: DraftWindow): DraftResult {
  const errors: string[] = [];
  const warnings: DraftWarning[] = [];

  if (!isRecord(raw)) return { ok: false, errors: ['The answer is not a trip (expected a JSON object).'] };
  const rawDests = raw['destinations'];
  if (!Array.isArray(rawDests) || rawDests.length === 0) {
    return { ok: false, errors: ['The answer has no destinations.'] };
  }
  if (rawDests.length > DRAFT_LIMITS.destinations) {
    return { ok: false, errors: [`The answer has more than ${DRAFT_LIMITS.destinations} destinations.`] };
  }

  const name = cleanText(raw['name'], FIELD_MAX.name);
  if (!name) errors.push('The trip has no name.');

  let tripStart: string | null = null;
  let tripEnd: string | null = null;
  if (raw['start_date'] != null) {
    if (isCalendarDate(raw['start_date'])) tripStart = raw['start_date'];
    else errors.push('The trip start date is not a valid date.');
  }
  if (raw['end_date'] != null) {
    if (isCalendarDate(raw['end_date'])) tripEnd = raw['end_date'];
    else errors.push('The trip end date is not a valid date.');
  }
  tripStart ??= window.start;
  tripEnd ??= window.end;
  if (tripStart > tripEnd) errors.push('The trip ends before it starts.');
  if (tripStart < window.start || tripEnd > window.end) {
    errors.push(`The trip dates leave the range you asked for (${window.start} to ${window.end}).`);
  }

  let totalDays = 0;
  let totalActivities = 0;
  const destinations: DraftDestination[] = [];

  rawDests.forEach((rd, i) => {
    const dp = `destinations.${i}`;
    if (!isRecord(rd)) {
      errors.push(`Destination ${i + 1} is not an object.`);
      return;
    }
    const city = cleanText(rd['city_name'], FIELD_MAX.city);
    const country = cleanText(rd['country'], FIELD_MAX.country);
    if (!city) errors.push(`Destination ${i + 1} has no city name.`);
    if (!country) errors.push(`Destination ${i + 1} has no country.`);

    const destPoint = clampPoint(rd['lat'], rd['lng'], null, dp, city || `Destination ${i + 1}`, warnings);

    const rawDays = rd['days'];
    if (rawDays != null && !Array.isArray(rawDays)) errors.push(`Destination ${i + 1}: days is not a list.`);
    const dayList = Array.isArray(rawDays) ? rawDays : [];
    if (dayList.length > DRAFT_LIMITS.daysPerDestination) {
      errors.push(`${city || `Destination ${i + 1}`} has more than ${DRAFT_LIMITS.daysPerDestination} days.`);
      return;
    }

    const days: DraftDay[] = [];
    const seen = new Set<string>();
    dayList.forEach((rday, j) => {
      const yp = `${dp}.days.${j}`;
      if (!isRecord(rday)) {
        errors.push(`${city}: day ${j + 1} is not an object.`);
        return;
      }
      const date = rday['date'];
      if (!isCalendarDate(date)) {
        errors.push(`${city}: day ${j + 1} has no valid date.`);
        return;
      }
      if (seen.has(date)) errors.push(`${city}: two days have the same date (${date}).`);
      seen.add(date);
      if (date < window.start || date > window.end) {
        errors.push(`${city}: ${date} is outside the range you asked for (${window.start} to ${window.end}).`);
      }

      const rawActs = rday['activities'];
      if (rawActs != null && !Array.isArray(rawActs)) errors.push(`${city}, ${date}: activities is not a list.`);
      const actList = Array.isArray(rawActs) ? rawActs : [];
      if (actList.length > DRAFT_LIMITS.activitiesPerDay) {
        errors.push(`${city}, ${date}: more than ${DRAFT_LIMITS.activitiesPerDay} activities in one day.`);
        return;
      }
      const activities: DraftActivity[] = [];
      actList.forEach((ra, k) => {
        const ap = `${yp}.activities.${k}`;
        if (!isRecord(ra)) return;
        const aname = cleanText(ra['name'], FIELD_MAX.name);
        if (!aname) {
          warnings.push({ path: ap, message: 'An activity without a name was dropped.' });
          return;
        }
        const point = clampPoint(ra['lat'], ra['lng'], destPoint, ap, aname, warnings);
        const rawTime = ra['time'];
        const time = normalizeTime(rawTime);
        if (rawTime != null && rawTime !== '' && time === null) {
          warnings.push({ path: ap, message: `${aname}: the time was not a valid 24-hour time and was removed.` });
        }
        activities.push({
          name: aname,
          time,
          notes: cleanNotes(ra['notes'], FIELD_MAX.notes) || null,
          is_optional: ra['is_optional'] === true,
          lat: point.lat,
          lng: point.lng,
        });
      });
      totalDays++;
      totalActivities += activities.length;
      days.push({ date, label: cleanText(rday['label'], FIELD_MAX.label) || null, activities });
    });

    let start: string | null = null;
    let end: string | null = null;
    for (const key of ['start_date', 'end_date'] as const) {
      const v = rd[key];
      if (v == null) continue;
      if (!isCalendarDate(v)) errors.push(`${city || `Destination ${i + 1}`}: ${key} is not a valid date.`);
      else if (key === 'start_date') start = v;
      else end = v;
    }
    const dates = days.map((d) => d.date).sort();
    start ??= dates[0] ?? null;
    end ??= dates[dates.length - 1] ?? null;
    if (start && end && start > end) errors.push(`${city}: the stop ends before it starts.`);
    if (start && start < tripStart!) errors.push(`${city}: starts before the trip.`);
    if (end && end > tripEnd!) errors.push(`${city}: ends after the trip.`);
    for (const d of days) {
      if (start && d.date < start) errors.push(`${city}: ${d.date} is before the stop starts.`);
      if (end && d.date > end) errors.push(`${city}: ${d.date} is after the stop ends.`);
    }

    let hotel: DraftHotel | null = null;
    const rh = rd['hotel'];
    if (isRecord(rh)) {
      const hname = cleanText(rh['name'], FIELD_MAX.name);
      if (hname) {
        const hp = clampPoint(rh['lat'], rh['lng'], destPoint, `${dp}.hotel`, hname, warnings);
        hotel = { name: hname, lat: hp.lat, lng: hp.lng };
      }
    }

    days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    destinations.push({
      city_name: city,
      country,
      start_date: start,
      end_date: end,
      lat: destPoint.lat,
      lng: destPoint.lng,
      hotel,
      days,
    });
  });

  if (totalDays > DRAFT_LIMITS.totalDays) errors.push(`The answer has more than ${DRAFT_LIMITS.totalDays} days in total.`);
  if (totalActivities > DRAFT_LIMITS.totalActivities) {
    errors.push(`The answer has more than ${DRAFT_LIMITS.totalActivities} activities in total.`);
  }

  // Dated destinations may share a boundary day but not overlap (BIZ-07 in the database).
  const spans = destinations
    .map((d, i) => ({ i, city: d.city_name, start: d.start_date, end: d.end_date }))
    .filter((s): s is { i: number; city: string; start: string; end: string } => s.start !== null && s.end !== null)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  let latest: { end: string; city: string } | null = null;
  for (const s of spans) {
    if (latest && s.start < latest.end) errors.push(`${s.city} overlaps in time with ${latest.city}.`);
    if (!latest || s.end > latest.end) latest = { end: s.end, city: s.city };
  }

  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)].slice(0, 12) };

  return {
    ok: true,
    warnings,
    draft: {
      name,
      description: cleanNotes(raw['description'], FIELD_MAX.description) || null,
      start_date: tripStart,
      end_date: tripEnd,
      countries: countryCodes(raw['countries']),
      destinations,
    },
  };
}

/** Counts shown in the preview header. */
export function draftCounts(d: TripDraft): { destinations: number; days: number; activities: number } {
  let days = 0;
  let activities = 0;
  for (const dest of d.destinations) {
    days += dest.days.length;
    for (const day of dest.days) activities += day.activities.length;
  }
  return { destinations: d.destinations.length, days, activities };
}
