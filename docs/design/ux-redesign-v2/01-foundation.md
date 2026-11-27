# 01 Foundation (visual tokens)

Editorial Minimal skin, token layer only. No component was restyled.

## What changed
- `frontend/src/styles/core.css` `:root` and `[data-theme="dark"]`: warm paper neutrals (bg `#f6f3ee`, surface `#fffdf9`, ink `#14110f`),
  one accent, deep indigo `#234a8f` (dark: `#8fabe8` for text and outlines, `#2f5bb0` as the fill behind white text), dark
  near-black `#121214` with surfaces `#1a1a1e` / `#232328`. `--jp-radius: 0` and the 8 marker colours with their `-fg` pairs are untouched.
- Display face: Instrument Serif regular, self-hosted (`frontend/src/assets/fonts/instrument-serif/`, latin, OFL.txt), `--jp-font-display`,
  `--jp-text-display` (`clamp(44px, 9vw, 88px)`), `.jp-tabular` (tabular-nums). Font copied from the devDependency
  `@fontsource/instrument-serif` (no runtime import).
- IdP in sync: `config/design-tokens.json` edited, `node scripts/gen-idp-tokens.mjs --write` run, regenerated files committed
  (login, account, email template, `config/email-theme.json`, `theme.properties` asset version).
- `docs/design/DESIGN-TOKENS.md`: new values, contrast table, decision record (indigo, not vermilion: red is the danger colour).

## Contrast (WCAG, computed)
Light: ink 17.0, secondary 7.9, tertiary 5.7 on bg; accent 7.8 on bg; white on solid accent 8.6 (hover 10.9).
Dark: text 16.5, secondary 8.4 on bg, tertiary 5.8 on raised; accent text 8.2-8.4; white on solid `#2f5bb0` 6.5 (hover 7.3).
Guarded by `ui-contrast-tokens`, `ui-marker-contrast`, `idp-tokens`, `email-contrast`, `css-tokens`, `design-tokens` (all green).

## Mobile lens
1. Journey and cost: n/a, no journey changes (token values only); no extra taps or screens.
2. Thumb zone and keyboard: n/a, no control moved or added.
3. States: n/a, no state UI touched; tokens keep error (danger) and success text at AA, and state is never colour only.
4. Alternatives and reflow: n/a for gestures; display size is fluid (`clamp`), 44 px targets unchanged; body text stays 16 px.
5. User data: n/a, none touched.
6. Nothing repeated on screen: n/a, no layout change.
7. Coverage row: not edited (the integrator consolidates `COVERAGE.md`).

## Evidence
- `cd frontend && npx tsc --noEmit && npx vitest run`: 272 files passed, 7770 tests passed (3 skipped; with a `dist` present the bundle-budget tests run).
- `BUNDLE_BUDGET_REQUIRE=1 npx vitest run tests/bundle-budget.test.ts` green on a `CSP_ALLOW_MISSING_ORIGINS=true` build.
- Screenshots (390x844, light): `docs/design/ux-redesign-v2/foundation/landing-light.png`, `city-kyoto-light.png`.

## Could not do / deviations
- Shared stylesheet gzip budget: the first version (latin + latin-ext face, size-adjust fallback face, `--jp-text-4xl`, `.jp-display`,
  space 5/8) exceeded tokyo, profile and recover up-front CSS by 60-120 B. The budget was not raised; instead the foundation ships
  Instrument Serif latin only, no size-adjust fallback face (stack `'Instrument Serif', Georgia, serif`), no `--jp-text-4xl`, no
  `.jp-display`, no `--jp-space-5/8/9..11`, and `--jp-accent-border` is one `color-mix` of the accent for both themes.
  Consequences: a macron in a display heading falls back to Georgia; a font swap on a big heading can shift layout slightly. Restoring
  them needs a budget decision (about +140 B gzip on the shared CSS).
- No global `h1` rule exists in `core.css`, so the display face was not applied to a base `h1`; owners of landing/city/dashboard
  apply `font-family: var(--jp-font-display); font-weight: 400` to their headings.
- Dark `--jp-info-text` override removed (it now equals `--jp-accent-text`).
- `docs/design/UX-AUDIT-CONSULTORIA.md` is not in this worktree; the brief was followed without it.
- Logged-in pages were not screenshotted (no backend).
