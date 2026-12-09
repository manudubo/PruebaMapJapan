/**
 * The currency the budget's main-currency picker starts on. A pre-fill only: the traveller sees it selected and
 * confirms it with the same control as any other choice, and nothing is saved until they do. Pure.
 *
 * The first stop whose country the app can resolve decides (a trip through Portugal and Spain starts on EUR; one that
 * opens in Japan and ends in Korea starts on JPY). A trip with no usable stop country falls back to its first chosen
 * country. Nothing known, or a currency the picker does not offer: no guess ('').
 */
import { currencyForCountryCode } from '@/data/countryCurrencies';
import { codeForCountryName } from './countries';

export function suggestedBudgetCurrency(
  trip: { countries?: readonly string[] | null; destinations: ReadonlyArray<{ country?: string | null }> },
  offered?: ReadonlySet<string>,
): string {
  const codes: string[] = [];
  for (const d of trip.destinations) {
    const code = d.country ? codeForCountryName(d.country) : null;
    if (code) codes.push(code);
  }
  for (const c of trip.countries ?? []) codes.push(String(c).toUpperCase());
  for (const code of codes) {
    const currency = currencyForCountryCode(code);
    if (currency) return !offered || offered.has(currency) ? currency : '';
  }
  return '';
}
