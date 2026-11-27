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

## Open (needs the owner)
1. **Date input format.** Browsers format `<input type="date">` from the OS locale, not from `lang`; fixing it means a custom picker.
2. **Editor information architecture.** Plan / Map & preview plus steps 1 to 4 was left alone on purpose; collapsing it is a product decision.
3. **Real photography.** `demo-hero*` is an app screenshot (cropped in CSS); a licensed photo would be stronger.
4. **Restore trimmed tokens** (latin-ext face, size-adjust fallback, larger display token, extra spacing steps): about +140 B gzip.
5. **One mark of colour per city** (instead of per day) was not done: it changes the documented marker palette.
6. "Next trip" banner on the dashboard still repeats its upcoming card (only "in progress" was deduplicated).

## Not verified
- Signed-in pages (dashboard, trip, editor, profile) were rendered only with the e2e mocks; the real stack was not available in this environment.
- Playwright e2e specs edited by the agents (`landing*`, `session-lifecycle`, `mobile-trip-view-tap`, `mobile-collab-visible`) were not run here (they need Keycloak and the API); two specs that need the place-search network (`mobile-touch` city search, `editor-no-overflow`) fail offline. Run the e2e suite in CI before merging.
- No real-device check (iOS Safari, installed PWA, low-end CPU); add to `DEVICE-CHECKLIST.md`.
- Deploy: the live site is built from `main`; nothing here is visible there until it is merged and deployed.
