# Dialogs and sheets

## Why
The dashboard's "Manage trip" sheet showed three full-width buttons whose title and help lines started at a different x each
(Compartir 561, Duplicar 409, Borrar 441): `.btn` centres its content, and a block inside it is only as wide as its longest line,
so it shifted per button. Around it the other dialogs had drifted too: the delete-trip copy sat 16 px past its own title on a phone
(a card padding left over from before the Sheet), delete-trip copy was 15 px, delete-account 14 px and the rest 16 px, and
success toasts were see-through over the text under them. One rhythm, written once, checked by a lint.

## Rule
Every dialog, sheet and confirmation is the `Sheet` primitive (`modules/sheet.ts`, `styles/sheet.css`). It owns the frame; a
dialog adds content only, never its own width, padding, header or footer.

| Part | Rule | Token or value |
|---|---|---|
| Width | Below 640 px a bottom sheet the whole window wide; from 640 px a centred card 520 px wide (never wider than the window minus 32 px) | `sheet.css` |
| Header | Title (`h2`, 18 px, 600) and a 44 px square close button; padding 12 px by 16 px; the close button is centred on the first line of the title and overhangs the padding by 10 px on the end side (logical margins, so it flips in rtl) | `--jp-text-lg`, `--jp-control-h` |
| Body | Padding 16 px on all sides (so title, copy and fields share one start edge); blocks 12 px apart; copy `--jp-text-md` (16 px), help and status `--jp-text-sm`, field labels `--jp-text-sm`; the body scrolls, the header and footer do not | `--jp-space-3`, `--jp-space-4` |
| Footer | Actions in one row, end-aligned, 8 px apart, wrapping when they do not fit; every action `--jp-control-h` tall; the primary or destructive action last; padding 12 px by 16 px plus the home-indicator inset | `--jp-space-2` |
| Rows of actions inside a body | A full-width button that holds a title and a help line is one stretched column (`grid-template-columns: minmax(0,1fr)`, `justify-items: start`, `text-align: start`): all lines of all stacked buttons start on one edge, the start edge in rtl. Never a block centred by `.btn` | `.manage-action` |
| Destructive | `role="alertdialog"`, focus on Cancel, no backdrop dismissal, the red action filled and last | `.btn-danger--filled` |
| Toast | Opaque tint (the status colour mixed into `--jp-surface-raised`), starts under the top bar, 44 px close button, logical edges | `core.css` `.toast` |

Documented exceptions, each with its reason: the document viewer (`td-viewer`, a full-screen sheet on purpose, black on white
for glare), and the "Plan with AI" wizard (`.modal.ai-modal`, a card with eight panes of its own; its action bar already follows the footer rule;
whether the whole wizard moves onto the Sheet frame is an open owner decision).

## Procedure
1. Open the dialog through the real UI and add it to `tests/e2e/fixtures/layoutDialogs.ts` (`DIALOGS`): it is then measured at
   390, 768, 1280 and 1920 px, light and dark, by `ui-layout-lint`.
2. A new full-width button with two lines uses `.manage-action` (or the same grid recipe); never put two spans in a plain `.btn`.
3. Look at the screenshot (`ui-layout-review.md` rule 8) before saying it is done.

## Review checklist
- [ ] Built with `openSheet`; no own width, padding or header.
- [ ] Copy `--jp-text-md`, help `--jp-text-sm`; no raw px font size.
- [ ] Footer actions end-aligned, one height; destructive last.
- [ ] Two-line buttons are stretched columns; the lines start on one edge, in ltr and rtl.
- [ ] Added to `DIALOGS`; `ui-layout-lint` passes.

## Enforcement
`tests/e2e/ui-layout-lint.spec.ts`: checks DIALOG (close button on the title's first line within 1 px, panel width in the allowed
set, equal side padding, one start inset for header, body and footer), MULTILINE (every line of a button or link starts on one edge,
and stacked buttons share it) and ROWRHYTHM (controls of one row have one height and equal gaps), for every case of `DIALOGS`
and for the pages and states; a self-test proves each check flags the markup of its bug. Related: `mobile-dialogs.spec.ts`,
`mobile-sheet.spec.ts`, `frontend/tests/toast.test.ts`.
