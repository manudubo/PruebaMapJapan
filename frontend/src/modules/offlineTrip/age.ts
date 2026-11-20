/**
 * Words for "when" and "how big" of the saved trip (WP-10). A copy is never presented as live: its age is always said
 * ("today at 21:40", "yesterday at 21:40", "Nov 16 at 21:40") and a copy older than STALE_DAYS says so.
 */
import '@/i18n/areas/savedTrip';
import { t } from '@/i18n';
import { intlLocale } from '@/i18n/locale';

/** A copy this many days old or older gets a "connect to refresh it" note. */
export const STALE_DAYS = 7;
const DAY_MS = 86_400_000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Whole calendar days from `savedAt` to `now` (never negative: a phone clock that went back reads as today). */
export function ageDays(savedAt: number, now: number = Date.now()): number {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(savedAt)) / DAY_MS));
}

/**
 * "today at 9:40 PM", "yesterday at 9:40 PM", or "Nov 16 at 9:40 PM". Always in the app's language: `dateLocale()` lets English follow the
 * phone, which put "hoy" inside an English sentence on a Spanish phone.
 */
export function whenText(savedAt: number, now: number = Date.now(), locale: string | undefined = intlLocale()): string {
  const days = ageDays(savedAt, now);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(savedAt);
  const day =
    days <= 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day')
      : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(savedAt);
  return t('savedTrip.at', { day, time });
}

/** "840 KB" or "1.2 MB" (1 KB = 1024 bytes, rounded up to at least 1 KB). */
export function sizeText(bytes: number, locale: string | undefined = intlLocale()): string {
  const number = (n: number, digits: number): string => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
  return bytes >= 1024 * 1024 ? `${number(bytes / (1024 * 1024), 1)} MB` : `${number(Math.max(1, Math.round(bytes / 1024)), 0)} KB`;
}
