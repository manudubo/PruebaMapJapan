# Engineering process

## Why
Small, reviewable changes keep history readable and make revert cheap.

## Rule
Follow Google Engineering Practices (https://github.com/google/eng-practices) for all code written or reviewed here:
- CLs must be small and focused: one logical change per commit.
- Commit description: short imperative first line, then the WHY in the body.
- Approve when the change improves code health, not only when it is perfect.
- Review comments are prefixed: must-fix, suggestion, or nit.
- Self-review your own diff before declaring done.
- Run `npm run typecheck && npm run test:run` before committing.

## Visual verification (PRs that touch CSS or markup)
Numbers do not replace looking (`ui-layout-review.md` rule 8). Before declaring done:
- Build with the CI env (`VITE_API_URL`, `VITE_KEYCLOAK_URL`, `VITE_SPANISH_UI=true`), serve it with `vite preview` and open the real
  pages with the mocked fixtures. Never review a stale `dist/`.
- Attach before and after screenshots at 390, 768, 1280 and 1920 px, light and dark, for each page the change can affect, at scroll
  0 and after scrolling to the bottom, signed in and out where they differ. Name the page, width and theme in each caption.
- Say what you saw per picture (what is on screen, then defects), not "looks fine".
- Run `cd tests && SKIP_REAL_AUTH=1 npx playwright test ui-layout-lint controls-consistency --project=chromium` and
  `cd frontend && npm run typecheck && npm run test:run`. A failing lint is fixed in the page, not in the check.
- A change to `frontend/public/` never edits a file in place: rename it and run `npm run lock:public`.
- Answer the desktop lens (`desktop-lens.md`) next to the mobile lens.
The repo skill `docs/practices/skills/ui-review/SKILL.md` runs this procedure.

## Enforcement
Review, plus CI (`.github/workflows/ci.yml`).
