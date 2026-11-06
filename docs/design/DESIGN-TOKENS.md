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

Layers sit above Leaflet's own panes (400) and controls. `--jp-z-nav` is the sticky site nav: above Leaflet's controls (1000) so the open search results are not painted over by the map, below dialogs (`--jp-z-overlay`).
`--jp-z-popover` is also used by the hotel button and the tile notice, which float over the map.

## Planned scales (not defined yet)

The shared stylesheet has a gzip budget (`frontend/build/bundle-budget.json`) and an unused custom property
still costs bytes, so these are added in the change that first uses them, with exactly these values:

- Spacing `--jp-space-1..8`: 4, 8, 12, 16, 20, 24, 32, 40 px.
- Motion `--jp-dur-slow` 320ms (the other three motion tokens are defined, see above). The blanket
  `prefers-reduced-motion` rule in `main.css` forces `transition-duration` and `animation-duration` to 0.01ms
  with `!important`; motion rules also sit inside `@media (prefers-reduced-motion: no-preference)`, animate only
  `opacity` and `translate`/`transform`, and use `modules/motion.ts` for View Transitions.
- `--jp-measure: 68ch` for reading width.
- Layers `--jp-z-sticky` 10, `--jp-z-map-controls` 400.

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
