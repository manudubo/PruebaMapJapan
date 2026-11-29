# Controls

## Why
The top bar mixed boxed and unboxed controls of four different heights (46, 44, 38 and bare text), and the native select arrow sat
flush against the border. The owner asked for one modern, minimal criterion applied everywhere.

## Rule
One height token, one shape language. `--jp-control-h` (`core.css`) is 44 px for mouse and touch alike (the repo's target-size rule: `qa-followup` fails any search button under 44 px),
so the painted box and the hit area are the same and WCAG 2.5.8 holds. Every control of the top bar, the footer, buttons and
selects uses it; nothing sets its own height. Controls sit on the centre line of their row (`align-items: center`). Corners are
square (`ui-standards.md`); no emoji, icons are inline SVG in `currentColor`. State is never colour alone.

| Kind | Height | Padding (inline) | Border at rest | Hover | Active or current | Example |
|---|---|---|---|---|---|---|
| Nav link | `--jp-control-h` | 12 px | none | text tone to `--jp-text`, underline | accent tone and a 2 px underline, `aria-current` | My Trips, city links |
| Account name | `--jp-control-h` | 12 px | none | as nav link | n/a | "Manu" (link to the profile, no glyph) |
| Text button | `--jp-control-h` | 12 px | none | as nav link | n/a | Sign out |
| Icon button | `--jp-control-h` square | 0 | none | `--jp-border` wash | accent focus ring | Search, theme toggle |
| Primary | `--jp-control-h` | 16 px | filled `--jp-accent-solid` | darker fill | n/a | Sign up, `.btn-primary`; at most one per bar or view |
| Secondary | `--jp-control-h` | 16 px | 1 px `--jp-border-strong`, the only outlined style | border to `--jp-text-secondary` | n/a | Sign in, `.btn-secondary` |
| Select | `--jp-control-h` | 12 px start, 40 px end | 1 px `--jp-border-strong` | n/a | focus ring 2 px accent | Language, Theme, every `select` |
| Switch (select-based) | as select | as select | as select | n/a | n/a | Theme System/Light/Dark |

Selects: `appearance: none` with a CSS-drawn chevron in `currentColor` 16 px from the right edge and a 40 px end padding so text never
runs under it; forced-colors and `multiple`/`size` lists keep the native control; phones keep the native picker.

A button that holds more than one line of text (title over help) is not a "centred block": see `dialogs.md` and
`ui-layout-review.md` rule 10. Controls on one row share one height (the editor's dense place rows use 36 px for the whole row,
phones 44 px): `ui-layout-lint` ROWRHYTHM.

## Review checklist
- [ ] No control declares its own height; it uses `--jp-control-h` (or `min-height` of it).
- [ ] Boxes only on the single secondary style, selects and the primary fill; links and icon buttons have none at rest.
- [ ] A new select needs no arrow CSS (the global rule in `core.css`).
- [ ] Verified in light and dark, at 390, 768 and 1280.

## Enforcement
`tests/e2e/controls-consistency.spec.ts` (equal heights and one centre line in the top bar and footer, select end padding at 390,
768 and 1280), `ui-layout-lint.spec.ts` (same checks at 390, 768, 1280 and 1920, light and dark, on five pages). Related: `ui-consistency.spec.ts`, `mobile-bottom-nav.spec.ts`.
