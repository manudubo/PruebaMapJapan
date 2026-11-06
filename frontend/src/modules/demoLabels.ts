import type { CityData } from '@/types';
import { intlLocale, locale } from '@/i18n';
import { formatIsoDate, parseLocalDate } from './dates';

/**
 * The demo itinerary (src/data/itinerary.ts) is data and stays as written. Only the date labels around it follow the
 * language: English keeps the labels of the data ("Sun 22", "22 Feb – 1 Mar 2026"), Spanish builds them with Intl.
 */

/** "Sun 22" in English (as in the data), "Dom 22" in Spanish, from the day's ISO date. */
export function demoDayLabel(dateKey: string, label: string): string {
  if (locale() === 'en') return label;
  const raw = formatIsoDate(dateKey, { weekday: 'short', day: 'numeric' }, intlLocale()) || label;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** "22 Feb – 1 Mar 2026" in English (as in the data), "22 feb – 1 mar 2026" in Spanish, from the first and last day. */
export function demoCityDates(data: CityData): string {
  if (locale() === 'en') return data.dates;
  const days = Object.keys(data.days).sort();
  const first = parseLocalDate(days[0]);
  const last = parseLocalDate(days[days.length - 1]);
  if (!first || !last) return data.dates;
  // ICU puts thin spaces around the dash of a range; plain spaces keep the text searchable and comparable.
  return new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(first, last).replace(/[\u2009\u202f\u00a0]/g, ' ');
}
