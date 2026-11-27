# 06 - Trip editor ergonomics (route tab and city editor)

Scope: conservative. The information architecture is untouched (Plan / Map and preview tabs; steps 1 Trip, 2 Route, 3 Share,
4 Budget): collapsing them needs an owner decision. Only ergonomics at 390x844 changed.

## What changed

| # | Finding | Change | Where |
|---|---------|--------|-------|
| 1 | 9 of 36 controls under 40 px | The 44 px rules were behind `(pointer: coarse)` only, so a phone-width window with a fine pointer (the audit's browser) kept 32-36 px. They now apply to `(pointer: coarse), (max-width: 639px)`. Added `.te .btn`, text fields, selects and the zoom slider (were 36 / 39 / 16 px). Measured with fake data at 390x844: 0 interactive controls of the route and city views under 44 px (with only the first fix, 2 buttons on route and 4 fields on city were still under); desktop 1280 keeps its denser 32-36 px, which WCAG 2.5.8 allows. | `trip-edit.css`, `trip-edit-activity.css` |
| 2 | Title truncated beside the save label | Phone header is a column: the title has its own line (2-line clamp, no ellipsis for a 60-character name), the save status is a compact row under it, text always present and the autosave states untouched (`mobile-lens-guards.spec.ts` passes). The bar is still pinned; its height is no longer fixed, so `app.ts` publishes the measured height as `--te-bar-h` (ResizeObserver) for the step bar and banners that stick under it. | `trip-edit.css`, `pages/trip-edit/app.ts` |
| 3 | Pencil next to the red bin | Delete sits 16 px from Edit with a hairline between them. Delete already is undoable (code read: `store.removeDestination` -> `deferDelete`, Undo bar for 10 s, the city with its days and places is put back in full; the server DELETE is only sent when the window closes), so no confirm dialog was added: a dialog on top of Undo would add a tap to every delete. The screen-reader announcement now says what goes with the city ("Deleted Tokyo with its days and 3 places. Undo is available for 10 seconds."), en and es. | `trip-edit.css`, `views/routeView.ts`, i18n `editor.route.deletedCity` |
| 4 | Crowded place row, title cut ("teamLab Planets with a ra...") | Narrow list (container under 480 px): line 1 is the title alone (full card width, was ~230 px), line 2 is handle, number, time, Details, More; line 3 is the chips (Note, Option, General area), drawn only when present. Every function and `data-role` is unchanged. Row height 94 px without chips, 118-120 px with them (was 94 with the title cut); `mobile-editor-layout.spec.ts` now allows 124 px for a row with chips. | `trip-edit-activity.css`, `tests/e2e/mobile-editor-layout.spec.ts` |
| 5 | Rows hidden by the fixed bottom bar | `.te` bottom padding is now `96px + --jp-bottomnav-h + --jp-safe-bottom + --jp-kb`, and `html { scroll-padding-bottom }` uses the same sum plus 16 px, so a focused field or a `scrollIntoView` stops above the bar and the keyboard. The editor has no sticky primary action of its own (the reorder bar and the Undo bar already use `max(bottomnav, kb, safe) + gap`). | `trip-edit.css` |
| 6 | Date inputs show `mm/dd/yyyy` | Not fixed, and not trivially fixable: Chromium and Safari format `<input type="date">` from the browser/OS locale; the `lang` attribute does not change it. Fixing it means replacing the control with a typed or custom picker (as `typedTime` does for time), which is an owner decision. The editor already sets `lang` on the page. | none |

## Mobile lens (the 7 questions)

1. **Journey and cost.** Edit a trip's route and a city's places (COVERAGE journeys U41, U59 and the place-editing rows). No tap added; Delete stays 1 tap + Undo (estimated); the title is now readable without a tap (it needed none before, it was cut). Row height 94-120 px, so about 5 rows instead of 6 per screen (measured).
2. **Thumb zone and keyboard.** Place controls (handle, time, Details, More) sit in the row's second line, 44 px, in the lower part of each row. The bottom padding, `scroll-padding-bottom` and `--jp-kb` keep the focused field above the bar and a 336 px keyboard (`mobile-editor-first-screen.spec.ts` passes).
3. **States.** Unchanged: saving, saved, offline, error and expired-session banners and status text keep their words; the status is now fully readable (it was ellipsized next to the title).
4. **Alternatives and reflow.** Every drag keeps its button (up, down, move to day in More). Targets 44 px at 390 (measured: 0 under 44 on route and city). `mobile-reflow-195.spec.ts` passes at 195 px.
5. **User data.** None touched. Delete is deferred client-side and no request is sent until the Undo window closes; nothing was deleted on any server during this work (fake API only).
6. **Nothing repeated.** The header still shows no Back or View trip on phones (bottom bar has My trips); the save status appears once.
7. **Coverage row.** Text below.

## Evidence

- Vitest: `frontend/tests/trip-edit-ergonomics.test.ts` (new, 9 tests) pins the media queries, header, bottom padding, delete separation and the row grid; full run in the final report.
- Playwright (Chromium, `mobile` project, fake API from `tests/e2e/fixtures`): `mobile-editor-layout`, `mobile-lens-guards`, `mobile-editor-first-screen`, `mobile-reflow-195`, `mobile-touch` (editor tests) pass; the only failures (`mobile-touch` city search, `editor-no-overflow`) need the live place-search network and fail the same way without this change (the sandbox has no internet).
- Screenshots (fake trip with a long name): `docs/design/ux-redesign-v2/editor/{route,city}-{390x844,1280x800}.png`. First place row at 390x844 starts at y=572 (limit 600).
- Target audit at 390x844 printed by `tests/e2e/ux-editor-shots.spec.ts`: `UNDER44 route 0`, `UNDER44 city 0`.

## COVERAGE.md row (to paste; not edited here)

`| U-editor | Editar la ruta y los lugares de una ciudad en el telefono | Auditoria: 9 de 36 controles bajo 40 px, titulo cortado junto al estado de guardado, papelera pegada al lapiz, fila de lugar con titulo cortado, filas bajo la barra | Hecho en el rediseno v2 (06-editor): objetivos de 44 px tambien con puntero fino en ancho de telefono (0 bajo 44 px medidos en 390x844), titulo en su propia linea con estado de guardado debajo, Eliminar a 16 px de Editar y con Deshacer (10 s), fila de lugar con el titulo en una linea completa, relleno inferior con --jp-bottomnav-h y --jp-kb. Pendiente: formato de fecha mm/dd/yyyy (lo decide el navegador; requiere un selector propio) |`
