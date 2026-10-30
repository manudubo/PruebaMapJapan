/**
 * App text in English and Spanish without a library (I18N-01, docs/design/I18N-APP.md).
 *
 *   t('dashboard.newTrip')                      a message
 *   t('dashboard.greeting', { name: 'Ana' })    with {name} placeholders
 *   plural('trip.cities', 3)                    one/other forms chosen with Intl.PluralRules; {n} is the number
 *   tNodes('today.currentlyIn', { city: el })   a message whose placeholders are DOM nodes (no innerHTML)
 *
 * Keys are type-checked against the English catalog, and the Spanish catalog is typed against it, so a
 * missing key is a compile error. Server errors are never translated by the API: pages map the response's
 * stable `code` to a catalog key.
 */

import { en } from './catalog/en';
import type { CatalogValue, PluralForms } from './catalog/types';
import { formatNumber } from './format';
import { intlLocale, locale, syncHtmlLang, type Locale } from './locale';

export { LOCALES, DEFAULT_LOCALE, locale, setLocale, applyLocaleClaim, intlLocale, resolveLocale, parseLocale } from './locale';
export type { Locale } from './locale';
export { formatNumber, formatDay, formatDateTime, formatList, formatRelativeDays } from './format';

type English = typeof en;
/** Keys of plain messages. */
export type MessageKey = { [K in keyof English]: English[K] extends string ? K : never }[keyof English];
/** Keys of messages with `one` and `other` forms. */
export type PluralKey = Exclude<keyof English, MessageKey>;

export type Vars = Readonly<Record<string, string | number>>;

// English is always bundled (default and fallback). Spanish is its own chunk, fetched only when the resolved language is
// Spanish (below), so English visitors never download it. Until it is registered, lookups fall back to English.
const CATALOGS: Record<Locale, Readonly<Record<string, CatalogValue>>> = { en, es: {} };

/** Install a language's messages. Called once for Spanish at start-up; tests register it up front (tests/setup.ts). */
export function registerCatalog(forLocale: Locale, messages: Readonly<Record<string, CatalogValue>>): void {
  CATALOGS[forLocale] = messages;
}

// Top-level await: every module that imports this one waits for the Spanish chunk, so the first t() already speaks
// Spanish (the nav bar renders as soon as its element is defined). Only a Spanish page pays for it.
if (locale() === 'es') registerCatalog('es', (await import('./catalog/es')).es);

/**
 * An object whose properties read the catalog when asked, so a table that is exported as a constant still speaks the
 * language that is active at the moment of use (and tests can switch language).
 */
export function lazyMessages<K extends string>(keys: Readonly<Record<K, MessageKey>>): Readonly<Record<K, string>> {
  const out = {} as Record<K, string>;
  for (const name of Object.keys(keys) as K[]) Object.defineProperty(out, name, { enumerable: true, get: () => t(keys[name]) });
  return out;
}

/** Test-only: the raw catalogs (tests/i18n-catalog.test.ts checks parity). */
export const __CATALOGS_FOR_TESTS = CATALOGS;

const HOLE = /\{(\w+)\}/g;

function fill(template: string, vars: Vars | undefined): string {
  if (!vars) return template;
  return template.replace(HOLE, (hole, name: string) => (name in vars ? String(vars[name]) : hole));
}

/** Spanish value, else English, else undefined (a catalog that skipped the compiler). */
function lookup(key: string, forLocale: Locale): CatalogValue | undefined {
  return CATALOGS[forLocale][key] ?? CATALOGS.en[key];
}

export function isMessageKey(key: string): key is MessageKey {
  return typeof CATALOGS.en[key] === 'string';
}

export function t(key: MessageKey, vars?: Vars, forLocale: Locale = locale()): string {
  const value = lookup(key, forLocale);
  // A plural value asked for as a plain message, or a key that does not exist: show the key, loudly visible in review.
  return typeof value === 'string' ? fill(value, vars) : key;
}

const rulesCache = new Map<string, Intl.PluralRules>();

function pluralCategory(n: number, forLocale: Locale): string {
  const tag = intlLocale(forLocale);
  let rules = rulesCache.get(tag);
  if (!rules) {
    rules = new Intl.PluralRules(tag);
    rulesCache.set(tag, rules);
  }
  return rules.select(n);
}

export function plural(key: PluralKey, n: number, vars?: Vars, forLocale: Locale = locale()): string {
  const value = lookup(key, forLocale);
  if (value === undefined || typeof value === 'string') return key;
  const forms = value as PluralForms & Record<string, string | undefined>;
  const form = forms[pluralCategory(n, forLocale)] ?? forms.other;
  return fill(form, { n: formatNumber(n, undefined, intlLocale(forLocale)), ...vars });
}

/**
 * A message whose placeholders are DOM nodes or text, as nodes: for markup such as
 * "Currently in <strong>Kyoto</strong>" without putting HTML in the catalog.
 */
export function tNodes(key: MessageKey, parts: Readonly<Record<string, string | Node>>, forLocale: Locale = locale()): Node[] {
  const value = lookup(key, forLocale);
  const template = typeof value === 'string' ? value : key;
  const nodes: Node[] = [];
  let last = 0;
  for (const match of template.matchAll(HOLE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(document.createTextNode(template.slice(last, index)));
    const part = parts[match[1] ?? ''];
    nodes.push(typeof part === 'string' ? document.createTextNode(part) : (part ?? document.createTextNode(match[0])));
    last = index + match[0].length;
  }
  if (last < template.length) nodes.push(document.createTextNode(template.slice(last)));
  return nodes;
}

/**
 * Fill the static text of a page from the catalog. English stays in the HTML as the fallback without
 * JavaScript (a test keeps it equal to the catalog):
 *   data-i18n="key"                           the element's text (wrap text next to an icon in a span)
 *   data-i18n-attr="aria-label:key;title:k2"  attributes
 * Keys that are not in the catalog are left alone.
 */
export function applyI18n(root: ParentNode = document): void {
  // On a page that is not translated as a whole, <html lang> stays "en": the filled elements say their own language.
  const own = typeof document !== 'undefined' && document.documentElement.lang !== locale() ? locale() : null;
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset['i18n'] ?? '';
    if (!isMessageKey(key)) return;
    el.textContent = t(key);
    if (own) el.lang = own;
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach((el) => {
    for (const pair of (el.dataset['i18nAttr'] ?? '').split(';')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (attr && key && isMessageKey(key)) el.setAttribute(attr, t(key));
    }
  });
}

/**
 * Page start-up: the static text and, for a page that is translated as a whole, `<html lang>`. A page that is only
 * partly translated passes `{ htmlLang: false }` (its shared chrome, such as the skip link and the footer, still
 * follows the language and carries its own `lang`).
 */
export function initI18n(options: { htmlLang?: boolean } = {}): void {
  if (options.htmlLang !== false) syncHtmlLang();
  applyI18n(document);
}
