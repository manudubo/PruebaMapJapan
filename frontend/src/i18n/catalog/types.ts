/** A message with a singular and a plural form, chosen with `Intl.PluralRules` (see `plural()`). */
export interface PluralForms {
  readonly one: string;
  readonly other: string;
}

export type CatalogValue = string | PluralForms;

/**
 * The shape every translation must have: the keys of the English catalog, a string where English has a
 * string and plural forms where English has plural forms. A missing, extra or wrongly shaped key is a
 * compile error, which is stronger than a runtime parity test (that one still runs, for placeholders).
 */
export type CatalogOf<T> = { readonly [K in keyof T]: T[K] extends string ? string : PluralForms };
