# UX/UI redesign v2 ("Editorial Minimal")

Origin: `docs/design/UX-AUDIT-CONSULTORIA.md` (audit and plan, validated against the live site and a signed-in account). This folder holds one note per module (what changed, the seven mobile-lens answers, evidence) and the screenshots. Work was split across six parallel agents, one per module, and integrated on branch `claude/bold-babbage-p0wmfr`.

## Modules
| # | Module | Note |
|---|---|---|
| 01 | Foundation: warm paper palette, indigo accent, display face (Instrument Serif, latin), IdP tokens regenerated | `01-foundation.md` |
| 02 | Landing and brand: visible hero image, one primary CTA, "Japan Trip" lockup shared with the sign-in page | `02-landing-brand.md` |
| 03 | City view: two panes from 1024 px, time column with connector, "Up next" card, quiet widget states | `03-city-view.md` |
| 04 | Map: muted light tiles, zoom-scaled markers, 44 px controls on touch | `04-map.md` |
| 05 | Dashboard and profile: whole-card link, banner without duplicate, calmer cover, profile fixes | `05-dashboard-profile.md` |
| 06 | Editor (conservative): 44 px targets, own-line title, delete apart from edit, bottom-edge room | `06-editor.md` |
| 07 | Brand: the owner's TPlan logo (SVG, one colour), strings, manifest, PWA icons, cloned Keycloak theme `japan-trip-v3` | `07-brand-tplan.md` |
| 08 | Containers: full-bleed sticky bar, three surface tiers, day groups as headings, banner replaces its card | `08-containers.md` |
| 09 | Editor navigation: Route is the home, Trip details card, Share and Budget in the header, Plan or Map as one switch | `09-editor-ia.md` |
| 10 | Map focus: pick a day, the other days dim, "All days" to go back | `10-map-focus.md` |
| 11 | Phone shell: theme as a System/Light/Dark select in the footer and profile, dashboard skeleton sized to the real card | `11-phone-shell.md` |
| 12 | Editor phone chrome: header band, city band and chips band; City details and Day options as toggles; 437 to 193 px above the first row | `12-editor-phone-chrome.md` |

Integration changes (not in a module): the display face also drives the shared page headers (`.header h1`, city titles) and the landing title (weight 400, because the face has one weight); "Travel Planner" is replaced by "Japan Trip" in the remaining meta strings; the `PENDING_TOKENS` allowance in `css-tokens.test.ts` is removed; bundle ceilings raised (see below); `COVERAGE.md` rows N24 to N34 (N33 phone shell, N34 editor phone chrome; N12 reworded) (renumbered after merging main, which took N14 and N20 to N23).

## Decisions taken
- Phone top strip: inside the app it is collapsed to zero height (the bottom bar is the navigation and the theme choice moved to the footer and profile); it stays in the DOM because the search field and its sheet are slotted in it. The landing keeps the 44 px brand strip (`data-phone-brand`). The not-yet-upgraded `<travel-nav>` reserves no height there either, so nothing shifts.
- Specs follow the redesign where behaviour changed on purpose (flat cards, photo hero, banner trip owns its card, dimmed instead of removed markers, muted light tiles, hero Sign up, collapsed strip); the frozen Keycloak themes v1 and v2 are exempt from the shared-token checks (`test.fixme`).
- Accent is indigo, not the vermilion of the audit: red is the danger colour and state must not rely on colour alone.
- Bundle ceilings raised, owner approved (2026-11-27): about +1 KB gzip CSS per page. Numbers and reason are in the `note` of `frontend/build/bundle-budget.json`.
- Marker palette untouched (owner decision in `DESIGN-TOKENS.md`); square corners, no emoji and static skeletons kept.

## Owner answers and decisions (2026-11-27)
The owner delegated these to the integrator ("trust your judgement, take the best-founded decision"):
1. **Date input format: no custom picker.** The `mm/dd/yyyy` seen in the audit came from the headless test browser (en-US locale). Native `<input type="date">` follows the user's OS locale, so a Spanish-locale phone already shows `dd/mm/yyyy`, and the native picker is the best mobile control (accessible, one-handed, no code to maintain). A custom picker would add weight and accessibility risk to fix a problem real users do not have. No change.
2. **Editor simplification: one navigation level on phones, no function removed** (module 09). Rationale in `09-editor-ia.md`: the numbered steps imply a wizard but editing is free-form with autosave; Plan vs Map is a view mode, not a section.
3. **Brand: the owner's TPlan logo** replaces the pin and "Japan Trip" (module 07). The SVG is traced from the supplied raster and paints with `currentColor`.
4. **Trimmed font tokens (latin-ext face, size-adjust fallback): not restored.** The owner saw no need. The one concrete case is a macron in a display title (for example a trip stop typed as "Ōsaka"), which would fall back to a system serif; it is cosmetic and rare, so it stays out unless it shows up.
5. **Marker colour stays per day** (it links the day swatch in the list to the marker); the noise in dense cities is handled with a focus mode that dims the other days (module 10).
6. **"Next trip" banner duplicate: fixed** with the same rule as "in progress" (module 08).
7. **Containers modernised** (module 08): full-bleed shell, three surface tiers, no boxes in boxes.

## Open (needs the owner)
1. **Keycloak theme switch.** The TPlan login lives in a cloned theme (`japan-trip-vN`, see module 07). Switching the Terraform pointer is the owner's deploy step; until then the sign-in page still shows the old brand.

## Verification (final integrated state)
- `tsc` clean; Vitest 282 files / 7913 tests; bundle budget green in strict mode (`BUNDLE_BUDGET_REQUIRE=1`).
- Playwright with the hermetic mocks (build with the CI `VITE_KEYCLOAK_URL`/`VITE_API_URL` variables, otherwise "Sign up" is not built in): desktop landing, landing-es, session-lifecycle and dashboard-trips pass (39); the phone project ran 253 tests with 12 failures, all from the banner rule (the trip under test became the banner, so there was no card): `mobile-collab-visible` and `mobile-trip-view-tap` now put an earlier trip in the banner, and their 21 tests pass.
- Screenshots of the signed-in screens (mocked data) and the logged-out pages are in `final/`.

## Not verified
- The real stack (Keycloak, API) and real devices (iOS Safari, installed PWA, a hardware keyboard on the editor's Plan/Map switch).
- Specs that need the place-search network (`trip-edit` journeys, `trip-edit-es`, `-resilience`, `-scope`, `-focus`, `-destination-dates`, `demo-parity`, `mobile-add-place`, `mobile-a11y-polish`, `mobile-touch` city search, `editor-no-overflow`) fail offline on the base code too (31 failures compared by the editor agent); their updated navigation after the search is unverified here. Run them in CI.
- The `perf` project (`perf-cls-signed-in`).
- Deploy: the live site is built from `main`; nothing here is visible there until it is merged and deployed. The TPlan login also needs the Terraform pointer switched to `japan-trip-v3` (`login_theme` and `email_theme` in `terraform/keycloak/main.tf`, its own commit; rollback = repoint).
