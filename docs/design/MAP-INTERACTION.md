# Map interaction: cooperative gestures

Owner report: scrolling down a page made the maps zoom or pan instead of letting the page scroll.
Cause: Leaflet's defaults (`scrollWheelZoom: true`) make every map on the page eat the mouse wheel.

## Inventory (all maps go through `createBaseMap` in `src/modules/baseMap.ts`)

There is exactly one `L.map(` call. Every page below calls `createBaseMap`, so one change covers all.

| Page | Caller | Before (Leaflet defaults unless noted) |
|------|--------|----------------------------------------|
| 8 city pages (`tokyo`, `nagoya`, `takayama`, `kyoto`, `osaka`, `naoshima`, `hakone`, `tokyo2`) | `modules/map.ts` | `scrollWheelZoom` on, `dragging` on (off when `pointer: coarse`), `touchZoom` on, `doubleClickZoom` on, `boxZoom` on, `keyboard` on, `zoomControl` on, `tap` default |
| Landing demo overview (`index.html#demo`) | `modules/overviewMap.ts` | same |
| Trip view (`trip.html`, overview + city) | `pages/tripDetail.ts` | same |
| Trip editor preview, `#map` (`trip-edit.html`) | `pages/trip-edit/ui/previewMap.ts` | same; also `map.on('click')` for drop-a-pin |
| Dashboard, profile, recover | none | no map |

None used `gestureHandling`. The one-finger touch case was already handled (`dragging` off on coarse
pointers plus a "two fingers" hint); the wheel case, the actual complaint, was not.

## Options considered

1. **Cooperative gestures (Google Maps style).** Page scroll wins; Ctrl/Cmd + wheel zooms; one finger
   scrolls the page, two fingers move/zoom the map; a transient hint explains it.
2. **Click to activate.** Map is inert until clicked, with an overlay.
   - Pro: trivially simple, no gesture detection.
   - Con: an extra step before the map is usable; the first click on a marker is swallowed; on touch
     the overlay blocks the pinch/tap that users expect; "deactivate" on blur is another thing to get
     right; screen-reader users meet an inert region.
3. **Everything by click, no wheel/drag at all** (the owner's "maybe"). Drops mouse drag for no gain:
   dragging with a mouse never conflicts with scrolling (scrolling is wheel, scrollbar, keys).
4. **Leaflet.GestureHandling plugin** (`leaflet-gesture-handling` 1.2.2, MIT, ~110 kB unpacked,
   last release May 2022). Does option 1, but it is effectively unmaintained, ships ~40 locales we do
   not use (the app has en/es), draws its own overlay CSS and does not cover our zoom buttons, the
   drop-a-pin mode or the dark theme. New dependency for ~100 lines of behaviour.

## Decision: option 1, as a small in-repo helper

`src/modules/mapGestures.ts` (`installMapGestures(map)`), called by `createBaseMap` so no page can opt
out by accident.

- **Wheel.** A capture-phase `wheel` listener on the map container. Plain wheel: `stopImmediatePropagation`
  (Leaflet never sees it, the browser keeps scrolling the page, no `preventDefault`) and the hint shows.
  With `ctrlKey` or `metaKey` the event goes to Leaflet, which zooms and cancels it (so the browser does
  not page-zoom). Trackpad pinch arrives as ctrl + wheel in Chrome/Firefox, so it works. A wheel over an
  open popup is not touched (popups scroll themselves).
- **Mouse drag stays on.** It cannot steal a scroll, and removing it would make the map feel broken on
  desktop. Double click zoom, shift-drag box zoom stay too.
- **Touch.** `dragging` is disabled on `(pointer: coarse)`, so Leaflet leaves `touch-action: pan-x pan-y`
  on the container: one finger scrolls the page. Leaflet's pinch handler stays on and also pans with two
  fingers. A one-finger `touchmove` shows the hint. The media query is observed, so a device that changes
  pointer type (docking an iPad) is followed. A caller that passes `dragging` explicitly keeps control.
- **Single-pointer and keyboard alternatives (WCAG 2.5.1, 2.1.1).** Zoom +/- buttons are always visible
  with localised titles; `keyboard: true` gives arrows and +/- when the map is focused. Buttons are 44px on
  coarse pointers (existing `Touch ergonomics` block) and follow the theme tokens in dark mode, with a
  focus ring.
- **Hint.** One `p.map-gesture-hint[role=status]` per map, absolutely positioned over the map (no layout
  shift, `pointer-events: none`), visible 1.5 s and extended if the user keeps trying. Copy: "Use Ctrl +
  scroll to zoom the map" (Cmd on Apple platforms), "Use two fingers to move the map"; Spanish variants
  chosen from `navigator.languages`. The fade-in only runs under `prefers-reduced-motion: no-preference`.
  Always dark scrim with white text, readable in both themes.
- **Drop a pin.** Unchanged: it listens to Leaflet's `click`, which a click or tap still produces. Covered
  by an e2e (desktop) and the existing mobile-touch spec.
- **Lifecycle.** Idempotent per map (second call returns the first handle); `destroy()` removes listeners,
  the timer and the hint.

## Not covered

- Real touch devices and Safari trackpad pinch (it fires `gesture*` events, not wheel; the page zooms).
- Hybrid laptops whose primary pointer is fine but that have a touchscreen: one finger drags the map
  there. Accepted: the primary pointer decides.
- Inertial trackpad scrolling that starts over the page and continues over a map shows the hint briefly.

## Tests

- `frontend/tests/map-gestures.test.ts` (jsdom): wheel decisions, hint timing with fake timers, locale,
  touch counts, double init, destroy, buttons.
- `tests/e2e/map-gestures.spec.ts` (chromium + webkit): every map page.
- `tests/e2e/mobile-map-gestures.spec.ts` (iPhone, Pixel, WebKit iPhone): every map page; the CDP-only
  parts are `fixme` on WebKit like `mobile-touch.spec.ts`.
