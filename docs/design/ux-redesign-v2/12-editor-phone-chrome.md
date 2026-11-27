# 12 - Editor phone chrome: one header, one city band, one chips band

Owner feedback (translated): "What I see in this image worries me a lot. It is overloaded with things and buttons. Too many things
misaligned. ... It has to be rethought." The image was the city screen in Reorder mode at 390x844. Scope of this pass: the chrome of
the phone editor (header, city band, chips, day row, Reorder room) and the alignment of the Route home. The top bar belongs to
another change and is untouched. Structure from 09-editor-ia.md is kept (Route is home, Trip details card, Share and Budget in the
pinned header, one Plan | Map switch); no function was removed.

## Measured, 390x844 (Chromium, e2e mocks, `ux-editor-phone-shots.spec.ts`)

"px above the first row" = from the bottom of the top bar to the top of the first place row of Tokyo, day 2.

| | Before | After |
|---|---:|---:|
| px above the first place row (top bar bottom = 49 px as measured) | 437 | 193 |
| same, with the 44 px brand strip of the navbar change (49 - 5) | 437 | about 188 |
| First place row, y | 486 | 242 |
| Bands between the top bar and the first row | 8 (title, save line, back and city, arrival and departure, City details, chips, "Day 2 - Day 2", Day options) | 4 (header, city, chips, day row) |
| Interactive controls on screen in `#main-content` | 46 | 35 |
| Desktop 1280x800, px above the first row (top bar 57) | 524 | 301 (the plan pane is 380-460 px wide, so the chips wrap to two rows; no regression, 1280x800 shots attached) |

After the change a place row is on screen with room to spare, and in Reorder mode the first rows are above the bar.

## What changed

1. **Header band** (`trip-edit.html`, `trip-edit.css`): a two-column grid. Left: the title (one line, ellipsis; the full name is in Trip
   details) with the save state under it in 12 px, dot AND words, always text ("Changes save automatically", "Saving...", "Saved",
   "Couldn't save", "Offline - will save when you're back"). Right: Share and Budget as 44 px square buttons with an inline SVG
   (24 viewBox, stroke currentColor, square caps), a visually hidden name and a `title`. The open tool has a filled tone, a 3 px bar
   and `aria-current` (not colour alone). From 640 px the same buttons show the word next to the icon.
2. **City band** (`cityView.ts`, `trip-edit-activity.css`): one 44 px row, "< Tokyo, Japan". The chevron is the "All destinations"
   link (accessible name and `title` unchanged), its glyph sits on the 16 px gutter, name and country share one baseline. At the right,
   the City details toggle shows "22 Feb - 26 Feb, 5 days" (or "Dates not set yet") and opens the form UNDER the band. The standalone
   Arrival and Departure block is gone: the dates live only in City details (`#dest-start`, `#dest-end`, same ids). A problem with
   the city or its dates opens the panel by itself, so an error is never left in a closed panel.
3. **"Day 2 - Day 2" removed**: the day is named once, by the selected chip. The heading stays in the DOM, read by screen readers (the
   tabpanel name, the map sheet title) but is not drawn, and it no longer repeats the number when the label already says it
   (`dayHeading`, unit-tested). The Map sheet handle name therefore reads "Day 2 - 3 places, ...".
4. **Day row**: "Day options" and "Reorder mode" share one 44 px row (they were two bands). Both disclosures (City details, Day options)
   are buttons with `aria-expanded` and `aria-controls` whose panel opens under their band; this replaced `<details>` because a
   `<summary>` cannot share a row with other controls while its content opens below.
5. **Reorder mode**: the mode publishes the sticky bar's height (`--te-reorder-h`, ResizeObserver) and `trip-edit-reorder.css` gives the
   page and every row `scroll-padding` / `scroll-margin` of that height plus `--jp-bottomnav-h`, `--jp-safe-bottom` and the keyboard,
   so the row being acted on is never left under the bar. Test hooks unchanged (`#reorder-toggle`, `#reorder-done`, `#reorder-undo`,
   `[data-role="up|down|grip"]`). `mobile-reorder` "five taps move a place five positions" and "Undo move" pass WITHOUT changes to
   their logic (they failed on the base because the rows started low and sat under the bar).
6. **Alignment of the Route home and the editor**: the editor container used a 12 px gutter under 480 px (core.css); it now uses the
   shell's 16 px gutter (`--jp-gutter`) like the rest of the app, so the header, city band, chips, search box and cards share one left
   edge. The Trip details card and the stops use 16 px padding (container tier c); the transit zone no longer adds its own 8 px
   indent. One control height (44 px) for toggles, chips, buttons and inputs.
7. Net CSS: the phone block of the header and the city-top rules were replaced (not added to); `.te-day-title` was deleted. The
   bundle budget test is green with no ceiling raised.

## Mobile lens (the 7 questions)

1. **Journey and cost.** Plan a day in a city (U41/U59 and the Reorder journey U53). Same taps as before (the editor-IA tap budgets of
   `mobile-editor-ia` pass unchanged: add a place 4, change dates 3, share 2, budget 1, map 3, reorder 3), measured. Changing a city's
   dates now costs one more tap (open City details) than before because they are no longer permanently on screen; the dates are
   still readable at a glance in the City details line. Estimated: that is the only journey that got longer.
2. **Thumb zone and keyboard.** Unchanged: the Plan | Map switch is still fixed above the bottom bar and hides while a field has focus;
   the Reorder bar and its Undo and Done stay above the bottom bar; the 336 px keyboard specs (`mobile-editor-first-screen`) pass.
   The header controls (Share, Budget) are at the top as before, each 44 px.
3. **States.** Slow load: the header shows "Loading trip...". Empty day, error, offline and expired session: the same banners and the
   status words (the status is a dot AND text in the band; "Couldn't save" and "Offline - will save when you're back" are not
   shortened to a glyph). Errors in the city fields open City details.
4. **Alternatives and reflow.** Every control is a button (no gesture added or removed; the Reorder arrows and menu stay for 2.5.7).
   Targets 44 px (the chevron, the toggles, Share, Budget). `mobile-reflow-195` and `mobile-reorder` 320 and 195 px pass; at
   narrow widths the City details toggle wraps to a second line under the city name.
5. **User data.** None touched; no new storage. `--te-reorder-h` is a CSS variable on the root, removed when the mode ends.
6. **Nothing repeated on screen.** "Day 2 - Day 2" and the second dates block are gone; "All destinations" is one control (the
   chevron) and the dates are shown once (City details line) instead of in the block and in the disclosure. The header still does not
   repeat the bottom bar.
7. **Coverage row.** Text below.

## Function-preservation checklist

| Function | Where it lives now |
|---|---|
| Trip title, save state (idle, saving, saved, error, offline) | Header band; same `#save-status`, same words |
| Share, Budget (owner only), `aria-current`, deep links `#share` `#budget` | Header icon buttons, same ids `#te-tool-share`, `#te-tool-budget`; names and titles "Share", "Budget" |
| Back to All destinations | Chevron of the city band, `#city-back`, name "All destinations" |
| City name, country, zoom, move the pin, arrival, departure | City details (`#city-details`), same field ids |
| Overlap and date validation, `aria-invalid` | Same; the panel opens on an error |
| Day chips, drag a place onto a chip, arrow keys on the chips | Unchanged (`#day-chips`) |
| Day title and colour | Day options (`#day-options`), toggle `#day-options-toggle` |
| Reorder mode, Undo move, Done, drag, arrows, keys | Day row toggle `#reorder-toggle`; bar and hooks unchanged, with scroll room |
| Add place (search, link, pin, near me), time, notes, move, delete + Undo | Unchanged |
| Hotel, suggestions, transit, budget, share, collaborators | Unchanged |
| Autosave, offline queue, change queue, draft restore | Untouched |
| Plan \| Map switch (hides while a field has focus, the undo bar and the reorder bar) | Unchanged |
| Deep links `#route #trip #share #budget #city/ID` | Unchanged |
| Read-only mode (`readOnly.ts` KEEP list) | `#city-back`, `#te-back-route` and the card toggles stay usable |
| Keyboard: Tab order is header, city band, chips, day row, rows | Same sequence, one fewer stop (no dates block) |

## Tests changed deliberately

- `trip-edit-ergonomics.test.ts`: the header test describes the new band (grid, icon buttons, ellipsis title) instead of a wrapping two-line title.
- `reorder-mode.test.ts`: `.te-day-head` now always exists (it hosts Day options); the "switch off" test checks the toggle is absent.
- New `city-chrome.test.ts`: `dayHeading`, `cityDetailsSummary`, no `<details>`.
- E2E: `openCityDetails` and `openDayOptions` helpers (`editorHelpers.ts`) for specs that type dates or open Day options
  (`demoTrip.ts`, `trip-edit.spec.ts`, `trip-edit-resilience.spec.ts`, `mobile-editor-first-screen.spec.ts`); the drop-a-pin spec scrolls to the end to be
  "low on the page" because the button is now in the first screen; `mobile-map-sheet` handle name "Day 2 - 3 places" (no duplicate).
  No assertion about behaviour was weakened.

## Evidence

- `cd frontend && npx tsc --noEmit && npx vitest run`: 288 files, 8142 passed, 3 skipped; bundle budget green
  (`CSP_ALLOW_MISSING_ORIGINS=true npx vite build`, `BUNDLE_BUDGET_REQUIRE=1 npx vitest run tests/bundle-budget.test.ts`), no ceiling raised.
- Playwright against `vite preview` with the hermetic mocks (CI build variables): `mobile` project: mobile-reorder, mobile-editor-ia,
  mobile-editor-layout, mobile-editor-first-screen, mobile-lens-guards, mobile-reflow-195, mobile-touch, mobile-map-sheet,
  mobile-add-place, mobile-change-queue, mobile-collab-visible, mobile-no-duplicate-controls, mobile-city-density,
  mobile-bottom-bar-surfaces green (one handle-name assertion updated, above). Not runnable locally: `editor-no-overflow`,
  `trip-edit-integration` and every `real-stack-*` (they need a real Keycloak session); `trip-edit-es` at 320 px fails on the
  original code too.
- Screenshots in `docs/design/ux-redesign-v2/editor-phone/`: `before-*` and `after-*`, 390x844 and 1280x800, light and dark: route home,
  trip details open, city list, city list in Reorder mode (`*.json` hold the measurements). Made by `tests/e2e/ux-editor-phone-shots.spec.ts`.

## COVERAGE row text (to paste; not edited here)

`| U-editor-phone-chrome | Planificar un dia de una ciudad en el telefono | "Demasiadas cosas y botones, mal alineados": once bandas antes de la primera fila (cabecera, linea de estado, volver, fechas, detalles, chips, "Dia 2 - Dia 2", opciones del dia) y la barra de Reordenar tapaba las filas | Hecho (12-editor-phone-chrome): una banda de cabecera (titulo, estado con punto y palabra, Compartir y Presupuesto como iconos de 44 px), una banda de ciudad ("< Tokio, Japon" con Detalles de la ciudad que muestra fechas y dias), los chips y una fila del dia (Opciones, Reordenar). Las fechas viven solo en Detalles; el dia se nombra una vez; margen unico de 16 px. Hasta la primera fila: 437 px a 193 px (medido, 390x844). La barra de Reordenar deja espacio de scroll. Pendiente: probar en dispositivo real |`
