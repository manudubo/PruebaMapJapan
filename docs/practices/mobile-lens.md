# Mobile lens

## Why
The phone is where this app is used on the trip: one hand, a slow or missing network, a keyboard over half the screen.
Phase 1 left layout and performance in good shape; what breaks is the experience under real conditions (research in
`docs/design/mobile-ux-v2/`). Every feature and every UI change passes through the same seven questions, so none skips the
analysis. The owner approved making this binding (decision 10 of `docs/design/mobile-ux-v2/PLAN.md`, 2026-11-14).

## Rule
The same feature is also judged at 1280 and 1920 px: see the desktop lens, `desktop-lens.md` (the eighth question set, answered in the same PR description).

Before a feature or UI change is declared done, answer the seven points below and write the answers in the pull request
description. A point that does not apply is answered "n/a" with the reason in a few words, never left out.

1. **Journey and cost.** Which journey of `docs/design/mobile-ux-v2/COVERAGE.md` it belongs to, and how many taps, swipes and
   screens it costs at 390x844. Label each number: measured or estimated.
2. **Thumb zone and keyboard.** Where the primary control sits (bottom third, reachable with one hand), and what happens with the
   on-screen keyboard open: the field in focus and the primary button stay visible (`--jp-kb`).
3. **States.** How it looks on a slow load, empty, on an error, offline, and with an expired session. Each state says what
   happened and what to do next in words; never a bare "Something went wrong".
4. **Alternatives and reflow.** A button for every gesture (WCAG 2.5.7), targets of at least 44 px, reflow at 320 px and at 200 %
   zoom (195 px effective) with no horizontal scroll.
5. **User data.** Which user data it touches (location, local storage, drafts, tokens) and how it is protected: location only on a
   gesture with a stated reason and never sent; nothing secret in storage that outlives the session.
6. **Nothing repeated on screen.** No action appears twice at once: not in the top bar and the fixed bottom bar, nor in the header
   and the page content. Where the bottom bar shows (up to 640 px, except short landscape) the header does not repeat Home, Search or
   Account.
7. **Coverage row.** A new or updated row in `docs/design/mobile-ux-v2/COVERAGE.md` for the journey, in the same change.

## Procedure
- Write the seven answers in the PR description, in that order, one line each.
- Pin what you changed with a test, in the same change: a spec in `tests/e2e/` (the `mobile-*.spec.ts` ones run on the phone
  projects) or a Vitest test. Reuse the fixtures in `tests/e2e/fixtures/` (`mobile.ts` for the keyboard, layout shift and audit;
  `mobileScreens.ts` for every screen).
- A test that must fail today because of a known defect uses Playwright's expected-failure annotation, never `skip` or `fixme`:
  `test.fail(true, 'known defect D-xx; WP-yy removes this line')`. The suite stays green now and the test turns red the day the
  defect is fixed, which forces the owning change to remove the annotation.
- Real-device checks that no automated run can make (iOS keyboard and Safari bars, pickers, drag, installed PWA, low-end CPU)
  go in `docs/design/mobile-ux-v2/DEVICE-CHECKLIST.md`, per wave.

## Review checklist
- [ ] The PR description answers all seven points (or "n/a" with a reason).
- [ ] Taps, swipes and screens are labelled measured or estimated.
- [ ] The primary control is in the thumb zone and survives a 336 px keyboard.
- [ ] Loading, empty, error, offline and expired-session states are specific and have an action.
- [ ] Every gesture has a button; targets are 44 px; no horizontal scroll at 320 px and 195 px.
- [ ] No action is repeated between the top bar, the bottom bar and the page.
- [ ] `COVERAGE.md` has the new or updated row.
- [ ] A test pins the change; any expected failure is `test.fail(true, 'known defect ...')`, not a skip.

## Enforcement
Review, against this list. Tests that already pin parts of it: `mobile-bottom-nav.spec.ts` (56 px bar), `mobile-lens-guards.spec.ts`
(sheet above a 336 px keyboard, Undo bar above the bottom bar, honest autosave), `mobile-touch.spec.ts` and
`mobile-editor-layout.spec.ts` (targets, keyboard), `mobile-reflow-195.spec.ts` (reflow at 195 px), `perf-cls-signed-in.spec.ts` (layout shift on slow networks, `perf` project). The guard for a page never opened and offline arrives with WP-02, and the no-duplicate-controls
guard (point 6) with WP-18; until then those points are checked by review.
