# 10 Map day focus

Module of the UX redesign v2, after `04-map.md` (marker look). Decision taken by the integrator for the owner: the marker colour stays per day, because it links the day swatch in the itinerary list to the marker on the map. A dense city (Tokyo: about 40 markers of 8 colours) is made readable by focusing one day instead.

## Behaviour

| Step | What happens | Where |
|---|---|---|
| Pick a day (chip on a city page or the trip view, or a deep link, which clicks the chip) | The other days' markers get `is-dimmed`: opacity 0.3, no pointer events. They stay in the DOM, in the tab order and keep their accessible names (nothing is added or removed from them); a dimmed marker that receives keyboard focus is drawn at full strength so the focus ring is seen. The picked day's markers get `is-day-focus` and come to the front with the existing `--map-marker-front`. The day's route is drawn (solid ink line, 3px, `--jp-text`) when it has two or more places | `src/modules/dayFocus.ts`, `src/styles/map-focus.css` |
| The map re-fits | `fitBounds(day markers, pad 0.3, maxZoom 16)`; `animate: false` with `prefers-reduced-motion`. The fade is a 0.15 s opacity transition only without reduced motion | `dayFocus.ts` |
| Back to all days | A visible "All days" / "Todos los días" button with an X icon appears on the map, right of the zoom bar. Text, 44px target, a real button. It clicks the pressed chip, so the chips, the list and the screen-reader announcement stay in one place; pressing the pressed chip still works as before | `dayFocus.ts` |
| Reset | Classes and route cleared, button hidden, `setView(city centre, city zoom)` (animation off with reduced motion) | `dayFocus.ts` |
| Overview map | Shows cities, not days: untouched | n/a |

Before this change picking a day removed the other markers from the map; now they are dimmed. The editor preview map keeps its own behaviour (not in scope).

`map-focus.css` is a separate file imported by `dayFocus.ts` because `trip-edit.html` is at its CSS budget (24600 B gzip) and the editor preview map loads `map.css` without ever needing these rules.

## Mobile lens (seven answers)

1. Journey: browsing the itinerary on the map (city page and trip view). Pick a day: 1 tap on the chip; back: 1 tap on "All days" or on the pressed chip (measured with Playwright: 1 click each).
2. Thumb zone and keyboard: the button sits top left beside the zoom bar, in the map, which is at the thumb height of the page; the day chips stay the primary control. No text field involved, keyboard n/a.
3. States: tiles failed or offline: unchanged (markers and focus work without tiles). A day with one place: no route, the map centres on it (maxZoom 16). A day with no coordinates: nothing to fit, the markers stay dimmed and the list still shows the day (as before).
4. Alternatives and reflow: the chip and the button are the controls, no gesture needed; button is 44px high; at 320px the icon is dropped so it clears "Expand map" (measured: button 77 to 148, Expand from 162); at 195px it drops under the zoom bar. No horizontal scroll (scrollWidth 320).
5. User data: none touched.
6. Nothing repeated: one extra control, only while a day is picked; it is the explicit exit, not a duplicate of an action on screen at that moment (the chip is a toggle, the button is its visible label).
7. Coverage row: below.

State is never colour alone: dimmed markers differ by opacity and are also unreachable by pointer, the picked day is announced as before (`showingDay`), the route is a line, the exit is a word.

## Evidence

- `frontend/tests/map-day-focus.test.ts`: dimmed vs picked classes, all markers stay on the map and in the tab order, route only for the picked day, `fitBounds` called with the day's bounds and `animate` false under reduced motion, reset, the button (text, `type=button`, calls `onReset`), destroy, CSS rules (0.3 opacity, no pointer events, front token, 44px, reduced-motion guard).
- Screenshots in `docs/design/ux-redesign-v2/map-focus/` (Tokyo, tiles loaded from OSM): `tokyo-desk-*` (1280x800) and `tokyo-mob-*` (390x844), light and dark, `-all`, `-day` (Tue 24 picked) and `-reset`; `tokyo-320-light-day-zoomed-out.png` shows the dimmed days next to the focused one at 320px.
- Gates: `tsc --noEmit`, full Vitest, `vite build` and `bundle-budget` green; no ceiling changed.

## COVERAGE.md row text

| Itinerary map, day focus (city page, trip view) | Picking a day dims the other days' markers (still keyboard-reachable and named), fronts the day, draws its route and fits it; a 44px "All days" button on the map goes back | 1 tap to focus, 1 tap to leave (measured) | `frontend/tests/map-day-focus.test.ts` | `docs/design/ux-redesign-v2/10-map-focus.md` |
