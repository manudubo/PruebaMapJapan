/**
 * Which language the app speaks (I18N-01, docs/design/I18N-APP.md).
 *
 * Spanish is the only second language and English stays the default. First match wins:
 *   1. the language saved in this browser (`setLocale`, localStorage: a per-viewer convenience);
 *   2. the Keycloak `locale` claim of the user's token, as last seen (`applyLocaleClaim` keeps it in
 *      localStorage so the next page can paint in it before the token exists);
 *   3. `navigator.languages`, first supported language;
 *   4. English.
 *
 * Spanish is on in every build since 2026-11-05, when the last page (`privacy.html`) was translated: a half-translated
 * site is worse than an English one, so it was held back behind `VITE_SPANISH_UI` until then. `VITE_SPANISH_UI=false`
 * turns it off again at build time (every input then resolves to English), as a rollback that needs no code change.
 *
 * Pages render once and never switch live: a new value (the claim, a future selector) applies from the next
 * page load. Storage can be blocked, so every access is guarded and the module works without it.
 */

export type Locale = 'en' | 'es';

export const LOCALES: readonly Locale[] = ['en', 'es'];
export const DEFAULT_LOCALE: Locale = 'en';

/** The language the user chose (reserved for the in-app selector, plan step 7). */
export const LOCALE_STORAGE_KEY = 'travelmap.locale';
/** The `locale` claim of the last token seen on this browser. */
export const LOCALE_CLAIM_STORAGE_KEY = 'travelmap.locale.claim';

/** Tag used for `Intl`: English dates stay day-first as the app has always shown them ("22 Feb 2027"). */
const INTL_TAGS: Record<Locale, string> = { en: 'en-GB', es: 'es-ES' };

/** "es", "es-AR", "ES_ar" to `es`; anything unsupported (or not a string) to null. */
export function parseLocale(tag: unknown): Locale | null {
  if (typeof tag !== 'string') return null;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return (LOCALES as readonly string[]).includes(base) ? (base as Locale) : null;
}

/** Build-time switch for Spanish; on unless `VITE_SPANISH_UI=false` (every page is translated since 2026-11-05). */
export const SPANISH_ENABLED = import.meta.env['VITE_SPANISH_UI'] !== 'false';

export interface LocaleInputs {
  /** Defaults to the build flag; tests pass it to cover both states. */
  spanishEnabled?: boolean;
  saved?: unknown;
  claim?: unknown;
  languages?: readonly string[];
}

/** Pure resolution, in the documented order. */
export function resolveLocale(inputs: LocaleInputs): Locale {
  if (!(inputs.spanishEnabled ?? SPANISH_ENABLED)) return DEFAULT_LOCALE;
  const saved = parseLocale(inputs.saved);
  if (saved) return saved;
  const claim = parseLocale(inputs.claim);
  if (claim) return claim;
  for (const tag of inputs.languages ?? []) {
    const found = parseLocale(tag);
    if (found) return found;
  }
  return DEFAULT_LOCALE;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the choice simply does not persist */
  }
}

export function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (navigator.languages?.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}

/** The active language. Cheap (two storage reads), so nothing is cached and tests can change inputs freely. */
export function locale(): Locale {
  return resolveLocale({
    saved: readStorage(LOCALE_STORAGE_KEY),
    claim: readStorage(LOCALE_CLAIM_STORAGE_KEY),
    languages: browserLanguages(),
  });
}

/** BCP 47 tag for `Intl` formatters in the active language. */
export function intlLocale(forLocale: Locale = locale()): string {
  return INTL_TAGS[forLocale];
}

/** Keep `<html lang>` in step with the language, so screen readers pick the right voice. */
export function syncHtmlLang(forLocale: Locale = locale()): void {
  if (typeof document !== 'undefined') document.documentElement.lang = forLocale;
}

/** Save the user's choice (null forgets it). Takes effect on the next page load; the page does not re-render. */
export function setLocale(next: Locale | null): void {
  writeStorage(LOCALE_STORAGE_KEY, next);
}

/**
 * Remember the token's `locale` claim for the next load. Does not touch the page that is already
 * rendered (no flip of language after sign-in). A missing or unsupported claim forgets the old one.
 */
export function applyLocaleClaim(claim: unknown): void {
  writeStorage(LOCALE_CLAIM_STORAGE_KEY, parseLocale(claim));
}

/** Test-only: forget every stored language input. */
export function __resetLocaleForTests(): void {
  writeStorage(LOCALE_STORAGE_KEY, null);
  writeStorage(LOCALE_CLAIM_STORAGE_KEY, null);
}
