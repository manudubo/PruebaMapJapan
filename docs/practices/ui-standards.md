# UI standards

## Why
Owner design rules; they must hold on every surface (web app, Leaflet controls, Keycloak theme, e-mails).

## Rule
- Square corners everywhere: `--jp-radius: 0`, never a non-zero `border-radius`.
- No emojis: use inline SVG icons (24 viewBox, `stroke="currentColor"`) or words.
- Never convey state by glyph or colour alone.

## Enforcement
`frontend/tests/ui-square-corners.test.ts`, `frontend/tests/ui-no-emoji.test.ts`.
