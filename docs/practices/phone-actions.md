# Phone actions and tap targets

## Why

V4-02 measured production at 390 px: the trip page spent its first screen on actions (the first itinerary row was not
visible), the dashboard's floating "+ New Trip" covered the last card, and three controls had boxes under 44 px.

## Rule

1. **Content first on a phone.** The first row of the main list is visible at 390x844 without scrolling, above the bottom bar.
   Secondary actions of a page or a card go behind one "More" button that opens a Sheet (`modules/sheet.ts`); the primary action
   stays visible. Desktop keeps its row of actions.
2. **Nothing floats over content.** No `position: fixed/sticky` button over the list, no space reserved under the last card to make
   room for one. A primary action lives in the header row.
3. **Whole card is the link, actions in one overflow button.** The stretched title link must stay anchored to the card: do not give
   the card body `position: relative`.
4. **Every box is at least `--jp-control-h` (44 px).** When the look is smaller (a 28 px chip, a 22 px checkbox), grow the box with
   padding and a negative margin and keep the paint with `background-clip: content-box`; do not change how it looks.
5. **A trip without a photo gets a generated cover** (`modules/tripCoverArt.ts`): deterministic from the name, tokens only, square,
   no glyphs.

## Review checklist

- Is the first list row visible at 390x844 (screenshot, light and dark)?
- Does any button cover content, or does the page reserve room for one?
- Does any measured box fall under 44 px (`tests/e2e/v4-02-trip-dashboard.spec.ts` measures the known ones)?
- Is the whole card still clickable at the cover centre (`dashboard-trips.spec.ts`)?

Enforced by `tests/e2e/v4-02-trip-dashboard.spec.ts`, `mobile-quick-create.spec.ts` (New Trip in the header row) and
`dashboard-profile-redesign.test.ts`.
