# Design tokens

Shared vocabulary for the UI restyle. Tokens live in the `:root` block of `frontend/src/styles/main.css`,
next to the colour tokens, all with the `--jp-` prefix. Changing a token value is a visual change; adding a
token is not.

## Scale in use

| Group | Tokens | Values |
|-------|--------|--------|
| Type | `--jp-text-xs / sm / base / md / lg / xl / 2xl / 3xl` | 12 / 13 / 14 / 16 / 18 / 20 / 24 / 32 px |
| Layers | `--jp-z-popover / nav / overlay / toast / skip` | 1000 / 1500 / 2000 / 3000 / 9999 |
| Focus | `--jp-focus-ring`, `--jp-focus-offset` | `2px solid var(--jp-accent)`, 2px |
| Motion | `--jp-dur-fast / dur`, `--jp-ease` | 120 ms / 200 ms, `cubic-bezier(.2, 0, 0, 1)` |
| Space | `--jp-space-1 / 2 / 3 / 4 / 6 / 7` | 4 / 8 / 12 / 16 / 24 / 32 px |
| Targets | `--jp-target-min`, `--jp-target` | 24 px (WCAG 2.5.8 floor), 44 px (repo target) |
| Safe area | `--jp-safe-top / right / bottom / left` | `env(safe-area-inset-*, 0px)`; non-zero only with `viewport-fit=cover` |
| Shared runtime | `--jp-kb`, `--jp-bottomnav-h` | `0px` at `:root`; `viewportKeyboard` and `BottomNav` set them. Always read with a fallback: `var(--jp-kb, 0px)` |
| Text colours | `--jp-success-text`, `--jp-info-text`, `--jp-directions-icon` | AA on their tint (4.5:1) and 3:1 for the icon, light and dark (`ui-contrast-tokens`) |
| Scheme | `color-scheme` | `light` at `:root`, `dark` on `[data-theme="dark"]` (native pickers, selects, scrollbars) |

Layers sit above Leaflet's own panes (400) and controls. `--jp-z-nav` is the sticky site nav: above Leaflet's controls (1000) so the open search results are not painted over by the map, below dialogs (`--jp-z-overlay`).
`--jp-z-popover` is also used by the hotel button and the tile notice, which float over the map.

## Planned scales (not defined yet)

The shared stylesheet has a gzip budget (`frontend/build/bundle-budget.json`) and an unused custom property
still costs bytes, so these are added in the change that first uses them, with exactly these values:

- Spacing `--jp-space-5` (20 px) and `--jp-space-8` (40 px): the rest of the scale is defined above.
- Target `--jp-target-lg` 48 px (bottom bar actions).
- Motion `--jp-dur-slow` 320ms (the other three motion tokens are defined, see above). The blanket
  `prefers-reduced-motion` rule in `main.css` forces `transition-duration` and `animation-duration` to 0.01ms
  with `!important`; motion rules also sit inside `@media (prefers-reduced-motion: no-preference)`, animate only
  `opacity` and `translate`/`transform`, and use `modules/motion.ts` for View Transitions.
- `--jp-measure: 68ch` for reading width.
- Layers `--jp-z-sticky` 10, `--jp-z-map-controls` 400.

## Marker colours and their foregrounds (defined, core.css)

Owner decision: the markers stay aligned with the rest of the web (Apple system palette, ink `#1d1d1f` text). The hues are
kept; each marker gets a fixed foreground (`--jp-marker-N-fg`, the same in light and dark because the fills do not
change with the theme), picked as the one of ink or white that reaches 4.5:1. Two fills were too light for white
(4.0-4.1:1) and too dark for ink, so they were darkened in the same hue, by the minimum that reaches 4.5:1.
`modules/markerColors.ts` maps a stored day colour to its token pair; a custom colour keeps its fill and gets ink or white.
Guarded by `frontend/tests/ui-marker-contrast.test.ts` (4.5:1 for every pair, 3:1 for the non-text glyphs).

| Marker | Fill before | Fill after | Number before | Number after | Ratio before -> after |
|---|---|---|---|---|---|
| 1 | `#ff3b30` | `#ff3b30` | white | ink `#1d1d1f` | 3.55 -> 4.74 |
| 2 | `#ff9500` | `#ff9500` | white | ink | 2.20 -> 7.65 |
| 3 | `#ffcc00` | `#ffcc00` | white | ink | 1.51 -> 11.13 |
| 4 | `#34c759` | `#34c759` | white | ink | 2.22 -> 7.58 |
| 5 | `#5ac8fa` | `#5ac8fa` | white | ink | 1.90 -> 8.88 |
| 6 | `#007aff` | **`#0071ed`** | white | white | 4.02 -> 4.58 |
| 7 (and optional) | `#af52de` | **`#a946dc`** | white | white | 4.13 -> 4.57 |
| 8 | `#ff2d55` | `#ff2d55` | white | ink | 3.65 -> 4.62 |

Other pairs introduced with it: `--jp-hotel-fg` `#1d1d1f` on the orange hotel "H" (2.20 -> 7.65); `--jp-hotel-text` `#a85a00`
(light, 5.09 on white; dark keeps `--jp-hotel`) for the hotel button glyph (was `#ff9500`, 2.2:1); `--jp-optional-text`
`#9b3fc8` (light) / `#c47ae8` (dark) for the optional label and the dashed day button (was 4.13:1);
`--jp-directions-icon` `#248a3d` -> `#1e7a34` (4.40 -> 5.40 on white; dark `#30d158`) with `--jp-directions-fg`
(white light, ink dark) for the hover state. Numbers stay the identity of a marker (label inside, not colour alone).

Not changed here, for the editor owner (`trip-edit*.css`, `trip-view.css`, `dashboard.css`): their markers already take
the colours from the same JS helper, so they follow; their `color: var(--jp-white)` fallbacks only show before the JS runs.

## Mobile rules (main.css, guarded by tests)

- Every visual `:hover` sits in `@media (hover: hover)` so a tap leaves no stuck hover (`ui-hover-gating`; focus styles are not gated).
- No `font-size` literal below 12 px: use `--jp-text-xs`.
- A `dvh` height keeps a `vh` line before it as fallback; modals and overlays use `overscroll-behavior: contain`.
- View Transitions: `site-nav` (`travel-nav`) and `site-map` (`#map`) are named only under `prefers-reduced-motion: no-preference`
  and not while `html.ai-vt` is set (the AI dialog's in-page transition).

## Rules

1. Use a token when the value equals one; do not invent near values (13px vs 14px) or new layers.
2. Odd sizes (10, 11, 15, 22 px ...) stay literals until the restyle decides; do not add more.
3. Do not rename or move the colour tokens or their blocks: `frontend/tests/css-tokens.test.ts` parses them.
4. Square corners and no emoji still apply (`ui-square-corners`, `ui-no-emoji`).
5. Name properties in `transition`, never `transition: all`.
6. `trip-edit.css` is swapped separately.

## Ratchets

`frontend/tests/design-tokens.test.ts` counts, per stylesheet in `src/styles/`, the distinct `font-size`
literals, the distinct `z-index` literals and the `transition: all` occurrences (a value that is only
`var(...)` does not count). The limits are stored in `frontend/tests/design-tokens.json` and can only go down:
a higher count fails the test. After removing literals, lower the stored numbers with

```bash
cd frontend && UPDATE_DESIGN_TOKENS=1 npx vitest run tests/design-tokens.test.ts
```

(it never raises a number; `force` is for a new stylesheet). `CHECK_DESIGN_TOKENS_STRICT=1` also fails when a
count is below its stored limit.
