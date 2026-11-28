# 08 Containers and surfaces

Owner brief: "review the containers of the web's elements, they need modernising". The audit found a page that was "a card in a page": grey body, a white 1200 px sheet with a hairline border, a floating top bar, then boxes inside boxes (day box > rows with borders, beige hotel box, grey Today box, bordered empty widgets, dashboard cards with three buttons).

## Tier system (defined once, in `core.css`)
| Tier | Used for | Look |
|---|---|---|
| (a) Page | `body` | `--jp-bg`; content sits on it directly, no sheet. `.page-card` is now only a positioning wrapper. |
| (b) Panel / section | itinerary day groups, hotel row, weather / news / events, Today section, quick links | No box. Separated by space and an editorial top rule: 1 px ink (`--jp-text`) under a day heading, 2 px accent on the key section (Today), 2 px hotel colour on the hotel row, hairline between rows. |
| (c) Raised card | trip cards, city cards, dashboard banner, Up next card, offline-use card, dialogs and sheets | `--jp-surface`, 1 px `--jp-border-strong`, padding 16 / 24, header-body-footer, hover and `:focus-within` change the border to the accent. |

Shell tokens: `--jp-page-w` (1200 px; 1440 px on the editor), `--jp-gutter` = `clamp(16px, 3.2vw - 2px, 48px)` (16 phone, about 23 tablet, 39 at 1280, 46 at 1500), `--jp-nav-h` (57 px where the top bar is sticky, else 0). Square corners, no emoji, tokens only.

## What changed
- **Shell.** The top bar (`<travel-nav>`) moved out of `.container` in every page to be a direct child of `<body>`: full-bleed tonal bar with one hairline, content aligned to the page width and gutter. It is sticky from 641 px wide (not on phones, which have the bottom bar, nor in short landscape, nor on the editor, which has its own pinned bar). `--jp-nav-h` offsets the sticky day bar, the sticky map, scroll margins and `scroll-padding-top`. `aiPlanner.ts` now makes the bar inert together with `.container` while its dialog is open. Sticky footer, `--jp-bottomnav-h`, safe-area and keyboard variables unchanged.
- **City page and trip city view.** Day group = heading (swatch, name, optional badge) with a 1 px ink rule, rows separated by hairlines only (no outer border, no per-row border, no optional tint, no entrance animation). Hotel row is a rule-topped line. Weather, news and events are rule-topped sections. Today in <city> is a section with a 2 px accent rule; the Up next card inside it is the one strongly raised element (surface, border-strong, 3 px accent edge).
- **Trip page.** Header, progress, map note, destination tabs, quick links lose the sheet padding (the container gutter does it). The offline-use card is a tier (c) card with the page's width.
- **Dashboard.** Same tiers for banner and trip cards. The "Next trip" banner now stands in for its trip like "in progress" did: `renderTodayWidget` returns the upcoming trip, the list leaves its card out, and the banner keeps Edit and More. Trip-card counts line: dates on one line, counts below, separators only between counts (a dot no longer dangles at the start of a wrapped line; `trip-card-meta-separator.test.ts`).
- **Net CSS.** Rules replaced were deleted (sheet frame, header and legend borders and backgrounds, day-group box, hotel box, widget-card box, per-breakpoint container paddings, `fadeInUp`). Shared sheet core.css: 13 780 B gzip before, 13 908 after (+128 B). Bundle ceilings untouched; `BUNDLE_BUDGET_REQUIRE=1` test green.

## Tests changed deliberately
`dashboard-banner.test.ts`: upcoming trip is returned, has Edit and More, and its card is left out. New `trip-card-meta-separator.test.ts`.

## Mobile lens
1. Journey and cost: "open a trip / read today's plan" (COVERAGE journeys on dashboard and city view); no new taps: the banner keeps View, Edit, More (estimated, same counts as before; one fewer card to scroll past).
2. Thumb zone and keyboard: unchanged; New Trip stays floating above the bottom bar, the bar is not sticky on phones so it takes no height.
3. States: skeletons, empty, error and slow states untouched (same markup, only their padding follows the gutter).
4. Alternatives and reflow: no gesture added or removed; 44 px targets kept; checked at 320 and 195 px, no horizontal scroll (see evidence).
5. User data: none touched.
6. Nothing repeated: the Next trip banner no longer repeats its card below; top bar and bottom bar rules unchanged.
7. Coverage row: see below.

## Evidence
Screenshots in `docs/design/ux-redesign-v2/containers/` (`before-*` and `after-*`, 1280x800 and 390x844, light and dark): city demo, landing, dashboard (next trip and in progress), trip city view, trip overview, profile. Taken with Chromium, `vite preview`, the e2e mocks. In full-page phone shots the fixed bottom bar appears mid-page (capture artifact). The "before" dashboard images already include the banner deduplication.

## COVERAGE row text
| Containers and surfaces | Open a trip, read today's plan, see my trips | Three surface tiers (page, rule-separated section, raised card); full-bleed top bar, sticky from 641 px; day groups as headings with hairline rows; the next-trip banner stands in for its card; counts line has no stray dot | `dashboard-banner.test.ts`, `trip-card-meta-separator.test.ts`; screenshots in `docs/design/ux-redesign-v2/containers/` |
