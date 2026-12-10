# V4-02: trip page and dashboard on a phone

Branch `wp/v4-02-trip-dashboard`. Measured at 390x844 with the mocked stack (Playwright, chromium). Pictures in `V4-02/`
(`before-*` from the base commit, `after-*` from this branch, light and dark; regenerate the after set with
`V4_SHOTS_DIR=../docs/design/ux-redesign-v4/V4-02 V4_SHOTS_TAG=after npx playwright test v4-02-shots --project=chromium`).

## What changed

Trip page
- Secondary actions (Edit, Copy public link, Add to calendar, cover link) sit behind one 44 px "More" button on the back-link row
  (`modules/tripMore.ts`, a Sheet: native dialog, focus trap, Escape, focus returns). The real controls are reused: Copy presses the real
  button and mirrors its label; the calendar panel is moved into the sheet and restored on close. From 641 px the row is unchanged.
- The map now comes after the list on phones (it was before it); a "Show map" link on the Activities heading jumps to it. From 1024 px
  the map stays in the right pane and the link is hidden.
- Tap targets: hotel chip "H" 32 -> 44, number chips 28 -> 44, the hotel button, and the "Make this trip public" row 22 -> 44
  (padding plus negative margin, `background-clip: content-box`, same paint).

Dashboard
- "+ New Trip" is in the header row again (no `position: fixed`, no space reserved under the last card).
- One dates line: the undated card shows none when the group heading already says "No dates yet".
- Cards without a photo get a generated cover (`modules/tripCoverArt.ts`): FNV-1a of the name picks a marker tint, one of six square
  compositions and a break point; `color-mix` of `--jp-marker-*` tokens, so dark mode follows. The route is a names strip on the cover.
- The whole card is the link; Edit, Share, Duplicate and Delete live in one 44 px overflow button that opens the manage sheet, with
  Edit first. The button is anchored to the card, not the body, so the stretched title link still covers the card (a first version
  broke that; `dashboard-trips.spec.ts` caught it).

## Numbers (390x844)

| | Before | After |
|---|---|---|
| Trip page header block | 247 px | 139 px |
| First itinerary row | y = 953 (not on the first screen) | y about 537, above the bottom bar |
| Hotel chip / number chips / Share checkbox | 32 / 28 / 22 px | 44 / 44 / 44 px |
| Dashboard card height | 254 px | 209 px |
| Floating element over the dashboard | New Trip (fixed) | none |

## Seven mobile-lens answers

1. Thumb zone: the primary action of each screen is visible; More is top end (reachable, rarely used); card overflow is bottom end.
2. States: loading skeleton heights match the real card (209 / 249 px, `mobile-stable-load`); the sheet has its own copy states.
3. Reflow: no horizontal overflow at 375/390; names strip ellipsizes.
4. Nothing repeated: Edit exists once on the dashboard card (sheet) and once on the trip page (sheet), not as a row of buttons.
5. Tap targets: every measured box is at least 44 px (`v4-02-trip-dashboard.spec.ts`).
6. Keyboard and screen reader: More has `aria-haspopup=dialog` and a name; the overflow button is named per trip; the sheet is a native dialog.
7. Coverage: row U40 of `docs/design/mobile-ux-v2/COVERAGE.md` updated (the WP-07 floating button is reverted on purpose).

## Honest notes and what could NOT be verified

- Not verified: real devices, iOS Safari, Firefox and WebKit (chromium only), the real stack (mocked API and Keycloak), production
  measurement (numbers are from the mocked fixtures), the dashboard in a real browser with real cover photos.
- Visual baselines were not refreshed: they are made only by the CI workflow (`docs/practices/visual-baselines.md`) and will differ.
- "One row of tabs where possible" is only met for single-city trips (the city row is already hidden); multi-city trips keep city and
  day rows. Not merged.
- `.legend-action-btn` stays 36 px on narrow non-touch widths (44 on coarse pointers).
- The WP-07 decision (New Trip floating in the thumb zone) is reversed per the owner's "never covers content".
- Edit from the dashboard is now two taps (overflow, then Edit); the whole-card tap opens the trip.
- Skeleton heights and `bundle-budget.json` CSS ceilings changed (note in the file); no JS ceiling moved.
- Collaboration files touched only for the new menu structure (not their behaviour): `tripActions.ts` (Edit link added),
  `collab-visible.test.ts`, `mobile-collab-visible.spec.ts`, `share-sheet.test.ts`, `fixtures/layoutDialogs.ts`.
- Unit tests: 5 failures remain in `workflows.test.ts` and `build-toolchain.test.ts` (unpinned actions in `qa-continuous-audit.yml`), present before this work.
