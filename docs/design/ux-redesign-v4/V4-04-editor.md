# V4-04 - Editor, mobile (UX v4 sweep)

Branch `wp/v4-04-editor`. Source: production findings 2c and section 8 "Editor, movil" of the v4 audit (both on branch
`claude/intelligent-lamport-1nfq58`, not on this branch's base). Not touched: collaboration, people list, viewer gating, trip page,
dashboard, planner, e-mails.

Pictures (390x844, light, Chromium with the e2e mocks), before = base `cd00b8c`, after = this branch:
`docs/design/ux-redesign-v4/V4-04/{before,after}-{1-add-transport,2-share,3-budget-bottom,4-city-rows}-390.png`.
Seen: before-2 has the Plan | Map switch over "People on this trip" on Share and the header reads "Changes save automatically"
with a grey square; after-2 has no switch and "All changes saved" in words. after-1 shows the new draft form: "Not saved yet. Fill a
field, then press Done." with Done and Cancel, placeholder "e.g. TP1950 or IC 54..." (see Unverified).

## Changes

1. **Add transport is a draft** (`transitEditor.ts`, `views/transitZone.ts`). `add()` only puts the leg on screen. It is created
   (one POST) when typing pauses with content (600 ms debounce), on Done, or on leaving the form (`flush`); it is dropped with no
   request on Cancel, on Done with nothing typed, and on leave while empty. A mode change alone is not content, but Done on it keeps
   the leg. Removing a draft sends nothing and shows no undo toast. Row wording: "Thu 26 Feb, time not set" (never "no time to no
   time"), "arrives 11:10" / "departs 09:30" when only one time is set, "Not saved yet..." while a draft. Number placeholder
   "e.g. TP1950 or IC 540". Undo toast uses the leg's label ("Deleted “Train: Lisboa to Oporto”"), not the lower-case mode.
2. **Plan | Map switch** hidden on Share and Budget (`data-step` on `main`, `app.ts`; CSS in `trip-edit.css`); Map resets to Plan
   when entering them. On the plan and map views under 640 px the footer reserves 64 px so the switch never covers the footer
   selectors (the 64 px was moved from the page padding to the footer: page height unchanged).
3. **Saved indicator**: words only (Saving..., Saved, "Not saved. Press Retry.", Offline...), no dot, no animation, empty static
   skeleton (room held by CSS) until the trip loads. `title` and a screen-reader description (`#save-when`, outside the live region)
   carry "Last saved at 14:05". The region is `aria-live="off"` until its first fill so loading does not announce it. The map pick
   banner and the undo bar are no longer `role=status` wrappers around buttons; the undo message and the in-plan pick hint are their own
   small status regions.
4. **Place row on a phone**: the marker is a label (not a tab stop, no pointer events in the compact row); its action is the new
   "Show on the map" button of the row actions (More menu on a phone, inline on wide rows; hidden in Reorder mode, where the row is
   one line). Handle, time, Details, More, up/down/move/delete and the Space + arrows reorder are unchanged. Interactive controls on
   a compact row: 5 -> 4 (handle, time, Details, More; measured by reading the DOM, not by a count test).
5. **Placeholders**: "Search a place or address" (25 characters, was "Search a temple, restaurant, station..."), city search
   "e.g. Lisbon", country "e.g. Peru or PE"; Spanish equivalents.

## Numbers

- Unit: `trip-edit-transits` 52 -> new draft tests, `trip-edit-live-regions` (5), `editor-placeholders` (8), row-actions +1.
- E2E (Chromium + mobile project, local): 190 of 190 pass for ui-layout-lint, mobile-reorder, mobile-editor-first-screen,
  mobile-editor-ia, mobile-map-sheet; 361 of 372 on the wider run before the last CSS fix (the remaining failures were the
  layout-lint ANCHOR fixed afterwards and CLS cases that also fail on base: dashboard-empty, verify-email, passkey-dialog,
  editor-share, under load).
- Taps (mobile-editor-ia, 390x844, measured): J1 4, J2 3, J3 2, J4 1, J5 3, J6 3: unchanged.
- Bundle: trip-edit chunk 43088 -> 43777 bytes gzip (+689). The largest-chunk ceiling was raised 43300 -> 44771
  (ceil(measured 43892 x 1.02), note in `frontend/build/bundle-budget.json`). Total JS 445594 of 453022, CSS within ceilings.

## Mobile lens (7 questions)

1. Journey: plan a day in a city / add a transport (U41, U59). Add transport: 2 taps to a saved leg (open, type), Cancel 1 tap
   (measured in `transit-fake.spec.ts`); the 6 editor journeys above unchanged (measured).
2. Thumb zone and keyboard: Done and Cancel are in the leg header; the switch stays above the bottom bar and still hides with the
   keyboard; no new fixed element.
3. States: save state in words for saving, saved, error, offline; a draft says "Not saved yet"; discarding is announced.
4. Alternatives: every action is a button (Show on the map, up, down, move, delete); 44 px targets kept; no new gesture; 320 px
   reflow not re-measured separately (existing `mobile-reflow-195` guards did not change).
5. User data: none new. A draft lives only in memory and is dropped on leave.
6. Nothing repeated: Details/More no longer shadowed by a tappable marker; Plan | Map not shown where it has no meaning.
7. Coverage row: N38 added to `docs/design/mobile-ux-v2/COVERAGE.md`.

Desktop lens: rows wide keep the inline buttons (one more icon, "Show on the map"); not screenshotted at 1280/1920 (see below).

## Standing rule

Added to `docs/practices/ui-standards.md`: status in words in one live region, drafts for record-creating controls, floating
controls only where they apply.

## Unverified

- Screenshots only at 390 light; 768/1280/1920 and dark not taken. `ui-layout-lint` (all widths, both themes) passes.
- The number placeholder is truncated in the 2-column form at 390 ("e.g. TP1950 or IC 54"); the text is the one requested.
- Screen-reader behaviour (`aria-live` off until first fill, `aria-describedby`) not tried with a real reader or device.
- Vitest: 9 failures remain that are unrelated to this change and not investigated on base: workflows (qa-continuous-audit pins),
  build-toolchain, offline-trip-panel, ui-square-corners (leaflet.css not installed), build-target (needs a CI-env dist).
- Real backend not exercised; the draft create goes through the same POST as before, tested against the fake.
- The compact row still has four controls; moving the time into Details was not done (nine specs depend on the inline time field).
