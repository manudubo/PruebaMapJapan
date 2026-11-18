# UI standards

## Why
Owner design rules; they must hold on every surface (web app, Leaflet controls, Keycloak theme, e-mails).

## Rule
- Square corners everywhere: `--jp-radius: 0`, never a non-zero `border-radius`.
- No emojis: use inline SVG icons (24 viewBox, `stroke="currentColor"`) or words.
- Never convey state by glyph or colour alone.
- Skeletons are static and square: a grey block that holds the room of what replaces it, no pulse, no shimmer, no glyph. They live in the HTML where the page needs them at the first paint (dashboard, trip view).

## Enforcement
`frontend/tests/ui-square-corners.test.ts`, `frontend/tests/ui-no-emoji.test.ts`, `frontend/tests/dashboard-skeleton.test.ts` (static and square skeletons, placeholders in the HTML), `tests/e2e/perf-cls-signed-in.spec.ts` (layout shift budget).
