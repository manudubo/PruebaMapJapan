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

Integration changes (not in a module): the display face also drives the shared page headers (`.header h1`, city titles) and the landing title (weight 400, because the face has one weight); "Travel Planner" is replaced by "Japan Trip" in the remaining meta strings; the `PENDING_TOKENS` allowance in `css-tokens.test.ts` is removed; bundle ceilings raised (see below); `COVERAGE.md` rows N14 to N18.

## Decisions taken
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
1. **Real photography.** `demo-hero*` is an app screenshot (cropped in CSS); a licensed photo would be stronger. The TPlan logo does not replace it.
2. **Keycloak theme switch.** The TPlan login lives in a cloned theme (`japan-trip-vN`, see module 07). Switching the Terraform pointer is the owner's deploy step; until then the sign-in page still shows the old brand.

## Not verified
- Signed-in pages (dashboard, trip, editor, profile) were rendered only with the e2e mocks; the real stack was not available in this environment.
- Playwright e2e specs edited by the agents (`landing*`, `session-lifecycle`, `mobile-trip-view-tap`, `mobile-collab-visible`) were not run here (they need Keycloak and the API); two specs that need the place-search network (`mobile-touch` city search, `editor-no-overflow`) fail offline. Run the e2e suite in CI before merging.
- No real-device check (iOS Safari, installed PWA, low-end CPU); add to `DEVICE-CHECKLIST.md`.
- Deploy: the live site is built from `main`; nothing here is visible there until it is merged and deployed.
