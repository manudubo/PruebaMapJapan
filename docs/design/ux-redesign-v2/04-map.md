# 04 Map look and marker legibility

Module of the UX redesign v2 (audit `docs/design/UX-AUDIT-CONSULTORIA.md`: 0b, 2.2, item 15 of section 5).

## What changed

| Problem | Change | Where |
|---|---|---|
| Stock OSM style is saturated and fights the UI | Light mode mutes the tile pane with a CSS filter (`saturate(0.22) contrast(0.9) brightness(1.05) sepia(0.12)`), the same technique as the dark filter. Road names stay legible. Same OSM Foundation server, attribution untouched, no prefetch, no SW cache | `frontend/src/styles/map.css` |
| Dense city: ~40 squares cover each other and the district names | Squares scale with zoom (0.86 at zoom <= 12, 0.93 at 13, 1 from 14; floor 24 px = WCAG 2.5.8) through `--jp-marker-scale` on the map container. A 1px `--jp-white` edge (square, no radius) separates neighbours. The existing declutter pass gets a spacing that follows the scale (34 px at full size, 29 px at 0.86), so smaller squares sit closer without touching. Deterministic, no dependency | `markerScale.ts`, `declutter.ts` (new optional `spacing`), `map.ts`, `baseMap.ts` |
| Selected marker hidden under neighbours | `.is-highlighted`, `:focus-visible` and `:hover` markers get `z-index: 10000` and are drawn at least at full size. Focus ring, `alt` names, number colours (`--jp-marker-N-fg`) untouched | `map.css` |
| Controls are large white blocks | Zoom bar and "Expand map": 32 px, `--jp-surface`, `--jp-border-strong`, no shadow, weight 500, aligned 12 px from the corner. `pointer: coarse`: 44 px (`--jp-target`) | `map.css` |
| Route is a fixed blue | Dashed route uses `--jp-text` at 55% opacity (the blue also read as the day-6 marker). CSS wins over the stroke attribute Leaflet writes; selector is the `8, 8` dash pattern so declutter leader lines are not affected | `map.css` |

`map.css` is now imported by `baseMap.ts`, so every map (city, landing demo, trip view, editor preview) gets the look, not only the city pages.
`core.css` is untouched; the new rules out-rank it with a `.leaflet-container` prefix and load after it.

## Touch target rule (axe `target-size`, WCAG 2.5.8)

axe passes a target when a 24 px circle centred on its box touches no other target. A marker's hit box is its Leaflet icon box (28 px, hotel 32) whatever `--jp-marker-scale` paints, so two things must hold at every zoom, and `declutter.ts` guarantees both (deterministic, no dependency):

1. Marker to marker: `spacing - 16 >= 12` (16 = half the hotel box), so `MARKER_SPACING_FLOOR = 28`; `markerSpacingForZoom` is 29 / 32 / 34 and a test walks zoom 0 to 20.
2. Marker to control: the zoom bar, "Expand map", the attribution link, "All days" and the hotel button are targets drawn over the markers. The pass keeps every marker box out of their rectangles (`overlayKeepOuts`, measured from the DOM, re-run on zoom, map resize and fonts ready); a marker under one leaves by the nearest side and gets the usual leader line.

History: `landing-es.spec.ts` (axe, kyoto) failed on one laptop and passed on CI. The flagged node was not close to another marker: it sat under the attribution link ("smallest space 28 x 8 px"). The link's width depends on the font, so only some machines put it over a marker. The e2e spec now checks all eight city pages at 320, 375, 768 and 1280 px. Dense cities are not noisier: only markers that sit under a control move, by at most about 30 px. Markers the user pans under a control stay where they are (no re-layout while dragging) and markers clipped by the map edge are outside the rule.

## Mobile lens (seven answers)

1. Journey: browsing the itinerary map (city page and landing demo). Taps/swipes unchanged: 0 extra, measured by diff (no new control).
2. Thumb zone and keyboard: controls keep their places (zoom top-left, expand top-right, "Close map" bottom-left on phones); no field involved, n/a for keyboard.
3. States: tiles failed notice and no-tiles mode unchanged (`map-tile-notice`); the filter only affects tiles, so offline shows the plain background as before.
4. Alternatives and reflow: zoom buttons are the alternative to pinch; 44 px on touch; markers keep the 8 px extra hit area on touch; no layout change at 320 px or 195 px (scale is a transform).
5. User data: none touched.
6. Nothing repeated: no action added or duplicated.
7. Coverage row: see below.

## Evidence

- `frontend/tests/map-look.test.ts` (scale function, container variable follows zoom, spacing, CSS rules: muted tiles, z-index front, 1px edge, ink route, 44 px on touch).
- Screenshots in `docs/design/ux-redesign-v2/map/`: `tokyo-*` and `landing-*`, desk (1280x800) and mob (390x844), light and dark; `before-*` for comparison. Tiles loaded from the OSM server.

## COVERAGE.md row text

| Itinerary map (city page, landing demo) | Muted light tiles, zoom-scaled square markers with 1px edge and front-on-focus, light 32 px controls (44 px on touch), ink route line | 0 extra taps (measured, no new control) | `frontend/tests/map-look.test.ts` | `docs/design/ux-redesign-v2/04-map.md` |
