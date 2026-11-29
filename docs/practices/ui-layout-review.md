# UI layout review

## Why
The v2 redesign shipped visual bugs a trained eye catches in a minute and that every spec missed, because no spec compared
geometry across widths or looked at a picture: a sticky map painted over the list, sticky bars hid content, the navbar stopped
sticking, controls had different heights, select arrows touched the edge, two cards had different widths, desktop users read
"phone", and the hero image differed by window width. The owner's instruction: the guidelines must be written down so the same
mistakes are not made twice. Research and the tool choice are in `docs/design/ux-redesign-v3/00-tooling-research.md`.

## Rule
Nine rules. Each says why, what to do, and which test enforces it. A rule that a test enforces is checked by
`tests/e2e/ui-layout-lint.spec.ts` (helper `tests/e2e/fixtures/layoutAssertions.ts`), which loads landing, dashboard, trip page,
profile and editor at 390, 768, 1280 and 1920 px, light and dark.

1. **One container, one gutter, one set of edges.**
   Why: Weather started at x=94 and the itinerary at x=75; the offline card and Documents had different widths and sections
   started at different left edges.
   Rule: a page has one container token (`--jp-page-w`) and one gutter (`--jp-gutter`). Every top-level section of a page sits on
   the same left and right edge; no section adds its own side margin or padding or draws its own box. Sections are told apart by a
   rule line, not by nesting boxes.
   Enforced: `ui-layout-lint` check EDGES (+-1 px, every width); `trip-page-edges.spec.ts` for the trip page.

2. **A sticky or fixed element never paints over content.**
   Why: the sticky map travelled through the grid and covered the weather, news and offline rows; the day bar and tab strip hid rows.
   Rule: a sticky element's travel is bounded by its containing block, not by its grid area: if rows follow the grid in the same
   container, the map can reach them, so those rows get an opaque background and `z-index: var(--jp-z-raised)`. Sticky bars have an
   opaque background (never see-through), a token height (`--jp-nav-h`, `--days-h`) and the page sets `scroll-padding-top` /
   `scroll-margin-top` from those tokens so anchors and focus land below the bars. A bar stuck at `top: N` has something sticky
   covering 0..N (if the navbar stops sticking, the day bar floats under moving content).
   Enforced: `ui-layout-lint` checks OCCLUDED (walks the painted layers at sample points of every content block while scrolling:
   the first opaque layer must not belong to a sticky element), GAP, ANCHOR.

3. **Stacking only through tokens.**
   Why: a named view-transition element and Leaflet panes (z-index 200 to 700) make local z-index numbers collide.
   Rule: z-index values come from the `--jp-z-*` scale in `core.css` (`raised`, `popover`, `nav`, `overlay`, ...), never a new
   literal. A positioned parent that holds third-party layers (the map) is its own stacking context.
   Enforced: `design-tokens.test.ts` (distinct z-index literals ratchet); the effect by rule 2's OCCLUDED check.

4. **Uniform controls, one shape language.**
   Why: the top bar mixed boxed and unboxed controls of four heights.
   Rule: `docs/practices/controls.md`: every control uses `--jp-control-h` and sits on the row's centre line; square corners.
   Enforced: `controls-consistency.spec.ts`; `ui-layout-lint` check CONTROLS (top bar and footer, every width).

5. **Room for the select arrow.**
   Why: the native arrow sat flush against the border.
   Rule: selects use the global chevron rule (`appearance: none`, 40 px end padding); a local reset never removes it. Computed
   `padding-right` is at least 28 px.
   Enforced: `ui-layout-lint` check SELECT (every select, including shadow roots).

6. **No device words on desktop, and en/es move together.**
   Why: the offline card told desktop users about "this phone".
   Rule: copy a desktop user can see says "device" / "dispositivo" (or is neutral: "tap or click"), unless the feature is truly
   phone-only; then it carries a reason in `tests/e2e/fixtures/deviceWordAllowlist.ts`. A string added to `en` is added to `es` in
   the same change (same word rule).
   Enforced: `ui-layout-lint` check COPY (>= 1024 px, English and Spanish, visible text, placeholders, aria-labels, titles);
   `i18n-catalog.test.ts` for parity.

7. **Never change the content of a file under the same name in `frontend/public/`.**
   Why: the name is the cache key (1-day HTTP cache plus service worker precache): a photo that replaced a screenshot under the
   same filename left old and new pictures by window width.
   Rule: to change a picture, give it a new name (`landing-photo-v2-1280.webp`), update every reference, then run
   `npm run lock:public`. Adding a file also needs `npm run lock:public`. Excluded: `sw.js`, `manifest.json`,
   `silent-check-sso.html` (always revalidated or not cached by name).
   Enforced: `frontend/tests/public-assets-lock.test.ts` against `frontend/public-assets.lock.json`.

8. **A review is not done until the page was looked at.**
   Why: every numeric check passes while a page still looks wrong; and a model reads gross defects well and 1 to 3 px poorly.
   Rule: open the real page (never a stale `dist/`) and look at screenshots at 390, 768, 1280 and 1920 px, light and dark, at scroll
   0 and after scrolling to the middle and the bottom, signed in and signed out where the page differs. Write down what is on
   screen per picture, then the defects. No horizontal scroll, no clipped label, no content under a bar. Procedure and shots in
   `docs/practices/engineering-process.md` (visual verification); the repo skill `.claude/skills/ui-review/SKILL.md`
   does it step by step.
   Enforced: review. The numbers by `ui-layout-lint` checks OVERFLOW and CLIPPED.

9. **Fixtures and specs must not lie.**
   Why: fixtures with dates relative to today turned a trip into the banner instead of a card, so a spec passed while the screen
   was wrong; and the Plan/Map switch hides while an input has focus, so a spec that clicked it found nothing.
   Rule: a fixture never depends on today's date for what card, banner or phase shows. Either use an explicit relative offset on
   purpose (`activeTrip`, `upcomingTrip(5)`) and assert the precondition ("the banner is visible AND two cards show") before the
   checks, or use fixed dates far from any phase boundary. Before measuring a control that hides on focus, blur the field. A
   page-level lint states what it looked at, so a drifting fixture fails loudly.
   Enforced: the precondition assertions in `ui-layout-lint.spec.ts`; review for new fixtures.

## Review checklist
- [ ] One container and gutter; every section on the same edges (EDGES passes at 390, 768, 1280, 1920).
- [ ] Nothing sticky or fixed over content; bars opaque, token heights, `scroll-padding` set (OCCLUDED, GAP, ANCHOR pass).
- [ ] Only `--jp-z-*` for stacking; third-party layers inside their own stacking context.
- [ ] Controls: `controls.md` checklist; selects keep the global chevron.
- [ ] No device word at >= 1024 px in en or es; `es` strings added with the `en` ones.
- [ ] No `frontend/public/` file changed under the same name; lock updated for adds and renames.
- [ ] Screenshots attached at the four widths (`engineering-process.md`, visual verification).
- [ ] New fixtures do not depend on today's date for what they show; their precondition is asserted.
- [ ] Desktop lens answered (`desktop-lens.md`).

## Enforcement
The styleguide page and the picture snapshots (`docs/practices/visual-baselines.md`) cover the control system and six key screens beyond the lint.
`tests/e2e/ui-layout-lint.spec.ts` (runs in the `chromium` project, hermetic, about 15 s), `tests/e2e/controls-consistency.spec.ts`,
`tests/e2e/trip-page-edges.spec.ts`, `frontend/tests/public-assets-lock.test.ts`, `frontend/tests/design-tokens.test.ts`. A failing
lint names the check (EDGES, OCCLUDED, GAP, ANCHOR, CONTROLS, SELECT, OVERFLOW, CLIPPED, COPY), the selectors and the width.
Fix the page, not the check. A device word that is truly phone-only is added to the allow-list with a reason, in review.
