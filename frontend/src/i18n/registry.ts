import type { CatalogValue } from './catalog/types';
import type { Locale } from './locale';

/**
 * The messages loaded so far, per language. Each text area (`areas/<name>.ts`) adds its own messages when a page imports
 * it, so a page carries only the areas it shows. Until Spanish is registered, lookups fall back to English.
 */
export const CATALOGS: Record<Locale, Record<string, CatalogValue>> = { en: {}, es: {} };

/** Add messages to a language (areas call this; tests register everything up front in tests/setup.ts). */
export function registerCatalog(forLocale: Locale, messages: Readonly<Record<string, CatalogValue>>): void {
  Object.assign(CATALOGS[forLocale], messages);
}
