# 09 - Editor information architecture: one level of navigation

Scope: the owner approved changing the structure of the trip editor ("gain simplicity without losing functionality, priority to
the most vital features"). The previous pass (06-editor.md: targets, header, delete, rows) is kept as it was.

## Problem (measured, 390x844)

Four layers before the content: (1) top bar, (2) tabs Plan | Map & preview, (3) numbered steps 1 Trip, 2 Route, 3 Share,
4 Budget, (4) the route's own controls. The numbers implied a wizard, but editing is free-form with autosave; Plan vs Map is a
view mode, not a section. Content started at y=208 (route list) and the first place row of a city at y=572.

## Structure, before and after

```
BEFORE (phone)                              AFTER (phone)
+-- site header ------------------+         +-- site header ------------------+
| title            (save status)  |         | title                [Share][Budget]
| [ Plan | Map & preview ]        |         | save status                     |
| [1 Trip][2 Route][3 Share][4 B] |         +---------------------------------+
| Route: All destinations, city   |         | ROUTE (home)                    |
|  details, day chips, Day options|         |  Trip details card (1 line / form)
|  Reorder mode, rows             |         |  Add destination, stops, transit|
+-- bottom bar --------------------+         |  City: All destinations, days, rows
                                            |            [ Plan | Map ]  <- fixed, thumb zone
                                            +-- bottom bar -------------------+
Desktop (>= 640 landscape / 960): two panes, unchanged; the header gains [Share][Budget] after "View trip"; no numbers.
```

- **Route is the home.** Destinations, days, places, times and transit are on it or one tap away.
- **Trip details** (name, dates, countries, description, delete trip) are a card at the top of the Route: a summary line
  ("22 Feb - 2 Mar - 9 days - Japan", or "Dates not set yet") with an Edit button; open it and it is the same form as before,
  with a Done button that closes it. It starts open for an empty trip (no dates and no stops) and for a `#trip` link,
  closed otherwise; after that it keeps what the person chose. A new (not yet created) trip still shows the creation form alone.
- **Share and Budget** are two buttons in the pinned header (`#te-tool-share`, `#te-tool-budget`, `aria-current="page"` on the
  open one). Budget is owner-only as before. Both views start with a "Back to route" button (as a city has "All destinations");
  the browser Back button works too (history entries are unchanged).
- **Map** is a Plan | Map switch fixed above the bottom bar (thumb zone). It keeps the tab pattern (`role=tablist`, roving
  tabindex, `aria-selected`, `aria-controls`, Left/Right arrows) because that is an accessible pattern for exactly this; what
  changed is that it is no longer a row of the page's navigation. It steps aside while a field has focus (the keyboard is up),
  while the undo bar shows and while the reorder bar is on screen (they share the bottom edge).

## Taps at 390x844

Measured with Playwright (`tests/e2e/mobile-editor-ia.spec.ts` counts every tap and fails if the budget is exceeded; the
"before" column was measured by the same journeys on the base build). The trip is opened by URL: the tap that opens it from the
dashboard is the same before and after and is not counted. Typing is not a tap.

| Journey | Before | After | |
|---|---:|---:|---|
| Open a trip and add a place to day 2 of the first city (city, day chip, search box, result) | 4 | 4 | measured |
| Change trip dates (open details, start field, end field) | 3 | 3 | measured |
| Open Share and copy the link | 2 | 2 | measured |
| Open Budget | 1 | 1 | measured |
| See the map for a day (city, day chip, Map) | 3 | 3 | measured |
| Reorder a place (city, More, Move down) | 3 | 3 | measured |

Equal for every journey; none needed the extra tap that was allowed. What did change, measured at 390x844:

| | Before | After |
|---|---:|---:|
| Top of the route content (`#te-view`) | y=208 | y=134 |
| First place row of a city | y=572 | y=498 |
| Navigation bars above the content | 3 (header, tabs, steps) | 1 (header) |

## Mobile lens (the 7 questions)

1. **Journey and cost.** U41/U59 and the place-editing rows (06-editor), plus the Share and Budget journeys. Table above; all
   measured, none higher than before.
2. **Thumb zone and keyboard.** The Plan | Map switch is in the lower half (test: above the bottom bar and below y=422). Share and
   Budget are in the pinned header (top, as the steps were, now one row instead of two). With the keyboard up the switch is hidden
   (`body:has(.te :is(input,textarea,select):focus)`), so it never covers the field in focus; the 336 px keyboard specs
   (`mobile-editor-first-screen`) pass. Trade-off: to switch to the map while typing, dismiss the keyboard first.
3. **States.** Unchanged: saving, saved, offline, error, expired-session banners and the status text. A view-only collaborator
   can open the trip card (read it) but its fields are locked with the note; the Budget button is absent for non-owners.
4. **Alternatives and reflow.** Every button is a real button (no gesture added); targets 44 px (test), Share/Budget wrap under the
   title at 320 and 195 px, no horizontal scroll at 320 or 195 (`ux-editor-ia-shots.spec.ts`, `mobile-reflow-195`).
5. **User data.** None touched. No new storage: the card's open state is a variable of the page.
6. **Nothing repeated.** "Review and share" at the end of the route was removed: Share is now in the header and showing both would
   repeat one action. The header still shows no Back or View trip on phones.
7. **Coverage row.** Text below.

## Function-preservation checklist

| Function | Where it lives now |
|---|---|
| Trip name, dates, length, date shortcuts | Trip details card (Route), same form and ids (`#trip-name`, `#trip-start-date`, ...) |
| Trip countries, derived countries, description, cover | Trip details card (More options inside it) |
| Create a trip | New-trip form, unchanged (before the Route exists) |
| Delete trip (danger zone, dialog) | Bottom of the open Trip details card |
| Route: add destination, dates sub-form, reorder (drag and buttons), edit days, delete + Undo, transit | Route view, unchanged |
| "Review and share" shortcut | Share button of the header (same view) |
| City: days, add place (search, link, pin), time, details, move, reorder mode, hotel | City view, unchanged |
| Map and preview, pick a pin on the map (`te-pick-banner`, Cancel), marker focus | Map side of the Plan \| Map switch; desktop panes unchanged |
| Share (public link, copy, revoke, collaborators, View trip) | Share button of the header; "Back to route" |
| Budget (expenses, transit prefill from a leg) | Budget button of the header; the transit "add cost" still opens it |
| Autosave, save status, offline queue, change queue, draft restore, Undo (button and Ctrl+Z) | Untouched |
| Deep links `#route`, `#city/<id>/<date>`, `#share`, `#budget` | Unchanged. `#trip` opens the Route with the card open (the hash is then `#route`) |
| Share checklist links "name" / "dates" | `go({step:'trip'})` opens the card and focuses the name |
| Keyboard: Plan/Map arrows, roving tabindex, aria-selected/controls | Same tablist; steps' `aria-current` moved to the header buttons |
| Read-only (viewer) mode | The card toggle and "Back to route" stay usable (`readOnly.ts` KEEP list) |

## Evidence

- Vitest: `cd frontend && npx tsc --noEmit && npx vitest run`: 279 files, 7875 passed, 3 skipped. Bundle budget
  (`CSP_ALLOW_MISSING_ORIGINS=true npx vite build`, `BUNDLE_BUDGET_REQUIRE=1 npx vitest run tests/bundle-budget.test.ts`): green,
  no ceiling raised; trip-edit up-front CSS was 39 bytes over after the first cut and was trimmed (dead `.te-next`, redundant
  rules); it now sits at the ceiling (24600), so the next editor CSS needs a matching removal.
- Playwright, `mobile` project against the preview of the new build: `mobile-editor-ia` (new, 18 tests), `mobile-editor-layout`,
  `mobile-lens-guards`, `mobile-editor-first-screen`, `mobile-reflow-195`, `mobile-touch` pass except `mobile-touch` city search
  and `editor-no-overflow` (both need the live place-search network; they fail identically on the base build, verified with the
  base `dist` and the base specs). Also green: `mobile-reorder`, `mobile-change-queue`, `mobile-collab-visible`,
  `mobile-city-density`, `mobile-no-duplicate-controls`, `mobile-bottom-bar-surfaces`. `mobile-add-place` (5) and
  `mobile-a11y-polish` (2, landing page) fail the same way on the base; `mobile-layout` CLS and a `mobile-change-queue` test failed
  once under load and passed on re-run.
- Playwright, `chromium` desktop: `trip-edit-integration`, `editor-a11y`, `trip-create-validation`, `budget*`, `collab-fakes`,
  `transit-fake`, `public-sharing`, `map-gestures`, `overview-map`, `new-user-trip-creation` pass. Failing and identical on the
  base (place-search network, 31 tests on the base, same set on the new build): `trip-edit` journey, `trip-edit-es` (2),
  `trip-edit-resilience` (geocoder and save tests), `trip-edit-scope`, `trip-edit-focus`, `trip-edit-destination-dates`,
  `demo-parity`, `editor-no-overflow`. Those specs were updated to the new controls (`goStep` helper in
  `tests/e2e/fixtures/editorHelpers.ts`) but their navigation part after the place search cannot run in this sandbox; the parts
  that do run (`trip-edit-resilience` hostile input, which opens the trip card) pass.
- Screenshots in `docs/design/ux-redesign-v2/editor-ia/`: `before-*` and `after-*` at 390x844 (route, city, trip, share, budget,
  map), 1280x800, 320x640 and 195x422 (route, city). Reflow at 320 and 195: no horizontal scroll (asserted).

## Known limits

- The switch floats over the lower part of the plan (it hides the middle of a row near the bottom edge until it scrolls);
  it is 130 px wide and hides for the keyboard, undo bar and reorder bar.
- At 195 px the header takes four lines (title, two tool buttons stacked on one row, status); acceptable at 200 % zoom.
- `#trip` is rewritten to `#route` once the card is open.

## COVERAGE.md row (to paste; not edited here)

`| U-editor-ia | Moverse por el editor del viaje en el telefono | Auditoria 3.5: cuatro niveles de navegacion (cabecera, Plan/Mapa, pasos 1-4, controles de la ruta) y numeros que sugieren un asistente | Hecho en el rediseno v2 (09-editor-ia): un solo nivel. La ruta es el inicio; los datos del viaje son una tarjeta al inicio de la ruta (abierta si el viaje esta vacio); Compartir y Presupuesto son dos botones de la cabecera con "Volver a la ruta"; Plan/Mapa es un interruptor fijo en la zona del pulgar que cede ante el teclado y las barras de deshacer y reordenar. Toques medidos en 390x844: iguales o menos en las 6 jornadas; la primera fila de lugares sube de y=572 a y=498. Pendiente: probar en dispositivo real el interruptor con el teclado abierto |`
