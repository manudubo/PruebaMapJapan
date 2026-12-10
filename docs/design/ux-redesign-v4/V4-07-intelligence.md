# V4-07: intelligence in context

Owner goal: an intelligent web that is free, open source, keyless. The principle (research section 3.5): the app proposes in
context, shows why, and everything is reversible. Nothing here calls a paid or keyed API, reads the device location, or blocks the user.

Note on sources: `docs/design/ux-redesign-v4/00-research-and-audit.md` and `01-production-findings.md` are not in the base this
branch was cut from (`cd00b8c`), so the brief's sections 3.5, 3.6, 5 and 6 were not read; the work follows the brief text.

## What changed

### Pure modules (`frontend/src/modules/intel/`)
| Module | What |
|---|---|
| `travel.ts` | Straight-line distance, detour factor, walk / transit minutes, `formatKm` (Intl units). Offline, no routing service. |
| `clock.ts` | `parseHHMM`, wall clock of the stop's zone, `minutesUntil`, `formatRelativeMinutes` (`Intl.RelativeTimeFormat`, `numeric: 'auto'`). |
| `dayHints.ts` | `analyzeDay`: overload (places, estimated hours) and long transfers. `DAY_LIMITS` holds every threshold. |
| `proximity.ts` | Nearest-neighbour order with anchors, savings threshold, `movesToOrder` (the steps for `store.moveActivity`). |
| `suggestWhy.ts` | The "why" of a suggestion: near a planned place, fits a free slot, around the city. |
| `stopWeather.ts` | One-line weather reusing `tripWeather.ts` (window, URL, cache key, parser) and its localStorage cache. |
| `todayIntel.ts` | The three lines under "Up next" on the Today card (lazy chunk). |
| `whyBundle.ts` | One lazy import for the suggestion why line (maths, units, texts). |

### UI (small, confined)
- **Today card** (`todayNowCard.ts`, `today-now.css`): under the next place, `Scheduled in 25 minutes` (ticks each minute only while
  the tab is visible, reusing `startMinuteTicker`), `From <previous>: about 1.2 km, around 20 min on foot/by transit. Estimate in a
  straight line` and a weather line (`Partly cloudy, 14° now` or `Rain, high 9°`). Each line is simply absent when it cannot be known
  (no time, no coordinates, offline with a cold cache). The weather line keeps one flat, static line of height while it loads (no
  layout jump, no shimmer) and removes it on failure. No `aria-live` on these lines: they must not interrupt the reader.
- **Day options** (`cityView.ts`, `views/dayHints.ts`): the "Day options" toggle carries `N hints`; opened, it shows each hint with a
  `Why:` line and a 44 px Dismiss, and `Sort by proximity`. The region is `role=region aria-live=polite`. Sort opens a before/after
  preview with the distance each way; Apply uses `store.moveActivity` (the call of the keyboard reorder) and the editor's Undo bar
  (`store.deferDelete`, new verb `sorted`: "Sorted "Sort by proximity""); Cancel changes nothing.
- **Suggestions** (`cityView.ts`): each card has a why line under its description.
- Copy: en and es. Today lines in the `trip` catalogs; hint and why texts in a new lazy text area `hints`
  (`catalog/{en,es}/hints.ts`, `areas/hints.ts`).

## Thresholds and why

| Constant | Value | Why |
|---|---|---|
| `TRAVEL.DETOUR` | 1.3 | Real paths are about 30 % longer than the straight line. |
| `TRAVEL.WALK_KMH` / `WALK_MAX_KM` | 4.5 km/h / 1.5 km of path | Easy pace with a bag; up to 20 min is walked. |
| `TRAVEL.CITY_KMH`, `CITY_OVERHEAD_MIN`, `CITY_LEG_KM` | 20 km/h, 15 min, first 10 km | City transit door to door; 15 min overhead makes a 1.5 km ride no quicker than the walk, so the estimate has no jump at the walk limit (a unit test caught the earlier 8 min value giving a non-monotonic curve). |
| `TRAVEL.RAIL_KMH` | 80 km/h beyond 10 km | Regional rail for day trips; continuous at 10 km (45 min). |
| `DAY_LIMITS.MAX_STOPS` | more than 7 places | With about an hour a place and the moves, a full day. |
| `DAY_LIMITS.MAX_HOURS` | more than 10 h | 1 h per place plus estimated transfers, or the span of the set times; leaves room for meals and rest. |
| `DAY_LIMITS.LONG_TRANSFER_MIN` | more than 45 min | A leg that long is a day trip or a wrong order; worth a look. |
| `PROXIMITY.MIN_MOVABLE` | 3 | Fewer places cannot be meaningfully reordered. |
| `PROXIMITY.MIN_SAVING_KM`, `MIN_SAVING_RATIO` | 0.3 km and 10 % | Below that the day is close enough; the proposal is always checked against the current order. |
| `ROOM_BELOW` | fewer than 5 places | A light day has a free slot (overload starts at 8). |

Proximity rules shown to the user in the preview: the first place stays first when it can move; a place with a time or without a
location is an anchor and keeps its position; the rest take the nearest unused place each time (ties: earlier place).
Nearest neighbour is a heuristic, not the optimum; for 3 to 10 places it is close and explainable.

## Privacy and data
No location is read from the device; no request to a routing service; the only network call is the existing keyless Open-Meteo
forecast, and only when online and not already cached (same cache key as the trip weather card). Dismissed hints are kept in memory
for the visit only; nothing new is stored.

## Performance and budget
All maths and UI are lazy chunks (`todayIntel`, `dayHints`, `hints`, `whyBundle`, `travel`). Up-front JS of trip.html stays at 71 % of
its ceiling. The editor chunk grew by about 0.6 KB gzip (wiring in the city view), so `largestJs` was raised from 43300 to 44672
with a note in `frontend/build/bundle-budget.json`; total JS stays under its ceiling.

## Tests
`tests/intel-travel.test.ts`, `tests/intel-day.test.ts` (distance, ETA, thresholds including exact limits, nearest-neighbour: no
coords, one stop, equal points, ties, anchors, idempotence, never longer, `movesToOrder` round trip), `tests/today-intel.test.ts`
(Today card DOM, weather cache, offline, corrupt cache), `tests/day-hints-ui.test.ts` (hints, dismiss, preview, apply, undo,
why line). E2E: `tests/e2e/mobile-today-intelligence.spec.ts`.

## Before / after
Before: "Up next: Kiyomizu-dera, Stop 2 of 3" with Directions, Open in Maps, Done. After: the same card plus up to three one-line
facts under it; the day options toggle shows a hint count and the options hold hints and the sort action.
Screenshots were not taken (no browser in the session that wrote this); run the `ui-review` skill at 390/768/1280/1920, light and dark.

## Unverified
- The Playwright spec and the `ui-review` screenshots were not run (no browser available): visual spacing of the new lines, the
  hint panel and the preview at 320 px / 195 px, and dark mode are unchecked.
- Existing failing tests on the base, not related: `workflows.test.ts` and `build-toolchain.test.ts` (the `qa-continuous-audit.yml`
  workflow added in `aa4b63b` is not SHA-pinned).
- Estimates are straight-line heuristics; real transit times can differ a lot (the copy says so). Weather for a stop outside Japan
  uses the stop's own coordinates with `timezone=auto`.
- A hint dismissed is forgotten on reload (by design, nothing stored); say if it should persist per trip.
- Mobile-lens coverage row (`COVERAGE.md` / `MOBILE-COVERAGE.md`) not added in this change: confirm the journey row with the owner.
