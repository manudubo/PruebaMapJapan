/**
 * iCalendar (RFC 5545) document of a trip, for the private subscription feed (EXPORT-02).
 *
 * Pure and dependency free. The browser has a twin of this file (frontend/src/modules/icsExport.ts, the
 * "Download file" link) and the two are held to byte-identical output by contracts/calendar-feed-corpus.json,
 * which both test suites read. Change one, change the other, and the corpus says when you forgot.
 *
 * What becomes an event:
 *  - an activity with a time        -> floating local time (no TZID, no "Z"), one hour long;
 *  - an activity without a time     -> all-day on its day;
 *  - hotel check-in and check-out   -> all-day events on those dates;
 *  - a destination with dates       -> an all-day event spanning the stay;
 *  - a transit leg with a departure -> floating local time from departure to arrival (one hour when no arrival).
 *
 * What never appears: a booking reference code (the input type has no such field and the corpus puts one in
 * every leg to prove it), budget, collaborators, e-mail addresses, the public slug.
 *
 * Trip, day and hotel dates are calendar dates with no time zone: string arithmetic on the calendar, never
 * `new Date('YYYY-MM-DD')` (UTC midnight, the previous day west of Greenwich). Times are "floating": the
 * calendar app shows 09:30 as 09:30 wherever the viewer is, which is what an itinerary means.
 */

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const UID_DOMAIN = 'travelmap.invalid';
const PRODID = '-//TravelMap//Trip itinerary//EN';
/** How often a client may re-fetch. Advisory: Google Calendar ignores it and polls on its own schedule. */
const REFRESH = 'PT1H';
/** Length given to a timed activity or a leg without an arrival: the app stores a start time only. */
const DEFAULT_DURATION_MINUTES = 60;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const LOCAL_DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Input: the part of the API's trip tree the feed reads. Ids may be numbers (database) or strings (API).
// ---------------------------------------------------------------------------

type Id = number | string;
type Coordinate = number | string | null | undefined;

export interface CalendarActivity {
  id: Id;
  name: string;
  lat: Coordinate;
  lng: Coordinate;
  notes: string | null;
  is_optional: boolean;
  is_generic: boolean;
  maps_url: string | null;
  order_index: number;
  time: string | null;
}

export interface CalendarDay {
  date: string;
  order_index: number;
  activities?: CalendarActivity[];
}

export interface CalendarHotel {
  id: Id;
  name: string;
  lat: Coordinate;
  lng: Coordinate;
  check_in_date: string | null;
  check_out_date: string | null;
  url: string | null;
}

export interface CalendarDestination {
  id: Id;
  city_name: string;
  country: string;
  start_date: string | null;
  end_date: string | null;
  lat: Coordinate;
  lng: Coordinate;
  order_index: number;
  hotel?: CalendarHotel | null;
  days?: CalendarDay[];
}

export interface CalendarTransit {
  id: Id;
  from_destination_id: Id;
  to_destination_id: Id;
  mode: string;
  carrier: string | null;
  number: string | null;
  from_place: string | null;
  to_place: string | null;
  /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS` or with a `T`. */
  depart_at: string | null;
  arrive_at: string | null;
  notes: string | null;
  order_index: number;
}

export interface CalendarTrip {
  name: string;
  destinations?: CalendarDestination[];
  transits?: CalendarTransit[];
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Escape a TEXT value (RFC 5545 3.3.11): backslash, semicolon, comma and line breaks. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, '\n')
    // Other control characters are not allowed in a content line.
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Fold one content line at 75 octets (RFC 5545 3.1). Continuation lines start with one space,
 * which counts toward their 75. Never splits a UTF-8 sequence. Returns the lines joined by CRLF.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = '';
  let octets = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = lines.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      lines.push(current);
      current = '';
      octets = 0;
    }
    current += ch;
    octets += size;
  }
  lines.push(current);
  return lines.join(CRLF + ' ');
}

// ---------------------------------------------------------------------------
// Calendar dates (no time zone)
// ---------------------------------------------------------------------------

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function parseParts(iso: string | null | undefined): CalendarDate | null {
  if (typeof iso !== 'string') return null;
  const match = DATE_ONLY_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Round-trip through UTC to reject impossible dates (2026-02-30, month 13).
  const check = new Date(Date.UTC(2000, 0, 1));
  check.setUTCFullYear(year, month - 1, day);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

function isIsoDate(value: string | null | undefined): value is string {
  return parseParts(value) !== null;
}

/** Add whole calendar days to a "YYYY-MM-DD" string by counting UTC days. Null when `iso` is invalid. */
function addDays(iso: string, days: number): string | null {
  const parts = parseParts(iso);
  if (!parts) return null;
  const t = new Date(Date.UTC(2000, 0, 1));
  t.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  const moved = new Date(Math.round(t.getTime() / MS_PER_DAY + days) * MS_PER_DAY);
  const y = String(moved.getUTCFullYear()).padStart(4, '0');
  const m = String(moved.getUTCMonth() + 1).padStart(2, '0');
  const d = String(moved.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Same order as the trip view: arrival, then departure, undated last, order_index only to break ties. */
function sortDestinations<T extends { start_date: string | null; end_date: string | null; order_index: number }>(items: readonly T[]): T[] {
  const first = (d: T): string => d.start_date || d.end_date || '';
  const last = (d: T): string => d.end_date || d.start_date || '';
  const cmp = (x: string, y: string): number => (x === y ? 0 : x === '' ? 1 : y === '' ? -1 : x < y ? -1 : 1);
  return items.slice().sort((a, b) => cmp(first(a), first(b)) || cmp(last(a), last(b)) || a.order_index - b.order_index);
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** "2026-02-22" -> "20260222". Caller has validated the date. */
const compactDate = (iso: string): string => iso.replace(/-/g, '');

/** DTSTAMP value: UTC, "YYYYMMDDTHHMMSSZ". */
function utcStamp(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** "09:30" or "09:30:15" -> minutes since midnight and seconds; null when not a 24-hour clock time. */
function parseTime(time: string | null | undefined): { minutes: number; seconds: number } | null {
  if (typeof time !== 'string') return null;
  const m = TIME_RE.exec(time.trim());
  if (!m) return null;
  return { minutes: Number(m[1]) * 60 + Number(m[2]), seconds: Number(m[3] ?? 0) };
}

/** Floating date-time "YYYYMMDDTHHMMSS" for a calendar day plus minutes after midnight (may roll over days). */
function floatingDateTime(date: string, minutes: number, seconds: number): string | null {
  const dayOffset = Math.floor(minutes / 1440);
  const inDay = minutes - dayOffset * 1440;
  const day = dayOffset === 0 ? date : addDays(date, dayOffset);
  if (!day) return null;
  return `${compactDate(day)}T${pad(Math.floor(inDay / 60))}${pad(inDay % 60)}${pad(seconds)}`;
}

/** "2026-03-01 09:30:00" or "2026-03-01T09:30" -> date, minutes and seconds; null otherwise. */
function parseLocalDateTime(value: string | null | undefined): { date: string; minutes: number; seconds: number } | null {
  if (typeof value !== 'string') return null;
  const m = LOCAL_DATE_TIME_RE.exec(value.trim());
  if (!m || !isIsoDate(m[1])) return null;
  return { date: m[1], minutes: Number(m[2]) * 60 + Number(m[3]), seconds: Number(m[4] ?? 0) };
}

function coordNumber(value: Coordinate): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function geoOf(lat: Coordinate, lng: Coordinate): [number, number] | null {
  const a = coordNumber(lat);
  const b = coordNumber(lng);
  if (a === null || b === null || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return [a, b];
}

function placeLabel(dest: { city_name: string; country: string }): string {
  return [dest.city_name, dest.country].filter((p) => p && p.trim()).join(', ');
}

function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

interface IcsEvent {
  uid: string;
  summary: string;
  /** Either DATE ("YYYYMMDD") for all-day or a floating date-time. */
  start: string;
  end: string;
  allDay: boolean;
  description?: string | null;
  location?: string | null;
  geo?: [number, number] | null;
  tentative?: boolean;
  url?: string | null;
}

function activityEvent(activity: CalendarActivity, date: string, dest: CalendarDestination): IcsEvent | null {
  const name = activity.name?.trim();
  if (!name) return null;
  const time = parseTime(activity.time);
  const base = {
    uid: `activity-${activity.id}@${UID_DOMAIN}`,
    summary: name,
    description: activity.notes,
    location: placeLabel(dest),
    geo: activity.is_generic ? null : geoOf(activity.lat, activity.lng),
    tentative: activity.is_optional,
    url: safeUrl(activity.maps_url),
  };
  if (time) {
    const start = floatingDateTime(date, time.minutes, time.seconds);
    const end = floatingDateTime(date, time.minutes + DEFAULT_DURATION_MINUTES, time.seconds);
    if (!start || !end) return null;
    return { ...base, start, end, allDay: false };
  }
  const next = addDays(date, 1);
  if (!next) return null;
  return { ...base, start: compactDate(date), end: compactDate(next), allDay: true };
}

function allDayEvent(
  uid: string,
  summary: string,
  firstDay: string,
  lastDay: string,
  extra: Partial<IcsEvent> = {},
): IcsEvent | null {
  const exclusiveEnd = addDays(lastDay, 1); // DTEND of a DATE event is exclusive
  if (!exclusiveEnd) return null;
  return { uid, summary, start: compactDate(firstDay), end: compactDate(exclusiveEnd), allDay: true, ...extra };
}

const MODE_LABEL: Record<string, string> = {
  flight: 'Flight',
  train: 'Train',
  bus: 'Bus',
  car: 'Car',
  ferry: 'Ferry',
};

function transitEvent(leg: CalendarTransit, cityOf: Map<string, string>): IcsEvent | null {
  const from = leg.from_place?.trim() || cityOf.get(String(leg.from_destination_id)) || '';
  const to = leg.to_place?.trim() || cityOf.get(String(leg.to_destination_id)) || '';
  const mode = MODE_LABEL[leg.mode] ?? 'Transfer';
  const summary = from && to ? `${mode}: ${from} to ${to}` : mode;
  const operator = [leg.carrier?.trim(), leg.number?.trim()].filter(Boolean).join(' ');
  const description = [operator, leg.notes?.trim()].filter(Boolean).join('\n');
  const base = { uid: `transit-${leg.id}@${UID_DOMAIN}`, summary, description, location: from };

  const depart = parseLocalDateTime(leg.depart_at);
  const arrive = parseLocalDateTime(leg.arrive_at);
  if (depart) {
    const start = floatingDateTime(depart.date, depart.minutes, depart.seconds);
    let end = floatingDateTime(depart.date, depart.minutes + DEFAULT_DURATION_MINUTES, depart.seconds);
    if (arrive) {
      const arrival = floatingDateTime(arrive.date, arrive.minutes, arrive.seconds);
      // An arrival at or before the departure would give an empty or reversed event: keep the default length.
      if (arrival && start && arrival > start) end = arrival;
    }
    if (!start || !end) return null;
    return { ...base, start, end, allDay: false };
  }
  // No departure time: the arrival day is the only date there is.
  if (arrive) return allDayEvent(base.uid, summary, arrive.date, arrive.date, { description, location: to });
  return null;
}

/** Every event of the trip, in itinerary order. Items with missing or invalid dates are skipped. */
function collectEvents(trip: CalendarTrip): IcsEvent[] {
  const events: IcsEvent[] = [];
  const push = (e: IcsEvent | null): void => {
    if (e) events.push(e);
  };
  const destinations = sortDestinations(trip.destinations ?? []);
  const cityOf = new Map(destinations.map((d) => [String(d.id), d.city_name]));

  for (const dest of destinations) {
    const place = placeLabel(dest);
    const startOk = isIsoDate(dest.start_date);
    const endOk = isIsoDate(dest.end_date);
    if (startOk || endOk) {
      const first = (startOk ? dest.start_date : dest.end_date)!;
      const last = (endOk ? dest.end_date : dest.start_date)!;
      // A reversed range would give DTEND before DTSTART: show it as the start day only.
      push(
        allDayEvent(`stay-${dest.id}@${UID_DOMAIN}`, dest.city_name, first, last >= first ? last : first, {
          location: place,
          geo: geoOf(dest.lat, dest.lng),
        }),
      );
    }

    const hotel = dest.hotel;
    const hotelName = hotel?.name?.trim();
    if (hotel && hotelName) {
      const hotelExtra = {
        location: [hotelName, place].filter(Boolean).join(', '),
        geo: geoOf(hotel.lat, hotel.lng),
        url: safeUrl(hotel.url),
      };
      if (isIsoDate(hotel.check_in_date)) {
        push(allDayEvent(`hotel-in-${hotel.id}@${UID_DOMAIN}`, `Check-in: ${hotelName}`, hotel.check_in_date, hotel.check_in_date, hotelExtra));
      }
      if (isIsoDate(hotel.check_out_date)) {
        push(allDayEvent(`hotel-out-${hotel.id}@${UID_DOMAIN}`, `Check-out: ${hotelName}`, hotel.check_out_date, hotel.check_out_date, hotelExtra));
      }
    }

    const days = [...(dest.days ?? [])].sort((a, b) => a.order_index - b.order_index);
    for (const day of days) {
      if (!isIsoDate(day.date)) continue;
      const acts = [...(day.activities ?? [])].sort((a, b) => a.order_index - b.order_index);
      for (const activity of acts) push(activityEvent(activity, day.date, dest));
    }
  }

  const legs = [...(trip.transits ?? [])].sort((a, b) => a.order_index - b.order_index || Number(a.id) - Number(b.id));
  for (const leg of legs) push(transitEvent(leg, cityOf));
  return events;
}

function eventLines(e: IcsEvent, stamp: string): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`];
  lines.push(e.allDay ? `DTSTART;VALUE=DATE:${e.start}` : `DTSTART:${e.start}`);
  lines.push(e.allDay ? `DTEND;VALUE=DATE:${e.end}` : `DTEND:${e.end}`);
  lines.push(`SUMMARY:${escapeIcsText(e.summary)}`);
  if (e.description?.trim()) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
  if (e.location?.trim()) lines.push(`LOCATION:${escapeIcsText(e.location)}`);
  if (e.geo) lines.push(`GEO:${e.geo[0]};${e.geo[1]}`);
  if (e.url) lines.push(`URL:${e.url}`);
  if (e.tentative) lines.push('STATUS:TENTATIVE');
  lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  return lines;
}

/** Number of events {@link buildTripIcs} would write; the page hides the button at 0. */
export function countIcsEvents(trip: CalendarTrip): number {
  return collectEvents(trip).length;
}

/**
 * The whole .ics document (CRLF line endings, folded at 75 octets, ending with a CRLF).
 * `now` only feeds DTSTAMP, so tests (and the feed, which passes the time its content last changed) can pin it.
 */
export function buildTripIcs(trip: CalendarTrip, now: Date = new Date()): string {
  const stamp = utcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    // A feed is read-only for the subscriber: no RSVP, no reply address.
    'METHOD:PUBLISH',
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
  ];
  if (trip.name?.trim()) lines.push(`X-WR-CALNAME:${escapeIcsText(trip.name.trim())}`);
  for (const event of collectEvents(trip)) lines.push(...eventLines(event, stamp));
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
