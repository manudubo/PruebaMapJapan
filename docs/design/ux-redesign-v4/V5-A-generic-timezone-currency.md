# V5-A: destination clock and budget currency for any country

Two features that only worked for Japan now work for any country.

## Destination clock (Today view)

- The clock line reads "{place} 21:40, 8 h ahead of you", where the place is the stop's country in the interface
  language (else the country as written, else the city). The old fixed "Japan" copy is gone from both catalogs.
- The stop's IANA zone comes from `modules/stopZone.ts`, cheapest source first, never throwing:
  1. Japan: `Asia/Tokyo` from the country alone (fast path, unchanged behaviour).
  2. The zone remembered for the stop's coordinates (`travelmap.tz.<lat>_<lng>` in localStorage, rounded to 0.01 degrees,
     cleared on sign-out through `USER_STORAGE_PREFIXES`).
  3. The trip weather card's cached Open-Meteo response, whose `timezone` field (we ask with `timezone=auto`) names the zone.
  4. One small Open-Meteo request (`buildZoneUrl`: one current value, one day), only when online, only after the card is
     on screen. The Today card's own weather request also stores the zone it receives, so it costs nothing extra.
- Failure (offline, bad response, unknown zone name, blocked storage) is silent: no clock line, never a wrong one.
- No new dependency, no new host (api.open-meteo.com is already in the CSP for the weather widgets).

## Budget main currency

- `data/countryCurrencies.ts`: static table, ISO 3166 alpha-2 to ISO 4217 (Intl has no country-to-currency lookup).
- `modules/budgetCurrency.ts`: the first stop whose country resolves (name in any supported language, or ISO code) sets the
  suggestion; else the first chosen trip country; else nothing. Only currencies the picker offers are suggested.
- It is a pre-fill of the select, not a saved value: the traveller still confirms it, as before.

Tests: `tests/stop-zone.test.ts`, `tests/budget-currency.test.ts`, plus additions to `today-now`, `today-clock` and
`trip-edit-budget`. The e2e specs only exercise Japan ("Japan 20:00, 8 h ahead of you") and pick JPY explicitly, so they
still hold unchanged.
