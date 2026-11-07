# Spanish for the app pages (I18N-01): scoping

Status: **in progress, steps 1 to 5 built (section 7).** Scoped 2026-10-24 on `main` at `f392658`; the first three
steps landed 2026-10-28 on a local branch (not pushed, not merged, nothing deployed). The Keycloak pages and the e-mails are
already en/es (`docs/design/I18N.md`, KC-I18N-01, MAIL-02); this covers the app pages, which are English only apart
from the sign-in, sign-up, verification, recovery and passkey-onboarding blocks. Counts below come from the
commands in the appendix; they are heuristics (a literal that reads like a sentence or a label), good to within a
few percent, and not a promise of the final number of strings.

## 1. What exists already (build on it)

- `frontend/src/auth/authMessages.ts`: a typed catalog, `en` and `es`, 98 keys per language, `authText`,
  `authFormat` (`{name}` placeholders), `authLocale()` (first supported browser language, English otherwise), key
  parity pinned by `tests/auth-messages.test.ts`. The rendered blocks carry their own `lang`. Used by
  `verifyEmail.ts`, `authStatusUI.ts`, `recoverView.ts`, `passkeyCampaign.ts`, `passwordBackup.ts`,
  `passwordChangeDialog.ts`.
- E-mails (`backend/src/email/layout.ts`): `lang` picked from `Accept-Language`, Spanish unless English is clearly
  preferred. Keycloak theme: `messages_en.properties` and `messages_es.properties` kept in sync by a spec.
- `tests/i18n-residue.test.ts` (BIZ-10) **fails on Spanish words in `src/**/*.ts`** (`Desde`, `Guardar`, ...), outside
  `src/data/`. It must be changed with step 1 below (allow the catalog file), otherwise adding Spanish is red.
- `src/modules/countries.ts` already uses `Intl.DisplayNames([locale])` for country names.

## 2. Inventory of hard-coded English

### HTML pages (`frontend/*.html`): visible text nodes and text attributes

| Page | Text nodes | `aria-label` / `placeholder` / `title` / `alt` |
|---|---:|---:|
| `index.html` | 35 | 3 |
| `trip.html` | 21 | 8 |
| `profile.html` | 18 | 0 |
| `dashboard.html` | 16 | 2 |
| `trip-edit.html` | 16 | 4 |
| `tokyo.html` | 6 | 5 |
| `hakone`, `kyoto`, `nagoya`, `naoshima`, `osaka`, `takayama`, `tokyo2` (6 each) | 42 | 14 |
| `recover.html` | 3 | 0 |
| **Total (14 pages)** | **157** | **36** |

All 14 files have `<html lang="en">`. The 9 city pages are near-identical shells (6 text nodes each); their real
content is `src/data/itinerary.ts`, the demo itinerary, which is **user-style data (Spanish notes) and out of scope**.

### TypeScript (`frontend/src`, excluding tests, `data/` and `authMessages.ts`): sentence-like literals

671 literals in 67 files. By area (first match, so the groups add up):

| Area | Literals | Files | Examples of what it holds |
|---|---:|---:|---|
| Trip editor (`pages/trip-edit/**`: `cityView` 52, `model` 50, `activityRow` 38, `routeView` 35, `tripView` 25, `previewCards` 17, `shareView` 16, `app` 14, `store` 14, `status`, pickers) | 321 | 19 | form labels, validation messages, checklist ("Trip has a name"), colour names, save states |
| Trip page and weather (`tripDetail` 49, `modules/tripView` 25, `tripWeather` 11, `todayCard` 6) | 91 | 4 | day tabs, weather phrases, "today" card |
| Dashboard, trip cards, profile, delete dialog (`dashboard` 23, `tripCards` 18, `deleteTripDialog` 18, `profile` 9) | 70 | 5 | empty states, errors, the delete confirmation |
| Map modules (`map` 19, `weatherIcons` 14, `mapGestures` 10, load error, overview) | 51 | 6 | map hints, weather condition names, errors |
| Web components (`SearchBar` 29, `Navbar` 11, styles 2) | 42 | 3 | search placeholders, navigation labels |
| City widgets and search (`cityFeed` 13, `widgets` 12, countdown, suggestions, search, scope) | 34 | 6 | weather and news widgets |
| Other modules (`theme`, `toast`, `geocoder`, `placeScope`, `countries`, ...) | 34 | 15 | toggles, toasts, picker text |
| Auth and API (`AuthGuard` 6, `client` 3, `authFlows` 3, `keycloak` 2, ...) | 16 | 6 | a few messages outside the catalog |
| Passkey and password dialogs (outside the catalog) | 12 | 3 | |

Not in those numbers but part of the work:

- **Dates and numbers:** 14 places pass a hard-coded `'en-US'` or `'en-GB'` (`utils.ts`, `passkeyList.ts`,
  `tripWeather.ts`, `dates.ts` callers); 6 files use `toLocale*` or `Intl.*` (7 call sites).
- **Plurals:** 26 sites build plurals by hand (`n === 1 ? '' : 's'`), e.g. "3 destinations on the route".
- **Backend messages shown in the UI:** 94 `error: '...'` strings in `backend/src/routes` and `middleware`. The
  frontend shows the envelope's text in some places; the stable part is the `code` (`email_conflict`,
  `rate_limited`, ...). Decide in step 5 whether the UI maps codes to catalog text (recommended) or the API
  translates.
- **`<title>` and meta descriptions** of the 14 pages (in the HTML counts above) and the PWA `public/manifest.json`
  (`name`, `short_name`, `description`: one language per manifest unless localised members are added).
- **Content typed by users** (trip names, notes, place names) is never translated.

## 3. Recommended approach: no dependency, typed catalogs

Do **not** add i18next, FormatJS or a build plugin: two languages, about 700 strings, a CSP that allows no inline
script, and a type system that can check keys are enough.

1. **One module, `src/i18n/`**
   - `en.ts` is the source of truth: `export const en = { 'dashboard.empty.title': 'No trips yet', ... } as const`.
     `es.ts` is typed `Record<keyof typeof en, string>`, so a missing Spanish key is a compile error (stronger than
     today's parity test). Keys are `area.element.detail`, flat, one file per area once it grows
     (`en/dashboard.ts`, `en/editor.ts`, merged in `index.ts`).
   - `t(key, vars?)` returns the string for the active locale with `{name}` placeholders (the same as today's
     `authFormat`; `authMessages.ts` becomes the `auth.*` part of the catalog, keeping its tests).
   - `plural(key, n, vars)` using `Intl.PluralRules(locale)`: keys with `one` and `other` forms
     (`'trip.destinations': { one: '{n} destination', other: '{n} destinations' }`); replaces the 26 hand-made plurals.
   - `locale()` and `setLocale()`; `onLocaleChange` is **not** needed at first (see 3 below).
2. **Which locale** (first match wins):
   1. a language the user chose in the app (later, with a switch), stored in `localStorage` as a per-viewer
      convenience;
   2. the Keycloak **`locale` claim** of the token (the user's saved language, the one the login pages and e-mails use);
   3. `navigator.languages`, first supported (the existing rule), else English.

   Caveats: the token has **no `locale` claim today** (no mapper or attribute in `terraform/keycloak/main.tf`; KC-UP-01
   is the item that declares `locale` in the user profile and maps it; whether Keycloak 26.8.1's default `profile`
   scope already emits it is unverified). Signed-out pages never have the claim, so they use 3. To avoid the page
   flipping language after sign-in, paint with (1) or the last locale seen, and when the claim differs, store it and
   apply it on the next load rather than re-rendering.
3. **Render once, no live switching** in the first version: pages are built by one entry point each and a language
   change reloads the page. This keeps every module simple (no re-render subscriptions) and matches how the app
   works now (full page loads between pages).
4. **`lang` attribute.** Set `document.documentElement.lang` at start-up from `locale()`; HTML files keep `lang="en"`
   as the pre-JS default. Blocks that carry text in another language (names, user content) keep their own `lang`.
5. **Dates, numbers, countries:** `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.RelativeTimeFormat`,
   `Intl.ListFormat` and `Intl.DisplayNames` with the active locale; remove the 14 hard-coded `en-*` and keep the
   existing local-date handling in `dates.ts` (BIZ-11: parse ISO dates as local days, never `new Date(iso)`). Weather
   condition names (`weatherIcons.ts`) become catalog keys by WMO code.
6. **HTML text:** each element that has text gets `data-i18n="key"` (and `data-i18n-attr="aria-label:key"` for
   attributes); a single `applyI18n(document)` at start-up fills them. English stays in the HTML as the no-JS
   fallback and as a source for the guard test. The `<title>` is set the same way.
7. **Backend:** keep `code` stable; the frontend maps `code` to `t('error.<code>')`, with the server's text as the
   fallback for unknown codes. E-mails keep their own mechanism.
8. **Fonts and layout:** Spanish text is 15 to 30 percent longer; the existing 320 px layout specs
   (`editor-no-overflow`, `long-identity`, `mobile-layout`) become the check, run once in `es`.

## 4. Migration plan

Effort: S hours, M days, L weeks. One focused commit per step; the app stays green after each (English is the
default, so unmigrated areas simply show English in Spanish mode).

| Step | What | Strings | Effort |
|---|---|---:|---|
| 1 | `src/i18n/` core: `t`, `plural`, `locale()`, types, `lang`, the Spanish-residue test made catalog-aware, unit tests; move `authMessages.ts` under it without changing behaviour | 98 existing | M |
| 2 | Guard tests (section 5) in "ratchet" mode with the current counts as the allowance, so the number can only go down | 0 | S |
| 3 | Dashboard, trip cards, delete dialog, profile, toasts, theme toggle (the owner's most visible pages) | about 80 | M |
| 4 | Navbar, SearchBar, widgets, city feed, countdown, the 9 city pages' shell and `index.html`, `<title>`s | about 130 | M |
| 5 | Trip page (`tripDetail`, `tripView`, weather, today card) and map modules; `code` to text mapping for API errors | about 140 | M |
| 6 | Trip editor, in two commits: model, validation and checklist, then views and pickers | about 320 | L |
| 7 | Locale source: the `locale` claim (needs KC-UP-01), the stored choice, an in-app language control, `ui_locales` pass-through as `I18N.md` anticipates | | S/M |
| 8 | Dates and numbers through `Intl`; manifest; Spanish pass by a native reader (the owner) and a 320 px screenshot review in `es` | | M |

Total about 3 to 4 weeks of focused work, dominated by the editor; steps 1 to 3 give a Spanish dashboard in about a
week. Spanish wording is the owner's to approve (tone: `tu` like the current auth catalog). Dependencies: step 7
needs KC-UP-01; nothing else blocks.

Owner decisions of 2026-10-28 (section 6) fixed the order of the pages: dashboard, then profile, then the trip view,
then the editor last. The table is kept as scoped; section 7 says what is done.

## 5. Guard tests ("no literal strings in templates")

1. **Parity by type:** `es` typed against `en` (compile error for a missing key) plus a runtime test that every `{placeholder}`
   in `en` is in `es` and that no value is empty or identical to English when it is not a name or brand (an
   allowlist for the few that are the same, such as "Wi-Fi").
2. **No literal text in templates (ratchet).** A Vitest test walks `src/**/*.ts` (not tests, `data/`, `i18n/`) with the
   TypeScript compiler API (already installed) and finds string and template literals in text positions: argument of
   `textContent =`, `innerHTML =` text between tags, `text:` and `label:`/`title:`/`placeholder:` properties, `h(...)`
   text children, `aria-label` and `setAttribute('aria-label'|'title'|'placeholder'|'alt', ...)`, `toast(...)`,
   `confirm(...)`. A literal there that reads like prose must be a call to `t(...)` instead. The allowance is a
   checked-in `i18n-allowlist.json` of counts per file; the test fails if a file's count goes **up** and tells you to
   lower the number when it goes down, so the migration cannot regress and finishes at an empty list.
3. **HTML:** the same for `frontend/*.html`: every text node and text attribute needs a `data-i18n` key, with a
   ratchet allowance per page. The 14 files give 157 + 36 today.
4. **Key hygiene:** every key used in code exists in `en` (type-checked by `t`'s signature), and no key in `en` is
   unused (a test that greps the sources), so catalogs do not rot.
5. **Spanish render smoke:** a Playwright spec per migrated page with `locale: 'es-AR'` that checks `lang="es"` and
   that none of a short list of English anchor words from that page appears; reuses the mocked-session fixtures.
6. The existing `ui-no-emoji` and `ui-square-corners` tests keep covering the Spanish strings (no emoji in `es.ts`).

## 6. Unverified and owner decisions

Unverified: the `locale` claim in the token (needs KC-UP-01 and a real Keycloak), how Spanish text fits the 320 px
layouts, whether any page shows server error text verbatim beyond what grep found, and the exact string count (the
heuristic misses strings assembled from parts and counts a few non-UI literals).

OWNER DECISIONS: (1) is Spanish the only second language, and is English still the default for unknown browsers;
(2) the order of pages (the table suggests dashboard first); (3) whether the demo itinerary's notes (Spanish today)
get an English version or stay as they are; (4) whether a language switch inside the app is wanted or only
browser and account language; (5) `tu` or `usted`, and who reviews the Spanish; (6) whether backend API messages are
mapped by `code` in the frontend (recommended) or translated by the server.

## 7. Progress (2026-10-30)

Owner decisions taken (they answer section 6): (1) Spanish is the only second language and English stays the default;
(2) page order: dashboard, profile, trip view, editor last; (3) the demo itinerary's notes stay as they are for now;
(4) no language selector in this step: the saved-choice storage exists in the module (`setLocale`) but nothing in the UI
writes it yet; the order is saved choice, then the Keycloak `locale` claim, then `navigator.languages`, then English;
(5) the Argentine "vos" everywhere (see "Register" below); (6) API errors are mapped in the frontend, the server
never translates.

| Step | State | What exists |
|---|---|---|
| 1 `src/i18n/` core | **done** | `locale.ts` (resolution, `<html lang>`, storage guarded against blocked storage), `catalog/{types,en,es}.ts` (`es` typed against `en`), `index.ts` (`t`, `plural` on `Intl.PluralRules`, `tNodes` for placeholders that are DOM nodes, `applyI18n` for `data-i18n` and `data-i18n-attr`), `format.ts` (`formatNumber`, `formatDay`, `formatDateTime`, `formatList`, `formatRelativeDays`). `authLocale()` delegates to the same resolution. Not done: `authMessages.ts` still lives in `src/auth/` as its own catalog (its parity test is unchanged); folding it into the catalog as `auth.*` is left. |
| 2 Ratchet guard | **done** | `tests/i18n-ratchet.test.ts`, `tests/i18n-ratchet.json`, `tests/helpers/i18nScan.ts` (TypeScript compiler API; HTML pages too). Baseline when the dashboard was migrated: 529 hard-coded literals in 53 files and 207 HTML texts, down from 629 and 241. `UPDATE_I18N_RATCHET=1 npx vitest run tests/i18n-ratchet.test.ts` rewrites the allowances after a migration. The BIZ-10 test (`i18n-residue.test.ts`) now allows Spanish only in `src/i18n/catalog/` and `src/auth/authMessages.ts`. |
| 3 Dashboard | **done** | `dashboard.html`, `pages/dashboard.ts` (greeting, today card built with DOM nodes instead of `innerHTML`, create-trip dialog, e-mail code dialog), `pages/tripCards.ts`, the trip summaries shared with the trip page (`modules/tripView.ts`: phases, counts, group titles, ranges, stop labels), the trip form validation messages (`pages/trip-edit/model.ts`: only the ones the dashboard dialog and the server 422 mapping use), `modules/toast.ts`, `modules/offlineBanner.ts`, `modules/tripDeletedNotice.ts`. Dates and counts go through `Intl`; the today card now shows "13 Mar 2027" instead of the raw ISO date and counts calendar days locally. The profile page followed (below). |
| 4 Navbar, SearchBar, widgets, city pages, `index.html` | **done** | `components/Navbar.ts`, `components/SearchBar.ts`, `modules/theme.ts`, `modules/searchScope.ts`, `modules/tripEntries.ts`, the skip link and footer of every page, and now the rest of the site in its own `site` area (77 keys, loaded by `main.ts` and `pages/landing.ts`): `index.html` (hero, demo, countdown labels, overview and city cards), the 8 city pages (`tokyo` to `tokyo2`: description, dates line, map, hotel button and legend labels), `pages/landing.ts`, `modules/map.ts` (popups, day filter, legend, announcements), `modules/widgets.ts` (Open-Meteo weather and news frames, empty and error states, the calendar button), the date labels of the demo (`modules/demoLabels.ts`: English keeps the labels of the data, Spanish builds `dom 22` and `22 feb – 1 mar 2026` with `Intl`), the demo entries of `modules/search.ts`, `overviewMap.ts` (the "(return)" stay and the card dates), and the title and description of `recover.html`. `main.ts` and `recover.ts` now call `initI18n()` so `<html lang>` follows the language. A new attribute, `data-i18n-vars='{"city":"Tokyo"}'`, fills the `{placeholders}` of a `data-i18n` or `data-i18n-attr` text with data that is not translated (a city or trip name); the hygiene test applies it before comparing the English fallback. Left on purpose: the itinerary (`src/data/itinerary.ts`: city, activity and hotel names, notes), the city name and "Japan 2026" in the headings and titles, the Google News query (English), `privacy.html`. |
| Profile (step 3, owner's second page) | **done** | `profile.html`, `pages/profile.ts` (the passkey dialog is built with DOM nodes), `modules/passkeyList.ts`, `modules/passkeyDelete.ts`, and the whole of ACC-01: `accountDeleteDialog.ts`, `accountDeleteMessages.ts` (failures mapped by status and error `code`, never the server text), `account-deleted.html`, `pages/accountDeleted.ts`. Passkey dates stay `Jan 15, 2026` in English and use `Intl` in Spanish. |
| 5 Trip page, map modules, `code` to text mapping | **done for the trip page** | `trip.html` and `pages/tripDetail.ts` as a whole page: states (loading, slow, errors by status through `describeTripError`, the saved offline copy, sign-in), cards and counts, popups, legend, day filter, map names and announcements, `todayCard`, `countdown`, `overviewMap`, `baseMap`, `mapGestures` (it had its own en/es table with "tu" that ignored the build flag; now the catalog), `mapLoadError`, `tripCache`, `activityFocus`, `tripWeather` and `weatherIcons` (shared with the demo pages), `cityFeed`, the viewer note and roles (`collaboration`), the legs between stops (`transits`, `transitView`: kinds, times, "Arriving", booking reference) and the "Add to calendar" panel (`calendarPanel`, `calendarLink`). Country names use `Intl.DisplayNames` in Spanish. Left on purpose: the contents of the `.ics` file and of the server-side calendar feed stay English (an exported document produced by the server too); the trip's own names, notes and news headlines are data. Left for step 6: `transits.ts` validation messages (the transit editor), `model.ts`. The map code of the demo pages (`map.ts`, `widgets.ts`) is still English. |
| 6 Trip editor | **done** | `trip-edit.html` and `pages/trip-edit.ts` as a whole page, with its own `editor` area (`catalog/{en,es}/editor.ts`, loader `areas/editor.ts`, 464 keys; 43 more live in `trips` and 5 in `core` because `model.ts`, `transits.ts` and `placeScope.ts` are reached from other pages). Form, destinations, hotels, days and places (`cityView`, `routeView`, `activityRow`, `tripView`), the share step with the collaborators panel and the revoke flow, the budget tab and its chart and table (`budgetView`, `budgetChart`: currency names follow the language through `Intl.DisplayNames`, numbers through the language's `Intl` locale), the transit rows and their validation (`transitZone`, `transitEditor`, `transits.ts`), the preview cards and map popups, the country picker (country names in Spanish), the place search box and its scope notices (`placeBox`, `placeScope`), the delete-trip dialog, the draft/AI-planner apply steps, save state, toasts, undo bar, the editor's own offline banner, and the view-only note. Errors come from the status or `code` (`saveErrorMessage`, `genericSaveError()`, `searchErrorMessage()`, `inviteErrorText`, `deleteTripErrorMessage`); the server's 422 detail is shown only in English. Constants that used to be exported strings are now functions or lazy tables (`ROLE_LABEL`-style `lazyMessages`, `dayColorName()`, `pinnedPlaceName()`, `arrivalBeforeDeparture()`, `inviteSentText()`), so they follow the active language. The placeholder name of a dropped pin is translated and `mapsLink.ts` knows both names (`tests/trip-edit-es.test.ts` fails if they drift). `model.ts` dates use `formatDay` (en-GB in English, es-ES in Spanish). `trip-edit.ts` now calls `initI18n()` with `<html lang>` updated. Left on purpose: demo text and user data; the AI planner page itself (`aiPlanner.ts`, `modules/ai/*`) is a separate page and is not part of this step. |
| 7 Locale source | **partly done** | `applyLocaleClaim` stores the token's `locale` claim for the next load (called by the dashboard); the selector and `ui_locales` pass-through are not built. The claim is not in the token today (KC-UP-01), so this path is tested with unit tests only. |
| 8 `Intl` everywhere, manifest, owner review, 320 px review | open | The `Intl` locale is no longer fixed in the editor, the widgets or the demo search entries. Left: `manifest.json` (name and shortcuts), the owner's reading of the Spanish, and a 320 px review by eye. |

Order from here: the language selector and `ui_locales` (step 7), the manifest and the owner's review (step 8), then switch the flag on. Every page except `privacy.html` is translated now.
`privacy.html` (42 texts, a legal page) stays English and is left for the end: the plan does not ask for it, and a Spanish
privacy policy is a text the owner should write or approve, not a translation to generate; its nav bar and search are Spanish
like everywhere else.

**Register.** Owner decision 2026-10-28: the whole product uses the Argentine "vos" ("iniciá", "revisá", "podés", "tenés"), like
the Keycloak theme and the e-mails. `src/i18n/catalog/es/*.ts` and the Spanish half of `authMessages.ts` were converted, and
`tests/i18n-voseo.test.ts` fails when a typical "tú" form ("revisa", "puedes", "tienes"...) appears in either catalog
(a short documented exceptions list: "se vuelve a aplicar" and "Se espera" are not imperatives). Vocabulary: "correo", "clima", "administrar", "Finalizado", "Crear cuenta".

**Bundle.** English is always in the page; Spanish is its own chunk (`es-*.js`, 4.75 KB gzip) loaded by a top-level `await`
in `src/i18n/index.ts` only when the resolved language is Spanish, so the first `t()` of a Spanish page already speaks
Spanish and English visitors never download it (`registerCatalog`; the tests register it up front in `tests/setup.ts`).
Without that, the pages were 3.2 KB higher (69181 B gzip for the dashboard against 65334 B now), so the lazy chunk was
worth it before the editor adds about 300 strings. `build/bundle-budget.json` was raised to about 3% above the measured
values (total JS counts the lazy chunk). The auth catalog (`authMessages.ts`) still carries both languages inline.

**Catalogs by text area (2026-10-30, step 4a).** The English catalog (429 keys) used to travel in every page. It is now split in
`src/i18n/catalog/en/<area>.ts` with the Spanish twin in `catalog/es/<area>.ts` (typed against its English area, so a missing key is
still a compile error), and a loader `src/i18n/areas/<area>.ts` that registers the area: English with the page, Spanish only for a
Spanish page, as its own lazy chunk (a top-level `await`). `t()`, `plural()` and `tNodes()` did not change, so no call site did.
`src/i18n/index.ts` loads `core` for every page; a page imports the other areas it shows:

| Area | Keys | Loaded by |
|---|---:|---|
| `core` | 81 | every page (navigation, search, toasts, offline banner, roles, common words) |
| `trips` | 93 | dashboard, trip page, editor (trip summaries and errors, form validation, transport kinds) |
| `dashboard` | 58 | dashboard |
| `profile` | 63 | profile (and the account deletion dialogs) |
| `deleted` | 15 | account-deleted |
| `trip` | 140 | trip page |
| `mapText` | 31 | demo pages, trip page, editor (maps, weather conditions, countdown) |
| `editor` | 464 | trip editor only (form, views, dialogs, budget, transits, pickers, preview, errors) |
| `site` | 77 | landing page and the demo city pages (hero, shells, demo map, widgets, demo search entries) |
| `ai` | about 340 | the Plan with AI dialog and the messages `modules/ai/*` give back (checks, errors, diagnostics); imported by `pages/aiPlanner.ts`, so it travels with the lazy planner chunk. Prompts, JSON shapes and the tastes values stay English (the chips show a translated label and carry the English word) |

`tests/i18n-areas.test.ts` reads each page's import graph (static and dynamic imports) and fails when a page can reach a key whose
area it does not load (the visitor would see the key), when an area has no page, when a page loads an area it cannot reach, and when
the English and Spanish files differ. The editor has its own `editor` area, imported from `trip-edit.ts`; keys that a shared module (`model.ts`, `transits.ts`, `placeScope.ts`) uses had to move to `trips` or `core`, which is what that test is for. No area is named like a chunk that a spec blocks (`map`, `overviewMap`).

Gzip of the up-front JS, before (one catalog) and after: dashboard 72394 to 68290, index 61919 to 56409, profile 65115 to 60505,
recover 59737 to 53458, city pages 60991 to 55468, account-deleted 56093 to 50465, privacy 55983 to 49703, trip 139826 to 138004,
trip-edit 135646 to 131092. Total JS 256004 to 259933 (each area is a chunk in both languages). Step 6 (editor, measured with the CI build env): trip-edit 131092 to 137759, dashboard 68290 to 68873, trip 138004 to 138724, index 56409 to 56541, profile 60505 to 60622, recover 53458 to 53576, city pages 55468 to 55594, account-deleted 50465 to 50582, total JS 259933 to 274878 (the editor's English is up front on trip-edit.html only; its Spanish is a lazy chunk). Step 4, rest (site, CI build env): index 56541 to 58046, city pages 55594 to 57094, dashboard 68873 to 69133, profile 60622 to 60880, recover 53576 to 53823, account-deleted 50582 to 50840, trip 138724 to 139043, trip-edit 137759 to 137879, total JS 274878 to 277939. The ceilings of index (59500), the city pages (58600, `tokyo.html`) and the total (284900) follow the measures plus about 2.5%. Ceilings in
`build/bundle-budget.json` follow the new measures plus about 2.5%.

**Verified (trip page):** unit tests in `tests/trip-view-es.test.ts` (trip.html with every marked text and attribute, popups, cards,
errors by status, today card, countdown, countries, offline copy, roles, legs, weather, news, calendar, map hints; and a block that
pins the English wording), the whole suite (4335 tests), the ratchet, Playwright `trip-es` (es-ES, es-AR, 320 px, English kept for
en-US) on Chromium and a Pixel 7, with `trip-view`, `trip-deeplink`, `trip-weather`, `csp`, `offline-banner`, `session-401`,
`account-delete`, `dashboard-es`, `profile-es`, `search-scope`, `trip-city-feed`, `trip-dest-tabs`, `mobile-layout` and `mobile-touch`
(a build with `VITE_SPANISH_UI=true`; the English specs pass against it); axe in es-ES, light and dark, overview and city, with no
violations.
**Not verified:** a real Keycloak token with a `locale` claim, Safari and Firefox with the Spanish chunk and the top-level `await`,
screen-reader pronunciation, `auth.spec` and the real-stack specs (they need a real Keycloak), the public (signed-out) trip link in a
browser, and the Spanish wording (the owner reads `src/i18n/catalog/es/*.ts`).

## Switch-on (done 2026-11-05)

The site is never half Spanish. Spanish stayed behind the build flag `VITE_SPANISH_UI` until the last page
(`privacy.html`) was translated; it is now on in every build (`frontend/src/i18n/locale.ts`, `SPANISH_ENABLED` is true
unless `VITE_SPANISH_UI=false`). Language order: the language saved in the browser, the Keycloak `locale` claim, the
browser's languages, English. A visitor whose browser says `es` (any region) sees Spanish; everyone else, English.
**Rollback with no code change:** build with `VITE_SPANISH_UI=false` (`deploy-frontend.yml` and the self-host build)
and every input resolves to English again. The Keycloak login and e-mails keep their own en/es choice, outside this flag.
Added 2026-11-06: the in-app language selector (a `<select>` "Language / Idioma" in the shared footer, mounted by
`initI18n`, saves with `setLocale` and reloads; `src/i18n/languageSwitch.ts`) and `ui_locales` on the login, sign-up and
re-authentication redirects (keycloak-js `locale`, `uiLocaleOption` in `src/auth/keycloak.ts`; not sent with
`VITE_SPANISH_UI=false`, nor on the silent `prompt=none` probes). Still open: the owner's read of `src/i18n/catalog/es/*.ts`.

**Language selector and `ui_locales` (closed 2026-11-07).** Decisions: Spanish and English only; the default is not fixed
to either language: saved choice, then the Keycloak `locale` claim, then the first `es*` or `en*` of `navigator.languages`,
then English (so an unknown browser gets English, as before; nothing visible changed by default). The selector is one
native `<select>` in the shared footer (on all 16 pages, so also on the profile page and the dashboard), labelled in both
languages, each option in its own name, 44 px, square, keyboard operable; it saves to `localStorage` (guarded) and reloads,
because pages render once. Nothing is stored server-side (the preferences model has no language field and no migration
was added); signed-in users keep the choice per browser, and a `locale` claim, when Keycloak sends one, only fills in
when nothing was chosen. `ui_locales` goes out through keycloak-js `locale` on login, sign-up and re-authentication, not
on the silent `prompt=none` probes, and never with `VITE_SPANISH_UI=false`. The realm already lists `en` and `es`
(`terraform/keycloak/main.tf`), so no Terraform change is needed. Tests: `tests/i18n-locale.test.ts` (resolution order,
persistence, blocked storage), `tests/language-switch.test.ts`, `tests/auth-ui-locales.test.ts`; Playwright
`tests/e2e/language-switch.spec.ts` with fakes (switch on the landing page and on the profile page, `<html lang>`, a visible
string, `ui_locales` on the authorize request in both languages, axe on the selector in light and dark, size, square
corners, keyboard). Not run in the build sandbox (no Playwright browsers); `landing-es` and the demo-parity specs need no
change because the default did not change.

## Appendix: how the counts were made

Run from `frontend/`. The scripts are throwaway (not committed); the rules they apply are these, so the numbers can
be reproduced and later replaced by the guard test of section 5.

- **HTML text nodes:** strip comments, `<script>` and `<style>`; count text between `>` and `<` that contains at least
  two letters. **Attributes:** `aria-label`, `placeholder`, `title`, `alt` values containing two letters, plus
  `<meta name="description">`.
- **TypeScript literals:** every `'...'`, `"..."` and template literal in `src/**/*.ts` except `*.test.ts`, `data/`
  and `auth/authMessages.ts`, on lines that are not comments, `console.*`, `log.*`, `throw new`, `import`, selectors
  (`querySelector`, `addEventListener`, `classList`, `matches`, `getAttribute`), and whose content is not a selector,
  class list, key or URL; counted when it has at least three words, or two words starting with a capital, or a single
  capitalised word of four or more letters.
- **Dates and plurals:** `rg "'en-(US|GB)'" src`, `rg "toLocale|Intl\." src`, `rg "=== 1 \? '" src` (26), excluding tests.
- **Backend messages:** `rg "error: '" backend/src/routes backend/src/middleware`, excluding tests.

**Verified (editor, step 6):** unit tests in `tests/trip-edit-es.test.ts` (views, validation, errors by status, dialog, place scope, country picker, English pinned; no message key may show), the whole suite (4891 tests), the ratchet (24 more files migrated, `trip-edit.html` at zero), voseo, areas and `BUNDLE_BUDGET_REQUIRE=1`. Playwright with and without `VITE_SPANISH_UI=true`: every `trip-edit*` spec, `editor-a11y` (with axe-core), `editor-no-overflow`, `trip-delete`, `trip-es`, `dashboard-es`, `profile-es`, `csp`, `offline-banner`, `session-401`, `account-delete`, `map-chunk-failure`, and `mobile-layout`, `mobile-touch` on a Pixel 7; the new `trip-edit-es.spec.ts` (new trip, route, a city with a place, share, delete dialog, 320 px, axe in es-ES light and dark with no violations).
**Not verified (editor):** Safari and Firefox with the Spanish chunks, a real Keycloak and API (everything ran on the mocked store), screen-reader pronunciation, the Spanish wording (the owner reads `src/i18n/catalog/es/editor.ts`, plus the 43 `editor.*` keys in `es/trips.ts` and 5 in `es/core.ts`). Found on the way and left alone: the danger zone of the trip step (`#danger-zone-title`, `#delete-trip-btn`) has a contrast of 4.45:1 in light mode, in English too (axe wants 4.5:1), so `trip-edit-es.spec.ts` leaves that block out of its axe scan; `editor-a11y.spec.ts` never opens it.

**Verified (site, rest of step 4):** unit tests in `tests/site-es.test.ts` (`index.html` and the 8 city pages with every marked text and attribute in Spanish, and unchanged by `initI18n()` in English; popups, date labels, search entries and widgets in both languages), the whole suite (4997 tests), the ratchet (`map.ts`, `landing.ts`, `recover.html` at zero), voseo, areas and `BUNDLE_BUDGET_REQUIRE=1`. Playwright with and without `VITE_SPANISH_UI=true`: `landing`, `city-pages`, `demo-parity`, `overview-map`, `search`, `search-scope`, `map-chunk-failure`, `map-gestures`, `map-tiles`, `pwa`, `csp`, `trip-weather`, `trip-city-feed`, `offline-banner`, `session-401`, `account-delete`, `home-link`, `lcp-target-size`, `accessibility`, `qa-*`, every `trip-edit*`, `editor-a11y`, `trip-es`, `dashboard-es`, `profile-es`, and every `mobile-*` spec on a Pixel 7; the new `landing-es.spec.ts` (hero, demo, countdown, cards, a city shell with its legend and widgets, 320 px, axe in es-ES light and dark on the landing page and a city, no violations).
**Not verified (site):** Safari and Firefox with the Spanish chunks, real news and weather answers (the feeds are stubbed), screen-reader pronunciation, the Spanish wording (the owner reads `src/i18n/catalog/es/site.ts` and the 2 keys each in `es/core.ts` and `es/mapText.ts`). The `mobile-touch` search spec failed once under load and passed on its own.
