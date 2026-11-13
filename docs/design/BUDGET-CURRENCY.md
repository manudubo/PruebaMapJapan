# Budget and multi-currency expenses (BUDGET-01)

Status: analysis only, for the owner's go/no-go. No code, dependency or migration is added by this document. Date: 2026-10-27. Task DESIGN-GEMINI-01, part 4 of 4. Source of the idea: `docs/audits/2026-10-26-AUDITORIA-GEMINI.md` section 13.2 (main trip currency plus local currencies, planned vs actual, percentage breakdown and a bar chart "without rounded corners").

Tags: VERIFIED = read in this repo (file given); SOURCED = stated by a page I searched; ASSUMED = my inference; not verified = could not confirm.

## 1. Summary

A budget feature is mostly a money-arithmetic problem. The design below stores every amount as an **integer in the currency's minor unit**, keeps the exchange rate as an explicit, per-trip, **manually entered** value (no paid API, and no API at all in v1), converts and rounds in one documented place, and draws the breakdown as an SVG bar chart with square bars, text labels and a data table so that no information depends on colour. It needs one migration (number 0019) and depends on the transport entity of TRANSIT-01 only for one optional link, so it can ship before it.

## 2. Context (VERIFIED)

* Trip tree: `trips -> destinations -> days -> activities`, plus `hotels` (one per destination). No money column exists anywhere (`backend/src/db/schema.ts`). Migrations run 0000 to 0014; 0015 and 0016 are `app_events` and `client_errors` (APPEV-01, CLIENTERR-01), 0017 is ACC-01 (account deletion), 0018 is TRANSIT-01; BUDGET-01 took 0019.
* Validation is Zod in `backend/src/validation/schemas.ts`, with helpers for text (no NUL), decimal coordinates and dates; ownership is one query by trip and owner (`backend/src/db/queries/ownership.ts`, SEC-22).
* TRANSIT-01 is **not defined in the repo**: `grep` finds no such roadmap item and no `transit` table. It exists only as the audit's idea (section 13.1, an entity between destinations with type, number, stations, PNR). This document therefore treats it as a proposed future table and keeps the link optional.
* UI rules guarded by tests: `--jp-radius: 0` and no non-zero `border-radius` (`frontend/tests/ui-square-corners.test.ts`, which scans for `border-radius`; it does not mention SVG `rx`/`ry`), no emoji (`frontend/tests/ui-no-emoji.test.ts`), state never by glyph or colour alone (CLAUDE.md).
* No paid services (`.planning/NEXT-STEPS.md` section 4: Google Places dropped for cost; no paid GitHub Actions).

## 3. Data model (migration 0019, proposal)

Two kinds of numbers: the money the user spends (an expense) and the rate they use to compare currencies.

```sql
-- 0019_trip_budget.sql  (forward-only, idempotent like 0014)
ALTER TABLE trips ADD COLUMN IF NOT EXISTS base_currency char(3);   -- ISO 4217, NULL = budget not enabled
ALTER TABLE trips ADD CONSTRAINT trips_base_currency_chk
  CHECK (base_currency IS NULL OR base_currency ~ '^[A-Z]{3}$') NOT VALID;  -- then VALIDATE

CREATE TABLE IF NOT EXISTS trip_expenses (
  id             serial PRIMARY KEY,
  trip_id        integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  destination_id integer REFERENCES destinations(id) ON DELETE SET NULL,
  day_id         integer REFERENCES days(id)         ON DELETE SET NULL,
  activity_id    integer REFERENCES activities(id)   ON DELETE SET NULL,
  -- transit_id integer REFERENCES transits(id) ON DELETE SET NULL,   -- added by TRANSIT-01's migration, not here
  kind           text    NOT NULL CHECK (kind IN ('planned','actual')),
  category       text    NOT NULL CHECK (category IN ('lodging','transport','food','leisure','other')),
  description    varchar(255) NOT NULL,
  amount_minor   bigint  NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 1000000000000),
  currency       char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  paid_on        date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trip_expenses_trip_idx ON trip_expenses (trip_id);

CREATE TABLE IF NOT EXISTS trip_fx_rates (
  trip_id    integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  currency   char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  -- units of base_currency per ONE major unit of `currency`, scaled by 1e8, e.g. 0.0061 -> 610000
  rate_e8    bigint  NOT NULL CHECK (rate_e8 > 0),
  as_of      date    NOT NULL,
  source     text    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual')),
  PRIMARY KEY (trip_id, currency)
);
```

Decisions behind it:

* **Integer minor units, never floats or `numeric` in transit.** `amount_minor` is the amount times 10 to the currency's exponent: JPY has 0 decimals so 1 500 yen is `1500`; USD has 2 so 12.50 dollars is `1250`; a three-decimal currency such as KWD or BHD is exponent 3. The cap of 10^12 keeps every value an exact JavaScript number (below 2^53), so JSON needs no bigint handling. The cap is far above any trip.
* **`kind` planned/actual** answers "planned vs real spend" in one table; the chart compares them per category.
* **Links are optional and `SET NULL`:** deleting an activity must not delete the user's record of what they paid. A day or activity link is a convenience; the expense belongs to the trip.
* **Category is a closed set** (the audit lists lodging, transport, food, leisure) with `other`; a closed `CHECK` keeps the chart legend stable and testable. Adding a category later is a one-line migration.
* **One base currency per trip**, nullable: no budget until the owner picks one. Derived default: the currency of the first trip country (a small static country-to-currency map in the frontend; ASSUMED, to be written and pinned by a test).
* **Rates per trip, not global:** a traveller's real rate depends on where and how they exchange or pay (card, cash, fees), and it is the user's own number. One row per currency per trip; the chart uses the row as of "now", with `as_of` shown next to it. No history table in v1.
* The currency-exponent table is not stored: it is ISO 4217 data. Use `Intl.NumberFormat(..., { style: 'currency', currency }).resolvedOptions().maximumFractionDigits` in the browser and in Node, with a unit test pinning JPY 0, USD 2, EUR 2, KWD 3 (relies on the runtime's ICU data: ASSUMED present in Node 22 full-icu builds, not verified for the Docker image in use).
* Authorization: all four operations go through the existing trip-ownership resolution (owner only); with COLLABORATION slice 1 a companion would be read-only and see the budget only if the owner allows it (open question, section 10).

## 4. Exchange-rate sourcing at zero cost

| Option | Cost | Needs | Accuracy | Verdict |
|---|---|---|---|---|
| A. Manual entry per trip, per currency | 0 | A form field, helper text ("the rate you got") | Exactly what the user actually paid | **v1** |
| B. European Central Bank daily reference rates file | 0, no key | A server job or fetch; mapping EUR cross rates to any base; not every currency | Reference rate, ECB itself says "for information purposes only" and discourages transaction use | Optional v2 as a suggestion only |
| C. Free public JSON APIs built on ECB data | 0, but a third-party uptime/terms dependency | A new `connect-src` or a server fetch | Same as B | Not recommended |
| D. Paid or key-gated FX APIs | Money or a secret | Key handling | Higher | **Excluded** by the no-paid-services rule |
| E. Google Finance/Search scraping | 0 | Scraping | Fragile, terms-violating | Excluded |

Source for B: the ECB page https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html (SOURCED via search 2026-10-27: published about 16:00 CET on TARGET working days, XML among the formats, "for information purposes only", the rouble suspended since 2022). Not verified: the exact file URL, the reuse licence, the number of currencies covered (several, such as the Argentine peso mentioned in the audit's example list, are probably absent), and a free JSON wrapper's terms.

Recommended behaviour of A: when an expense uses a currency without a rate, the UI shows the expense in its own currency, excludes it from the converted totals, and says so in text ("2 expenses in USD are not included: enter a rate"). Never use a default rate silently. If B is added later, it prefills a suggestion that the user must accept; fetch it server-side once a day and cache it (no browser call, so no CSP change), and store the accepted value as a normal `manual`-style row (the `source` CHECK widens then).

## 5. Rounding and arithmetic

Rules, to live in one module with property tests:

1. **Parse input as a decimal string, never as a float.** "12.5" in USD becomes 1250 by string handling (split on the locale decimal separator, pad or reject extra digits per the currency exponent). More digits than the exponent allows is an input error, not a silent round.
2. **Convert with integers.** For an expense in currency C with exponent `eC`, a rate `r_e8` (base per one major unit of C, times 1e8) and base exponent `eB`:
   `converted_minor = round( amount_minor * r_e8 * 10^eB / ( 10^eC * 10^8 ) )`
   computed with `BigInt` (the product can exceed 2^53). Rounding mode: half away from zero (amounts are non-negative, so half up), stated in the code comment and the user help.
3. **Round per line, then add.** The total is the sum of the rounded line values, so the lines on screen always add up to the total shown. Never round the sum of unrounded values.
4. **Percentages by largest remainder:** category shares are computed in integer basis points and adjusted so they sum to exactly 100 percent; display with at most one decimal.
5. **Same-currency expenses are never converted** (rate 1, no rounding).
6. **Planned vs actual difference** is a signed integer in base minor units; the sign is shown in words ("over budget by", "under budget by"), not only by colour or by a plus/minus glyph.
7. Display: `Intl.NumberFormat` with the currency and the page language (ties into I18N-01). Zero-exponent currencies show no decimals.
8. Server validation reuses the Zod style of `schemas.ts`: integer in range, currency matches `^[A-Z]{3}$` and is a known ISO code (a fixed list in code, checked by a test against `Intl.supportedValuesOf('currency')`, not verified for Node 22), description through the NUL-free `text()` helper, `paid_on` through `isoDate()`.
9. Floating point is allowed only in the SVG geometry (bar lengths). Anything the user reads as money comes from integers.

Tests (a table-driven file, in the style of `schemas.test.ts`): JPY 1 500 to USD at 0.0066; USD 12.50 to JPY; a case that is exactly half; three equal shares of 100; rate with 8 decimals; maximum amount; zero-exponent base; three-exponent currency; every error path for input parsing.

## 6. API sketch

* `GET/PUT /api/trips/:tripId/budget` (base currency and rates in one document), and `GET/POST/PATCH/DELETE /api/trips/:tripId/expenses[/:id]`, all behind the existing middleware chain and trip-ownership query; a per-user rate limit like other writes. A list cap per trip (for example 1 000 expenses) so a script cannot grow the table without bound.
* The summary (totals per category and kind, in the base currency) is computed on the server from rows and returned as integers, so the front end and any export cannot disagree; the browser only draws.
* Public share (`GET /api/public/trips/:slug`): **budget fields are never included**. A test asserts the public payload has no expense keys. Whether to ever share a budget is a separate owner decision.

## 7. Chart: square, and not colour-only

The audit asks for a bar chart that respects the no-rounded-corners rule. Design:

* Inline SVG built with DOM APIs (not a chart library: another dependency, and library defaults round corners and rely on colour). Bars are `<rect>` with no `rx`/`ry` (the SVG default is square); the same for the legend swatches and any tooltip box (CSS `border-radius` stays 0 through `--jp-radius`). Add a rule to `ui-square-corners.test.ts` that fails on `rx=`/`ry=` greater than zero in the chart source: the present test, as far as I read it, scans `border-radius` only. Finding (VERIFIED by grep): two existing inline icons already carry `rx="2" ry="2"` (`frontend/src/modules/search.ts` line 304, `frontend/src/modules/widgets.ts` line 241, a calendar icon), so a repo-wide `rx` rule would fail today; scope the new rule to the chart module, or square those two icons in a separate change.
* **Not colour-only:** every bar has a text label with the category name and the amount at its end; categories also have distinct SVG fill patterns (solid, diagonal hatch, dots, cross-hatch, outline) so greyscale printing and colour-blind users can tell them apart; the colour palette comes from CSS custom properties with a dark-mode override and must be checked for contrast in both themes. Planned vs actual are drawn as two adjacent bars per category, labelled "Planned" and "Actual" in text, with actual drawn on top of or beside planned, not distinguished by hue alone.
* A real `<table>` of the same numbers sits below (or behind a "Show as table" toggle) and is what screen readers use; the SVG has `role="img"` and a short `aria-label`, with `<title>`/`<desc>` carrying the totals.
* No emoji or glyph icons; category icons, if any, are inline SVG with `stroke="currentColor"` and a text label next to them.
* Horizontal bars so long labels wrap on 320 px wide phones; no horizontal page scroll (the repo already enforces this in `tests/e2e/ui-visual-rules.spec.ts`).
* Empty and partial states in words: "No expenses yet", "N expenses are not counted until you enter a rate".
* Playwright: visual rules spec plus an axe check on the budget page (A11Y-02 widens axe coverage; the budget page must be added to it).

## 8. Dependency on TRANSIT-01

* Transport cost is the category users most want to record (flight, Shinkansen ticket), and the natural owner of it is the transit row. Until TRANSIT-01 exists, a transport expense is a normal expense with `category = 'transport'`, optionally linked to the origin or destination stop by `destination_id`.
* When TRANSIT-01 lands, its migration adds `transit_id` to `trip_expenses` (nullable, `SET NULL`) and may add a price form that creates the matching expense row. That is an additive change in that migration, so BUDGET-01 does **not** need to wait.
* If the owner prefers a single combined migration, the order is TRANSIT-01 first, BUDGET-01 second, and the migration numbers would shift (as built: 0018 transits, 0019 trip_budget, 0020 trip_collaborators, after main's 0015 app_events, 0016 client_errors and 0017 account_deletion).
* TRANSIT-01 is not in `.planning/ROADMAP.md`; it must be created there, with its own design, before this dependency is real.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Money bug from floats or inconsistent rounding | Integer minor units, one module, table-driven tests, per-line rounding rule |
| Wrong or stale manual rate | Show `as_of` next to every rate; do not auto-update; excluded-without-rate message |
| Privacy: spending is sensitive | Never in the public payload; not shown to companions by default; deleted with the trip (cascade); part of ACC-01 export/delete |
| Scope creep (receipts, splitting costs between travellers, reminders) | Out of scope; split expenses belong with COLLABORATION and are not designed here |
| Wide tables on phones | Horizontal bars and a table that wraps; checked by the existing visual-rules spec |
| ICU/currency data differences between Node and browsers | Pin exponents with a test; if a runtime lacks a code, reject it explicitly |
| Chart sneaks in rounded corners or colour-only encoding | Extended square-corners test (rx/ry), a test that every bar has a text label and a pattern id |

## 10. Slices, effort and open questions

1. Slice 1 (M): migration 0019 for the expense table and `base_currency` only (rates table can come with slice 2), CRUD routes, parsing and rounding module with tests, the Budget tab with a list and a per-category total in the trip's own currency. No conversion yet: expenses in other currencies are listed but not totalled.
2. Slice 2 (M): manual rates, conversion, totals, planned vs actual.
3. Slice 3 (S/M): SVG chart, table twin, pattern fills, tests and axe.
4. Later: optional ECB suggestion (B), CSV export (ties to the audit's export item), TRANSIT-01 link.

Open questions for the owner: which categories; whether planned and actual both ship in slice 1; whether companions (COLLABORATION) should ever see the budget; whether Spanish labels come with I18N-01 or later.

## 11. What I could not verify

* ECB file URL, reuse terms and currency coverage; any free JSON wrapper's terms.
* The ICU/currency data available in the production Node image.
* How the editor and front end could host a new tab without touching the session-check code (not read).
* Effort figures are my estimates.

## 12. Recommendation

**GO, in slices, starting with slice 1 only.** Manual exchange rates, integer minor units, per-line rounding, owner-only, never in the public payload; no FX API in v1; the chart is a square-bar SVG with text labels, patterns and a table twin. TRANSIT-01 is a later, optional link, not a blocker.

Exact owner decision needed: "Approve BUDGET-01 slice 1 (migration 0019 with `trips.base_currency` and `trip_expenses`, owner-only CRUD, per-category totals in the trip currency), with manual exchange rates only and no external FX service, and confirm that budget data is never exposed on public share links? Yes / No. And: should the planned-versus-actual comparison be in slice 1 or slice 2?"

## 13. Later slices: what shipped and what stays out (2026-11-06)

Slice 1 to 3 of section 10 shipped earlier (migration 0019, owner-only CRUD, manual rates, conversion, planned versus actual, square-bar chart with a table twin). This section records the later slices decided by the delegate of the owner.

### Shipped

* **CSV export** (`frontend/src/modules/budgetCsv.ts`, button "Download CSV" in the lazy `budgetView` chunk).
  * Built in the browser from the rows the step already loaded: **no new route, no new surface, no server copy**. A route would only have repeated the summary logic that the page already runs, and it would have needed an owner-only endpoint, a rate limit and a contract entry for no gain. The data never leaves the page except as the file the person saves; the public payload is untouched.
  * Layout: UTF-8 with a byte-order mark (Excel reads it as UTF-8), comma separated, CRLF, RFC 4180 quoting. Block 1, one row per expense: date (ISO), category, description, amount in the original currency, currency, planned or actual, amount in the trip currency (empty when the currency has no rate), the rate used (1 for the trip currency, empty without a rate). Block 2, after a blank row: totals by category (planned, actual, signed difference) in the trip currency, and one line per currency left out for lack of a rate.
  * Numbers are **locale-neutral**: exact decimal text from the integer minor units (JPY 1500 is `1500`, USD 1250 is `12.50`), dot decimal, no grouping, no symbol. Column titles and category and type names follow the interface language. A spreadsheet in a decimal-comma language (Spanish Excel) may need Data, From text/CSV with the comma delimiter to read the numbers as numbers. We did not switch to `;` or add a `sep=` line: that would make the file locale-dependent and break other readers.
  * Rounding is the app's: per line, half up, totals are sums of the rounded lines, so the file adds up to what the page shows.
  * **CSV injection**: a text cell that starts with `=`, `+`, `-`, `@`, tab, CR or LF gets a leading apostrophe, before quoting. Numbers are produced only from integers by this module (a signed difference stays a number). Not covered: a formula hidden behind leading spaces (spreadsheets do not run those) and full-width look-alikes (not formulas).
  * Tests: `frontend/tests/budget-csv.test.ts` (quoting, injection, rounding half up, exponents 0, 2 and 3, maximum amount, ordering, Spanish labels with dot decimals), the view tests in `trip-edit-budget.test.ts`, and `tests/e2e/budget.spec.ts` (a real download, BOM, rows, keyboard).
* **Link with transit legs** (the optional link of section 8). First as a hand-off: the owner's "Add to budget" on a leg opens the Budget step with the add-expense form filled in (planned, transport, description from mode, carrier, number and the two stops, the day the leg departs) and the cursor on the amount. The draft is in memory only (`modules/budgetPrefill.ts`), the booking reference never travels, collaborators do not see the button. The stored relationship came afterwards, see section 14.
* **Spanish and real-browser checks** (the pending item of slice 1). The Budget step was verified in Spanish: labels, categories, chart legend and bar labels, table headers and caption, errors, empty states, the load error. Two gaps were fixed: the dates in the expense list and the saved-rate line were raw ISO text (now localized: "2 mar 2026"), and the rate placeholder was `0.0066` in every language (now `0,0066` in Spanish). Tests: a Spanish sweep in `trip-edit-budget.test.ts` (no English word, no message key, Spanish dates and placeholder) and `tests/e2e/budget-es.spec.ts`. Real browser (chromium) specs: `budget.spec.ts` (flow, folds, stacked table on a phone, pattern-filled chart with its table, keyboard, square corners, no emoji; 390 and 1280, light and dark) and `budget-a11y.spec.ts` (axe, wcag2a to 22aa, light and dark, 375 and 1280, three states; added to the axe step of `security.yml`). The budget routes now exist in the e2e fakes (`tests/e2e/fixtures/mockBudget.ts`, answering the envelopes of `backend/src/routes/budget.ts`; anything else under the budget paths is rejected loudly).

### Stays out

* **ECB rate suggestion (option B of section 4): not built, needs an owner decision.** It adds a server-side outbound call to a third party and a new external dependency (uptime, terms, a daily job and a cache) that v1 explicitly excluded; the ECB itself says its rates are for information only, and several currencies are not covered. The manual rate stays the only source. Decision needed: "Allow a daily server-side fetch of the ECB reference rates, shown only as a suggestion the owner must accept? Yes / No."
* ~~A stored link from an expense to a leg (`transit_id`) and a price on a leg~~: built, see section 14.
* Sharing the budget with companions or on a public link: still an owner decision; today it is never included.
* Excel-locale delimiter handling (see CSV above).

## 14. Leg price and expense-to-leg link (migration 0030, 2026-11-07)

The backlog item of section 8: the budget can now say which expense belongs to which leg, and the leg shows its price. One migration, `0030_budget_transit_link.sql`, forward-only and idempotent (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, the check constraint added only when absent), journal `when` after 0029's.

### Data

* `transits.price_minor` (bigint, null) and `transits.price_currency` (char(3), null): the same units and limits as an expense (integer minor units 0 to 1e12, upper-case ISO 4217 code). A `CHECK` (`transits_price_check`) makes them both set or both null. Zero is allowed (a free leg). The request schema (`validation/schemas.ts`) uses the budget's own `currencyCode` and `MAX_AMOUNT_MINOR`, so a leg and an expense cannot disagree about what a valid price is, and a request that sends only one of the two is a 422 (both `null` clears the price).
* `trip_expenses.transit_id` (integer, null) `REFERENCES transits(id) ON DELETE SET NULL`, with a partial index on the non-null values. Deleting a leg (directly, with its stop or with its trip) keeps the expense and clears the link; deleting the trip removes both.
* **Same trip is checked by the route, not by a composite foreign key.** A composite `(trip_id, transit_id)` key could not use `SET NULL` on one column before PostgreSQL 15 (it would try to null `trip_id`, which is `NOT NULL`), and the production version is not pinned here. `POST` and `PATCH /expenses` look the leg up scoped by the trip (`getTransit`) and answer 422 `transit_id` for a leg of another trip, of another owner or a missing one. The same lookup is the IDOR guard: an id from someone else's trip behaves like a missing one.

### Privacy (the part to keep an eye on)

The leg routes are readable by every role and writable by editors, while the budget is owner only. So the price lives on a row that collaborators can reach, and is therefore handled exactly like the booking reference already was:

* `GET /trips/:id` and `GET /trips/:id/transits` drop `price_minor` and `price_currency` for a role without `owner_data`; an editor's `POST` or `PATCH` of them is dropped from the body (the stored price stays) and from the answer (`withoutOwnerFields`, one list of owner-only leg fields in `db/queries/transits.ts`).
* The public share payload and the calendar feed project both columns out (`PUBLIC_TRANSIT_COLUMNS`). `transit_id` is a column of `trip_expenses`, which no trip query selects.
* Tests: `collaboration-matrix.test.ts` (editor and viewer never see the price in the trip payload or the legs list, an editor cannot write one, the public page has neither), `transits.test.ts` (public payload), `calendar.test.ts` (feed).
* The price is part of the leg row, so `If-Match` applies to it like any other field (a stale save is a 409 `stale_trip`).

### Interface (no new modal)

* Route step, leg editor, "More details": a "Price (optional)" amount and a currency select, owner only (collaborators get no field). Both or neither; an amount without a currency (or the reverse, or a bad amount) is said in words next to the field and not sent. The collapsed leg line shows the price when it is valid.
* Budget step, expense form: a "Transport (optional)" select listing the trip's saved legs (hidden while there are none); the expense list shows "For Train Hikari 503: Tokyo to Kyoto". "Add to budget" on a leg now also sets that leg and, when it has a price, its amount and currency (a foreign currency asks for its rate like any other).
* CSV: a last column "Transport" with the leg's name (neutralised like any text). Last, so the existing columns keep their place. There is no CSV import in the app, so there is nothing to import into.
* The account export is **version 4**: each leg carries `price_minor` and `price_currency`, each expense `transit`, the index of its leg in the same trip's `transits` (the convention of `from_stop`), or `null`.

### Not done

* The leg price is not added to the budget automatically: the totals only count expenses. "Add to budget" creates the expense (and links it), so a priced leg that was never added is not a cost in the summary. Counting leg prices directly would double count the leg once its expense exists, so it needs a rule the owner has not chosen.
* Changing a leg's price does not update the linked expense (and the reverse). They are two figures the owner keeps; the link only says which belongs to which.
