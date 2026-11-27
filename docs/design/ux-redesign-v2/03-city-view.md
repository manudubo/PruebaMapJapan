# UX redesign v2, 03: city and trip itinerary view, Today card

Source: `docs/design/UX-AUDIT-CONSULTORIA.md` sections 0b, 0c, 3.3 and 4. Branch `worktree-agent-ae2d8d0a81c780f08`.

## What changed

| # | Problem | Change | Where |
|---|---------|--------|-------|
| 1 | Desktop was one 4000 px column with the map as a band | From 1024 px the page is two panes: the itinerary (header, day bar, list) on the left, the map sticky on the right at window height (`100dvh - 96px`), weather and news full width underneath. The day bar spans the list's grid rows so it stays stuck for the whole list. The map stays before the list in the source, so Tab and reading order are unchanged. | `itinerary-rows.css` (frame), `city.css`, `trip-city.css` (placement) |
| 2 | Phone: header, chips and a 380 px map filled the first screen | Map 45svh to 40svh (200 to 360 px); the existing "Expand map" stays. Day chips are sticky in the saved-trip view too (they already were in the demo). Widgets on a phone are stacked and short instead of a swipe strip of tall cards. | `itinerary-rows.css`, `trip-view.css`, `city.css` |
| 3 | Time buried in a note, rows without a pin looked broken | Time is the leading column (`tabular-nums`, 3.25 rem); a day with any time keeps an empty hidden cell for the other stops so markers line up. Consecutive stops are joined by a 1 px connector (CSS only; A/B options are alternatives and get none). A stop without coordinates says "No location", a generic one "Area only", where the buttons would be. The two icon buttons keep their `aria-label` (desktop) and their words (phone). | `cityPage.ts`, `tripDetail.ts` (`buildLegendItem`), `itinerary-rows.css`, i18n `map.noLocation`, `map.areaOnly`, `tripPage.stopNoLocation`, `tripPage.stopAreaOnly` |
| 4 | Today card was a grey box with underlined links | "Up next" eyebrow, the time at 32 px (`tabular-nums`), the place as heading, Directions as the primary full-width button, Open in Maps and Done beside it. The rest of the day is a compact list: plain name with a chevron on the row (it opens Maps), times right-aligned. Order is visual (`order`), the markup order, IDs and data attributes are unchanged. | `today-now.css`, `todayNowCard.ts` (progress goes in its own span) |
| 5 | Empty or failed widgets: tall boxes, red text | A card with `.widget-empty` collapses to a short card; the colour is the secondary text colour and the words say what happened; Try again is a quiet secondary button (the demo weather card gains the retry it lacked). News and events are `<details>` disclosures, closed at 768 px and below, open above. | `city-widgets.css`, `widgets.ts`, `trip.html`, `widgetFold.ts` |
| 6 | "Use it without a connection" after about 300 px of gap | Not reproduced locally (see "Unverified"). The likely contributors are removed: failed news/weather cards no longer keep `min-height` 250 and `margin-top` 40, and the widget sections no longer reserve height once they show a state. | `city-widgets.css` |

Not done: highlighting a marker on row hover or focus. No hook exists (`map.ts` has none, and the marker code belongs to the map module), so nothing heavy was added.

## Seven mobile-lens answers

1. **Journey and cost.** "Read the day's plan in a city" (COVERAGE journey for the trip view). At 390x844: 0 taps to see the day bar and the first rows (measured, screenshot `after-mobile-light.png`: header, chips, 40svh map, hotel row and the first stops above the bottom bar); 1 tap to pick a day; 1 tap to Expand map. Estimated, not timed on a device.
2. **Thumb zone and keyboard.** Day chips are the primary control and stay at the top of the viewport while scrolling (sticky); Directions and Done in the Today card are the full-width and lower buttons of the card. No text field on these screens, so `--jp-kb` does not apply.
3. **States.** Slow load: unchanged skeletons and reserved heights. Empty: "No location" / "Area only" for a stop, "No recent news found" as one short card. Error: one line with the reason and Try again (weather, news, events). Offline: the existing offline banner and "Map imagery could not load" note are unchanged. Expired session: unchanged (failure piece with Sign in).
4. **Alternatives and reflow.** No gesture was added. Targets: chips 44 px, row actions 44 px on phones, disclosure summaries 44 px, Today buttons 44 and 48 px. Checked at 390 and 320 px: no horizontal page scroll (`scrollWidth` equals `innerWidth`, see Evidence). 195 px: the existing max-width 260 rules are untouched and the new rows only add `flex` cells; not screenshotted at 195.
5. **User data.** None touched. Done marks stay in `localStorage` as before; no location is read.
6. **Nothing repeated on screen.** The two per-row buttons are unchanged in number. No new action was added to the page that the top or bottom bar already has. News and events no longer show a second heading line plus a primary retry button.
7. **Coverage row.** Proposed text below.

## COVERAGE.md row (to add by the owner of that file)

> | City and trip itinerary view | Read the day's plan, then go there | Two panes from 1024 px (list left, sticky map right); phone: sticky day chips, 40svh map with Expand map, time column with connector, worded "No location" and "Area only", Today "Up next" card with Directions primary, weather/news/events as one quiet line with Try again and news and events folded on phones | `tests/city-view-layout.test.ts`, `tests/city-shell.test.ts`, `tests/tripDetail-view.test.ts`, `tests/today-now.test.ts` | measured at 390x844 and 1280x800 (demo); trip view: CSS validated by shared rules only |

## Evidence

Screenshots in `docs/design/ux-redesign-v2/city/` (demo `tokyo.html`, production build, preview server, tiles and the weather/news APIs blocked so every widget shows its failed state):

- `before-*` and `after-*`, for `desktop` (1280x800), `mobile` (390x844) and `w320` (320x700), light and dark; `-full` is the whole page.
- `after-bottom-*`: the bottom of the page with the failed widgets.
- `today-*`: the Today card rendered from the real CSS with sample markup (the card needs a signed-in trip).

Page height on desktop 4061 px to 3490 px; no horizontal scroll at 1280, 390 and 320.

Tests: `tests/city-view-layout.test.ts` (new), plus new cases in `city-shell`, `tripDetail-view` and `today-now`; `css-tokens`, `ui-hover-gating` and `design-tokens.json` know the new sheets.

## Unverified and open

- The signed-in pages (`trip.html`) cannot run here (no backend or IdP). The trip view shares the same CSS rules as the demo, but the grid placement for the optional blocks (getting here, map note, weather, news) and the 300 px gap were not seen in a browser. Run `mobile-offline-trip`, `trip-view` and `trip-city-feed` e2e specs before merging.
- Bundle budget: the CSS added is about 4 KB gzip. `bundle-budget.test.ts` fails on `totalCss` (45275 vs 43500), `tokyo.html` up-front CSS (9744 vs 8800) and `index.html` up-front CSS (9385 vs 8800). Raising a number is the owner's decision (the file says so); it was not changed here.
- Sticky inside a grid area: the map and the day bar rely on `position: sticky` in a grid; checked in Chromium only.
