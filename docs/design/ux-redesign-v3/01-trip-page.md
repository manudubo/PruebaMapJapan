# 01. Trip page: calmer, one container, map never over content

Owner report (2026-11-28, desktop, real instance): the map covers the list, the sticky bars sit over content, the page is too loaded, the offline and Documents cards differ in width, copy says "phone" on a desktop, and "Keep the screen on" is not understood. Screenshots (chromium, 1x, mocked trip) are in `trip-page/`: `before-*` is the base `a18b017`, `after-*` is this change.

## What was wrong (root causes)
1. **Map "covers" the list.** From 1024 px the city view is a two-column grid whose list column was `clamp(380px, 36%, 460px)` with no gap. The list rows run to the column edge, so the row buttons touched the map's edge, the `OPTIONAL` label (absolute, top right) sat on the buttons and on "Area only", and the city tabs (a scrolling strip in that column) were cut at the map ("Tokyo (retu"). The map also started on the tabs' row.
2. **Sticky bars.** The bars are opaque and in flow (they do reserve their space). The visible defect is that `core.css` makes `travel-nav` `position: relative` under `prefers-reduced-motion: no-preference` (`html:not(.ai-vt) travel-nav`, the view-transition rule) while `--jp-nav-h` stays 57 px, so a stuck day bar sits 57 px down with page content scrolling past above it. See "Needs the owner / the navbar owner".
3. **Different edges.** Weather and news had their own 20 px inline padding, the offline card its own 24 px and a frame, Documents a 24 px margin and a frame inside the page, the city transits a 24 px margin, the footer a 1200 px centred box.

## What changed
- **Two panes** (`itinerary-rows.css`, `trip-city.css`): list column `clamp(440px, 46%, 640px)`, a 24 px gap, the map framed by a hairline; the city tabs span both panes and wrap (no sideways scroll); the map starts under them; an Optional row reserves its own 24 px strip for the label; the list row is the flexible grid row, so empty optional rows no longer open a gap above the day bar.
- **One container, one gutter.** Every block of the page (header, tabs, itinerary, weather, news and events, offline, documents, footer) sits on the page container's gutter: no block adds a side margin or padding, none is a box. Sections are told apart by a rule line above them ("no boxes inside boxes"). The footer takes the same width as the container's content.
- **Hierarchy (progressive disclosure, nothing removed).**
  1. Header, city tabs, day bar, **the day's plan and the map**: first, unchanged weight. On an active trip the Today card is above all of it.
  2. Weather, News, Events: three quiet rows (one 44 px line each, secondary text colour, chevron), **closed at every width** (before: weather always open, news and events open on desktop). The section titles are screen-reader only (the row says what it is); the "headlines from Google News" note shows only when a row is open. Weather still loads when its row nears the viewport; opening it shows the forecast.
  3. "Use it without a connection" and "Documents": the same quiet block (rule line, a medium heading, one line, a small button on the left instead of a full-width bar). Both stay expanded because Documents builds its own markup and the offline panel reports status there.
  4. Keep the screen on: only on the Today card (the one place it is useful), only on a touch-first device that has the Wake Lock API.
  Above the fold at 1280x800: back link, title, actions, tabs, day bar, first rows and the map. Weather, news, offline and Documents together went from about 700 px of boxes and headings to 45 + 45 px of closed rows plus two short blocks.
- **Wording.** "this phone" became "this device" (es: "este dispositivo") in the offline card, Documents, the queue, saved-trip and landing strings. Kept as phone-only: "phone's maps app" became "device's maps app" too; the privacy meaning (stays on this device, not uploaded) is untouched.
- **Keep the screen on.** Real switch (track plus square thumb; the thumb position shows the state, not only colour), label and a one-line help ("Stops the screen from turning off while you use the trip." / es "Evita que la pantalla se apague mientras usás el viaje."), tied with `aria-describedby`.

## Tests
- New `tests/e2e/trip-page-edges.spec.ts`: left and right edge of header, tabs, weather, news, offline, Documents and footer within 1 px at 390, 768 and 1280; at 1024, 1280, 1440 and 1920 the list ends before the map, row buttons never reach the map, the tabs never scroll sideways, the day bar is opaque.
- Pinned old behaviour, changed on purpose: `city-view-layout.test.ts` (map from row 2, three disclosures on the trip page), `trip-weather.spec.ts` and `unfoldWidgets` (weather is a closed disclosure now; `unfoldWidgets` only opens visible summaries), strings in the queue, offline and Documents specs.
- New unit tests in `change-queue-ui.test.ts`: the switch exists on a coarse-pointer device with the API, never on a desktop, never without the API.

## Mobile lens (seven answers)
1. Journey and cost: "Follow today's plan" and "Look at a city" (COVERAGE N35). The plan is the first thing under the tabs; reaching the weather or news is one tap (estimated, was zero taps but about 700 px of scroll).
2. Thumb zone and keyboard: the disclosure rows are 44 px full-width targets; the Today card actions are unchanged. No field on this page takes the keyboard.
3. States: unchanged messages (weather and feed keep their loading, empty and failed lines, now inside the row); the offline and Documents states keep their text. Closed rows still say what they are.
4. Alternatives and reflow: every row is a native `<details>` (keyboard and tap). Edge spec at 390; the sections stack, no horizontal scroll.
5. User data: none new. Wording now states the data stays on this device. The wake switch stores nothing.
6. Nothing repeated: the section titles are not shown twice any more (the row is the title).
7. Coverage row: N35 in `docs/design/mobile-ux-v2/COVERAGE.md`.

## Needs the owner / the navbar owner
- `core.css` `html:not(.ai-vt) travel-nav { position: relative }` (reduced-motion block) overrides `travel-nav { position: sticky }`. Either make it `position: sticky; top: 0` there (my pick; then the 57 px offset of the day bar is right) or set `--jp-nav-h: 0px` for those users. Not changed here: the navbar and global rules belong to the other agent.
- Not verified: real devices (iOS Safari Wake Lock, installed PWA), Firefox and WebKit, the real stack. The weather row now needs one tap to read the forecast; say if you prefer it open on desktop.
