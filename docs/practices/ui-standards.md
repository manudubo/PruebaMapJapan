# UI standards

## Why
Owner design rules; they must hold on every surface (web app, Leaflet controls, Keycloak theme, e-mails).

## Rule
- Square corners everywhere: `--jp-radius: 0`, never a non-zero `border-radius`.
- No emojis: use inline SVG icons (24 viewBox, `stroke="currentColor"`) or words.
- Never convey state by glyph or colour alone.
- A status line says the truth in words (Saving, Saved, Not saved, Offline), with the time of the last save as tooltip and description. It is one polite live region that holds only its own text: a hint or an undo bar is never a status region wrapping buttons, so screen readers never read them together (V4-04).
- A control that creates a record (Add transport) makes a draft: nothing is sent until it has content; Cancel, Done with nothing typed and leaving the form drop it without a request (V4-04).
- A floating control (the Plan | Map switch) shows only on the views it controls and the page reserves room for it (V4-04).
- Skeletons are static and square: a grey block that holds the room of what replaces it, no pulse, no shimmer, no glyph. They live in the HTML where the page needs them at the first paint (dashboard, trip view).

## Enforcement
`frontend/tests/ui-square-corners.test.ts`, `frontend/tests/ui-no-emoji.test.ts`, `frontend/tests/dashboard-skeleton.test.ts` (static and square skeletons, placeholders in the HTML), `tests/e2e/perf-cls-signed-in.spec.ts` (layout shift budget), `frontend/tests/trip-edit-live-regions.test.ts` (status words and separate live regions), `frontend/tests/trip-edit-transits.test.ts` (drafts), `tests/e2e/mobile-editor-ia.spec.ts` (switch scope).
