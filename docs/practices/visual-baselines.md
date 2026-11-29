# Styleguide and visual baselines

## Why
The numeric layout lint (`ui-layout-lint`) catches geometry, not looks: a wrong colour, a lost border or a changed icon passes it.
Two cheap additions close most of that gap: one page that shows every control (so a change to `.btn`, a select or the dialog shell
is visible in one place), and picture comparison of that page and six key screens. Pictures are the most environment-sensitive
check there is, so they are opt-in, never part of a pull request, and their baselines are made on the CI runner only.
Research and ordering: `docs/design/ux-redesign-v3/00-tooling-research.md`, section 4.

## Rule
1. **The styleguide** is `frontend/dev/styleguide.html` + `frontend/dev/styleguide.ts`. It renders every control kind and state of
   `controls.md` (nav bar, buttons, text link and button, icon button, multi-line actions, input, textarea, select, switches,
   dialog and sheet shells, trip card, banners, toasts, empty, error and skeleton states, chips) with the real components and the
   real stylesheets, in whatever theme and language the browser has. A new control kind or state is added to this page in the same
   change that adds it to the product.
2. **It is not part of the product.** It is built only with `VITE_STYLEGUIDE=1` (`vite.config.ts`), into `dist/dev/styleguide.html`.
   It sits in a folder of its own so the tests that list the product pages (`frontend/*.html`: head contract, i18n ratchet, CSP,
   speculation rules, fonts, brand) never see it; it is not linked, not in the manifest, not in the service worker's lists, and
   `noindex`. The normal build, the deploy builds and the bundle budget never contain it (a flagged build changes the shared chunk
   split slightly, so the budget is measured on the normal build only). Dates on it are fixed, never today's.
3. **Checks on it.** `tests/e2e/styleguide.spec.ts` opens it at 390, 768, 1280 and 1920 px, light and dark, plus Spanish at 390 and
   1280, and runs the shared assertions from `tests/e2e/fixtures/layoutAssertions.ts` (edges, control groups, selects, overflow,
   clipped labels, sticky overlap), checks of its own (every control kind present, one button height, equal widths of the
   multi-line actions, square corners, dialogs inside the viewport) and axe. CI runs it in the `e2e` job after the main suite, with
   a second, flagged build; locally:
   `cd frontend && VITE_STYLEGUIDE=1 <CI build env> npx vite build && npx vite preview --port 5173 --strictPort`, then
   `cd tests && SKIP_REAL_AUTH=1 npx playwright test styleguide --project=chromium`. On a build without the page the specs are `fixme`
   with the reason.
4. **Picture snapshots** are `tests/e2e/visual.spec.ts`: the styleguide plus landing, dashboard (banner and cards), trip city page,
   profile, editor route view and the create-trip dialog, at 390 and 1280 px, light and dark (28 pictures). They run only in the
   Playwright project `visual`, which exists only with `VISUAL=1`; no pull-request job names it. Tolerance, animations off, caret
   hidden and the stylesheet that hides live content (map tiles, countdown, dates that depend on today) are in
   `playwright.config.ts` (`expect.toHaveScreenshot`) and `tests/e2e/fixtures/visual.css`.
5. **Never commit baselines made on a developer machine.** Fonts and anti-aliasing differ per host, so such pictures fail on the
   runner. A picture without a baseline is `fixme` with the reason (not skipped, not failed).

## Procedure: make or refresh the baselines
1. GitHub, Actions, **Visual baselines**, Run workflow, mode **update**. It runs on the repo's heavy runner (`vars.RUNNER`), builds
   with the styleguide page, writes every picture and uploads them as the artifact `visual-baselines` (about 2 minutes of tests).
2. Download the artifact and unzip it into `tests/e2e/visual.spec.ts-snapshots/` (files named `<screen>-<width>-<theme>-visual-linux.png`).
3. **Look at the pictures** (they are what a person sees; a wrong baseline locks a bug in). Commit them in their own commit: the
   message says why they changed (which UI change) so a reviewer can tell an intended change from a regression.
4. Check: dispatch the workflow again with mode **compare**; it must report all pictures as passed. The diff report (`visual-report`
   artifact: expected, actual and diff images per failing picture) is the same artifact a later failing run produces.
5. Making comparison blocking is the owner's decision, to be taken after a few weeks of green compare runs: it would add a job to
   `ci.yml` running `VISUAL=1 npx playwright test --project=visual --retries=0` after the `e2e` suite, with `tests/e2e/visual.spec.ts-snapshots/`
   committed. Do not do this before that decision. Cost: about 25 s of tests on the runner, plus the build.

A UI change that is meant to alter a picture refreshes the affected baselines in the same pull request: dispatch **update** from the
branch, download, commit.

## Playwright upgrade procedure (not done: see the recommendation)
Browser builds change with the Playwright version, and so does every picture. Baselines are therefore taken on the version the repo
keeps, and the version moves first, in its own pull request, before any baseline refresh.

Facts that block it today (checked 2026-11-29):
- `.github/dependabot.yml` ignores `@playwright/test >= 1.61.0`: with 1.64.1 `tests/e2e/idp-passkey-last.spec.ts` (Chromium virtual
  authenticator) failed 3 of 3 times on the CI host and 1.60.0 passed 3 of 3 (`docs/SELF-HOSTED-RUNNER.md`, "Playwright 1.64").
  The cause (Playwright's CDP handling or the Chromium it ships) is not established; 1.65.1 was never tried here.
- The self-hosted host runs Ubuntu 26.04, which Playwright 1.60 does not support: the kit sets `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64`
  (so every job downloads the 24.04 builds into the runner user's default cache, `~/.cache/ms-playwright`; there is no `PLAYWRIGHT_BROWSERS_PATH`),
  `playwright-deps.sh` resolves the libraries for `PLAYWRIGHT_VERSION` (default 1.60.0), and `webkit-compat-libs.sh` supplies ICU 74 and
  libxml2.so.2 for WebKit. A newer Playwright can need other libraries or a newer override.
- The versions are pinned in four places: root `package.json`, `tests/package.json` (both `^1.60.0`, resolved by the lockfiles),
  `deploy/selfhost/runner/playwright-deps.sh` (`PLAYWRIGHT_VERSION`) and the dependabot ignore rule.

Procedure, when the owner decides to try 1.65.1 (one pull request, draft, nothing else in it):
1. On the server, as the runner user: `cd tests && npm i -D @playwright/test@1.65.1` and the same in the repo root (both lockfiles change);
   then `npx playwright install chromium webkit` (downloads the new builds next to the old ones; the old ones stay in the cache, which is the rollback).
2. Set `PLAYWRIGHT_VERSION=1.65.1` default in `deploy/selfhost/runner/playwright-deps.sh` (and its test), run `DRY_RUN`/`--print` first, then
   the kit's installer for the libraries; re-run `webkit-compat-libs.sh` if WebKit reports missing libraries.
3. Run `tests/e2e/idp-passkey-last.spec.ts` three times under the CI conditions (`systemd-run --scope -p MemoryMax=3G -p CPUQuota=400%`);
   it must pass 3 of 3. If not, stop: roll back (step 6).
4. Dispatch **CI** (all browser jobs run on a manual dispatch) and watch: `e2e` (chromium), `e2e-mobile`, `e2e-webkit` (WebKit builds change most),
   `idp-flow`, `e2e-selfhost` and `accessibility` (Lighthouse uses the Playwright Chromium, so its scores can shift).
5. Only when all are green: remove the ignore rule in `.github/dependabot.yml` and the assertion about it in `frontend/tests/workflows.test.ts`
   (state the evidence in the commit), then dispatch **Visual baselines** in update mode and commit new baselines in a following pull request.
6. Rollback: revert the pull request (package.json, lockfiles, `playwright-deps.sh`); the runner reinstalls 1.60.0 builds with
   `npx playwright install` (cached builds are reused).

## Lighthouse (already wired; not moved)
Lighthouse already runs in `security.yml`, job `accessibility`, on every pull request that touches the UI: `@lhci/cli@0.14.0` against
`index.html` and `tokyo.html` of the production build, accessibility asserted at 0.95 and performance at 0.6, then
`scripts/ci/lhci-summary.mjs` prints the scores in the job summary (about 30 s). A run seen on 2026-11-29 printed
index 92/100 and tokyo 80/97 (performance/accessibility). The line `lhci-summary: no lhr-*.json in .lighthouseci` is not a wiring
bug: the summary step has `if: always()`, so it prints that when an earlier step of the job failed or was cancelled before Lighthouse
collected anything. It was left as is: a weekly copy would repeat the same two pages. The dashboard and the trip page need a
signed-in session with mocked APIs, which Lighthouse cannot do without scripting a browser (puppeteer or a second Chromium driver, a
new dev dependency); until the owner wants that, the layout lint, the styleguide and axe cover those pages.

## Review checklist
- [ ] A new control kind or state is on the styleguide page and `EXPECTED` in `styleguide.spec.ts` lists its selector.
- [ ] The styleguide still builds only with `VITE_STYLEGUIDE=1` and nothing in the product links to it.
- [ ] No baseline picture was made on a developer machine; refreshed baselines come from the workflow artifact and were looked at.

## Enforcement
`tests/e2e/styleguide.spec.ts` (CI `e2e` job), `tests/e2e/visual.spec.ts` (manual workflow `.github/workflows/visual-baselines.yml`),
`frontend/tests/workflows.test.ts` and `workflows-runner.test.ts` (the workflow's runner, pins and permissions),
`frontend/tests/e2e-hygiene.test.ts` (no sleeps or silent skips in the specs).
