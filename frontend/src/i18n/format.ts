/**
 * Numbers, dates and lists in the active language, through `Intl` (no hand-made formats).
 * Calendar days ("YYYY-MM-DD") are parsed as local days (BIZ-11), never with `new Date(iso)`.
 */

import { formatIsoDate } from '@/modules/dates';
import { intlLocale, locale } from './locale';

/**
 * The locale for `toLocaleTimeString` and the like where English keeps the browser's own: `undefined` (browser default) in
 * English, the Spanish tag in Spanish.
 */
export function dateLocale(): string | undefined {
  return locale() === 'es' ? intlLocale() : undefined;
}

export function formatNumber(n: number, options?: Intl.NumberFormatOptions, tag: string = intlLocale()): string {
  return new Intl.NumberFormat(tag, options).format(n);
}

/** A date-only ISO string as a calendar day; '' when it is not a real date. */
export function formatDay(iso: string | null | undefined, options: Intl.DateTimeFormatOptions): string {
  return formatIsoDate(iso, options, intlLocale());
}

/** A moment in time (a `Date`), in the viewer's time zone. */
export function formatDateTime(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(intlLocale(), options).format(date);
}

/** "A, B and C" / "A, B y C". */
export function formatList(items: readonly string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  return new Intl.ListFormat(intlLocale(), { style: 'long', type }).format(items);
}

/** "tomorrow", "in 3 days", "yesterday" / "mañana", "dentro de 3 días". */
export function formatRelativeDays(days: number): string {
  return new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' }).format(days, 'day');
}
