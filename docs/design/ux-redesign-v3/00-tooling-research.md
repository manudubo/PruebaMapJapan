# UX/UI v3: tooling and skills research (decision document)

Date: 2026-11-28. Author: research agent. Scope: why the v2 redesign shipped visual bugs a trained eye would have caught, which tools or skills would have caught them, and what is worth adopting. Versions were read from the npm registry on 2026-11-28; project claims come from the pages in section 5. Anything not verified is marked "unverified".

## 0. Verdict in five lines

1. The gap is not a missing framework. The repo has no layout assertions across a viewport matrix and no committed visual baseline (zero `toHaveScreenshot` uses in `tests/e2e`; existing specs check computed styles of single elements, axe runs on a few pages).
2. Adopt now, using only what is already installed: a layout-assertion helper in Playwright, a viewport/theme screenshot matrix with a committed Linux baseline, a copy-by-viewport check, and a cache-busting rule for unhashed `public/` assets.
3. Add one repo skill (`ui-review`) plus a practice file; trial two external skills only as reference material, not as installs.
4. Skip every runtime UI library (Web Awesome, Shoelace, Pico, Open Props, Lit) and every hosted visual service (Percy, Chromatic, Argos hosted).
5. Skip Storybook; build a dev-only `/styleguide` page that Playwright screenshots. Trial Lighthouse CI weekly and non-blocking; Stylelint is optional because `css-tokens.test.ts` already is the ratchet.

## 1. Bug to technique

What exists today (read from the repo): `ui-square-corners`, `ui-no-emoji`, `css-tokens` (undefined vars, hardcoded colours in some rules) Vitest tests; Playwright `ui-consistency`, `ui-visual-rules`, `editor-no-overflow`, `pages-a11y` (axe, installed with `npm i --no-save axe-core` in CI), `perf-cls*`. None compares geometry between elements or across widths, and nothing stores a picture.

| Bug the owner saw | Root cause class | Cheapest technique that catches it | Needs a human? |
|---|---|---|---|
| Map pane painting over a list on desktop | z-index / stacking (Leaflet panes use z-index 200-700 inside a context that is not isolated) | Layout assertion: for the centre point of each list row, `document.elementFromPoint` must return the row or a descendant. Also the screenshot baseline at 1280. Fix class: `isolation: isolate` on the map container (rule for the practice file) | No |
| Sticky bars hiding content | Sticky/fixed height not reserved (`scroll-padding-top`, bottom padding) | Assertion: scroll each in-page anchor and the last list item into view, then check its bounding box is not intersected by any `position: sticky/fixed` element's box. Plus `toHaveScreenshot` after scrolling to bottom | No |
| Controls of different heights; some boxed, some not, in one navbar | Group styled piecemeal | Assertion: for a declared group (`nav` children that are controls), `boundingBox().height` equal within 1 px and `border-top-width` + `background-color` class equal or explicitly allowed | No |
| Select arrows glued to the box edge | `appearance: none` without right padding / custom arrow position | Assertion on every `select`: `padding-right` >= 28 px when `appearance: none`; screenshot of a styleguide row of all form controls | No |
| Containers with different widths | Each container sets its own max-width | Assertion: all elements matching the page's container selector list share `width` (within 1 px) at each viewport. Or a rule: only `--jp-container` token may set max-width | No |
| Sections with different left edges | Different padding per section | Assertion: `boundingBox().x` of each section's first content child equal to the shell's content edge (within 1 px), run at 390/768/1280/1920 | No |
| Copy saying "phone" to desktop users | Text not conditioned on viewport | Test: at width >= 1024, visible text (`innerText` of body, Shadow DOM walked) must not match `/\b(phone|mobile|tap|swipe)\b/i` unless allow-listed; same in Spanish (`teléfono|móvil|toca`) | Partly: word list needs upkeep |
| Hero differed by window width (stale cache) | Unhashed `public/landing-photo-*` files served cache-first by `sw.js` (hypothesis, not verified: the worker's non-navigation path is `caches.match(request)` across caches) | Convention: images reachable from CSS/HTML go through Vite imports (hashed) or carry a version query; test that fetches the built `dist/` and asserts every `public/` image referenced by `srcset`/`url()` is hashed or listed. Visual baseline at 640/1280/1920 would show the hero differing, but only a "visit old build, deploy new, revisit" e2e catches the cache itself | No |

What axe would NOT have caught: all of the above except contrast and target size. Axe is still worth running in the same matrix, but it is not the missing tool.

Techniques ranked by hit rate on this list: layout assertions (5 of 8 fully), screenshot baseline (6 of 8 as a backstop, 0 of 8 as the only guard because a baseline records whatever was first approved), copy test (1), build-output cache test (1), human checklist (all, but it is the slowest and the one that already failed).

## 2. Candidate tools

Cost key: user bundle = bytes shipped to browsers (the CI gzip ceilings in `frontend/build/bundle-budget.json` apply); CI = extra minutes on the self-hosted runner (estimates are mine, not measured); fit = vanilla Web Components + Shadow DOM + `--jp-*` tokens + square corners.

### 2.1 Test and review tooling

| Tool | What it solves here | Cost | Fit | Licence / maturity (npm, 2026-11-28) | Call |
|---|---|---|---|---|---|
| Playwright `toHaveScreenshot` (already a dependency; repo pins ^1.60.0, registry latest 1.65.1) | Committed baseline, diff on any change at any width/theme | User bundle 0. CI: about 2-4 min for ~100 shots (estimate). Repo size: PNGs per width/theme/page, keep to ~60-100 files; use a pinned runner OS because baselines are named per browser and platform | Good. Needs: mocked tiles, fixed clock, `animations: 'disabled'` (default), `mask` for dynamic regions, Linux baselines produced on the CI runner image only | Apache-2.0, very active. Options confirmed on the API page: `mask`, `maxDiffPixels`, `maxDiffPixelRatio`, `stylePath` (since 1.41), `fullPage` | ADOPT |
| Custom layout-assertion helper (`tests/e2e/fixtures/layout.ts`) | Everything in the table that is geometry | Roughly one day to write, 150 lines; no dependency | Perfect; reuses `mockApi`, `mockKeycloak` fixtures | Ours | ADOPT |
| `@axe-core/playwright` / `axe-core` 4.14.1 | WCAG rules incl. contrast, target size | Dev only. Repo currently installs axe `--no-save` in CI; making it a devDependency is a small tidy | Fine; keep running it across the same matrix incl. dark | MPL-2.0 (file-level copyleft, fine for a dev tool), very active | ADOPT (tidy) |
| Lighthouse CI `@lhci/cli` 0.16.1 (lighthouse 13.6.0) | Perf/a11y/SEO/best-practice score budgets per URL | Dev only. CI: 1-2 min per URL x runs; CLS and bundle size are already enforced by `perf-cls*` and the budget test, so marginal value is low | Works against `vite preview` with a filesystem or temporary storage target; no server required for assertions (unverified for this repo) | Apache-2.0; maintained (release 2026-11-11) but README shows 144 open issues | TRIAL: weekly workflow, non-blocking, 3 URLs |
| Stylelint 18.1.0 + `stylelint-config-standard` 41.1.0 | Syntax lint, duplicate props, invalid values | Dev only; CI < 30 s | Works on `.css`; component CSS in TS template strings needs `postcss-lit`-style processing (unverified) so coverage would be partial | MIT, very active | OPTIONAL: skip until a CSS-only rule is needed |
| `stylelint-declaration-strict-value` 1.13.0 | Forces `var(--x)` for chosen properties | Same as above | Duplicates `css-tokens.test.ts` and the design-tokens ratchet already in the repo; the existing test also covers CSS inside TS and HTML | MIT, active | SKIP (extend the ratchet test instead) |
| Style Dictionary 5.8.0 | Generate token outputs per platform | Dev only; migration effort | Tokens already live as `--jp-*` with a generator for the IdP theme (per v2 notes); no new platform to target | Apache-2.0, active | SKIP |
| Storybook 10.6.9 (`@storybook/web-components-vite`, needs Vite 5+) | Component catalogue, interaction and a11y add-ons | Dev only but a large dependency tree; every component depends on app singletons (auth, i18n, API, theme) so each story needs mocks; upkeep per component | Works with Web Components; effort is the cost, not compatibility | MIT, very active | SKIP; replace with the styleguide page below |
| Histoire 1.0.0-beta.2 | Lighter catalogue | Still beta; its main support is Vue/Svelte (from memory, not verified) | Poor | MIT | SKIP |
| Ladle 5.1.1 | Lighter catalogue | React only | Out | MIT | SKIP |
| Dev-only `/styleguide.html` | One page showing every component and state (default, hover, focus, disabled, error, long text, RTL-ish long Spanish), token swatches, form controls row, navbar groups | Half a day first version; excluded from the production build so no budget impact; screenshot it in the matrix | Perfect; uses the real components and real CSS | Ours | ADOPT |
| BackstopJS 6.3.25 | Visual diff | Last release 2024-09-07; duplicates Playwright | Poor | MIT | SKIP |
| Percy (`@percy/cli` 1.33.1), Chromatic (`@chromatic-com/playwright` 1.1.0) | Hosted visual review UI | Screenshots leave the network; paid beyond free tier | Conflicts with the self-hosted-first setup | MIT clients, SaaS back end | SKIP |
| Argos (`@argos-ci/playwright` 7.10.3) | Visual review UI with PR diff | Docs say the whole platform is MIT in `argos-ci/argos`, but I found no official self-hosting guide (unverified); hosted free tier reported at 5,000 screenshots/month by a third-party catalogue | Possible later if the owner wants a diff UI | MIT, active | SKIP for now; revisit only if reviewing PNG diffs in the Playwright HTML report proves painful |
| `@web/test-runner` 1.0.1, `@open-wc/testing` 5.0.0 | Real-browser unit tests of components | Duplicates Vitest + Playwright | Redundant | MIT | SKIP |

### 2.2 CSS foundations and UI libraries (user bundle impact)

Default is skip. Evidence required: it must remove a bug class we actually have, and fit the budgets (ceilings are about 8-19 KB gzip CSS and 47-124 KB gzip JS up front per page) and the square-corner and tokens rules.

| Library | Version (date) | What it would give | Why not |
|---|---|---|---|
| Web Awesome (`@awesome.me/webawesome`) | 3.15.0 (2026-11-17), MIT core, Pro is separate and paid | Ready-made accessible components (Lit-based, themable by CSS) | Runtime weight on every page against hard ceilings; radius and every visual token would have to be overridden to match `--jp-radius: 0` and the `--jp-*` palette (radius themability not verified); the bugs seen are alignment and stacking in OUR layout, which a library does not prevent. SKIP |
| Shoelace | 2.20.1 (2025-03-11) | Same | Sunset; repo archived 2026-03-24 per the Font Awesome comparison and Shoelace docs. SKIP |
| Lit | 3.3.3 (2026-05-14), BSD-3-Clause | Reactive templates for Web Components | Rewriting components adds runtime bytes and churn and fixes none of the listed bugs. SKIP |
| Open Props | 1.7.23 (2026-01-31), MIT | CSS variable scales | We have our own token system; two systems = two sources of truth. SKIP |
| Pico CSS | 2.1.1 (2025-03-15), MIT | Classless styling | Fights our token and square-corner rules; global styles do not reach Shadow DOM. SKIP |
| Radix | React | n/a | Out. |

## 3. Claude / AI-assistant skills

How skills work (Claude Code docs, checked 2026-11-28): a project skill is `.claude/skills/<name>/SKILL.md`, committed to the repo. Frontmatter fields include `name`, `description` (the trigger; key use first), `allowed-tools`, `paths` (globs that activate it), `context: fork` with `agent` (runs it in an isolated subagent that does not see the conversation, so instructions must be self-contained), and `disable-model-invocation`. Keep SKILL.md under 500 lines; put scripts in `scripts/` and call them through `${CLAUDE_SKILL_DIR}`. Review a repo's skill frontmatter before running Claude Code in it, since `allowed-tools` grants apply even in untrusted folders.

| Candidate | What it does | Fit here | Install | Risks | Call |
|---|---|---|---|---|---|
| Anthropic `frontend-design` plugin (listed on claude.com as "Anthropic verified"; source in `anthropics/claude-plugins-official`) | Pushes distinctive visual design: grounds choices in the subject, token plan first, type scale, quality floor (responsive, focus, reduced motion), self-critique with screenshots | The repo already has a decided design (v2 "Editorial Minimal", tokens, square corners). The skill's aesthetic risk-taking is aimed at new designs and can fight a locked system. Its useful part is the "quality floor plus self-critique with screenshots" step | `/plugin install frontend-design@claude-plugins-official` (pattern from the marketplace README; I did not confirm the plugin's presence in that repo's file tree, and sources disagree on which marketplace name is canonical) | Style drift; third-party mirrors of it are unofficial | SKIP install; borrow the self-critique step into our skill |
| Vercel `web-design-guidelines` skill (`vercel-labs/agent-skills`, MIT) and the `web-interface-guidelines` repo | Reviews UI code against 100+ rules (layout alignment, forms, focus, dark mode, motion); rules are framework-agnostic with some React/Next and Vercel-brand items | Good source for a review checklist; reviews code, not rendered pixels | `npx skills add https://github.com/vercel-labs/agent-skills --skill web-design-guidelines` | Directory pages say the skill fetches its rules from a raw GitHub URL at review time, so remote text enters the agent's context unpinned (second-hand, not verified); some rules are Vercel-specific | TRIAL as reference: vendor a pruned copy of the layout/forms/dark-mode rules into our skill's `checklist.md`; do not install the live-fetching skill |
| Playwright MCP (`@playwright/mcp` 0.0.86, Apache-2.0) | Lets the agent drive a browser: accessibility snapshots, screenshots, `browser_resize` | Useful for exploration. Its own README says a CLI plus skills uses less context for coding agents. We already have Playwright and a Bash tool, and a script is reproducible where MCP sessions are not | `claude mcp add playwright npx @playwright/mcp@latest` | Version 0.0.x (no stability promise); `@latest` unpinned means behaviour changes silently; token-heavy output | SKIP for the gate; optional for ad-hoc exploration, pinned version |
| Chrome DevTools MCP (`ChromeDevTools/chrome-devtools-mcp`, Apache-2.0) | Performance traces, console, network, screenshots; plugin install via `/plugin marketplace add ChromeDevTools/chrome-devtools-mcp` | Would help diagnose the stale-cache class (network panel, service worker) | as left | Sends usage statistics by default unless `--no-usage-statistics`; needs stable Chrome | SKIP unless a cache incident recurs |
| Community accessibility-audit skills (AccessLint skills, `alirezarezvani/claude-skills a11y-audit`, others) | WCAG/axe-driven audits | Our gaps are not WCAG rules; axe already runs in e2e. Quality varies and I did not inspect any repo | `npx skills add ...` per listing | Unvetted third-party instructions | SKIP |
| Built-in browser / computer-use style skills visible in this session (`anthropic-skills:built-in-browser`, `chrome-browser`, `computer-use`) | Browser control for the agent | I did not read them; do not rely on them in CI or for reproducibility | n/a | n/a | Unverified; not a gate |
| Independent reviewer subagent (`.claude/agents/ui-reviewer.md` or a skill with `context: fork`) | A fresh context looks only at the screenshots and the checklist, with no knowledge of what the author intended | This is the closest thing to "a more specialised eye": the author agent is biased toward its own intent. Cheap to add | In-repo files | Still an LLM judging pixels: it misses 1-2 px misalignments, which is why the numeric assertions come first | ADOPT as the second stage of the skill |

Honest limit: no skill substitutes for measurement. Models read screenshots well for gross problems (overlap, clipping, missing content) and poorly for 1-3 px edge or height differences. Hence the order: numbers first (assertions), baseline second (diff), model review third (fresh eyes, checklist), owner last.

### Proposed repo skill: `ui-review`

Trigger: any change to `frontend/src/**/*.css`, `frontend/src/components/**`, root `*.html` pages, or the user asks to review, polish, "check the UI", or declare a UI change done. Steps: build with the CI env vars, run the layout assertions and screenshot matrix, look at every image at all four widths in both themes, run the checklist, hand the images to the reviewer subagent, report findings as must-fix / suggestion / nit with image paths. Draft in the appendix.

## 4. Recommended adoption plan (ordered)

Sized so one person can finish it in about a week. CI minutes are estimates for the self-hosted runner and are not measured.

| # | Step | Effort | CI cost | Notes |
|---|---|---|---|---|
| 1 | `tests/e2e/fixtures/layout.ts` with: `noOverlap`, `elementFromPointIs`, `sameEdge(x)`, `sameSize(width/height)`, `groupUniform(border, height)`, `notCoveredBySticky`, `noHorizontalScroll`, `selectArrowRoom`. A spec `ui-layout-matrix.spec.ts` applying them to the main pages at 390, 768, 1280, 1920 (light and dark) | 1-2 days | +1-2 min, chromium project | Highest value. Each helper maps to a row in section 1 |
| 2 | Copy-by-viewport test (EN and ES word lists, Shadow DOM walked) | 2 hours | seconds | Also add a Vitest check that no catalog string says "phone" without a viewport variant |
| 3 | `/styleguide.html` (dev only, not in `dist/` and not in the bundle budget) listing every component and state, token swatches, a form-controls row, one navbar per variant | 0.5-1 day | none by itself | Gives the screenshot step something dense and stable |
| 4 | `toHaveScreenshot` matrix: styleguide + 5-6 key pages x 390/1280 x light/dark first (about 24-48 images), `mask` for map tiles (mock tiles instead), `maxDiffPixelRatio` small, baselines generated only on the CI runner image and committed; update by a manual workflow | 1 day | +2-4 min | Decide Git LFS vs plain files for PNGs. Widen to 768/1920 after a month of stability |
| 5 | Cache rule: images referenced from HTML/CSS go through Vite (hashed names) or a versioned URL; test on `dist/` that no `landing-photo-*`-style unhashed asset is referenced; an e2e "previous build then new build" check for the hero. First confirm the hypothesis in section 1 | 0.5-1 day | +30 s | Fixes a class, not one image |
| 6 | Practice file `docs/practices/ui-layout-review.md` (rules in the box below), index row in `docs/practices/README.md`, and `AGENTS.md` line; extend the mobile lens with an eighth question "Desktop lens: 1280/1920 checked, no phone-only copy" | 2 hours | none | Binding rules per `docs/practices/README.md` procedure |
| 7 | `.claude/skills/ui-review/` (appendix) plus a `ui-reviewer` subagent | 3 hours | none | After 1-4 exist, otherwise the skill has nothing to run |
| 8 | Make axe a devDependency and run it across the same matrix incl. dark | 2 hours | +1 min | Tidy, removes the `--no-save` trick |
| 9 | Trial: Lighthouse CI weekly, non-blocking, 3 URLs | 2 hours | about 5 min/week | Promote to a gate only if it finds something the other checks missed in a month |
| 10 | Playwright 1.60 to 1.65.1 | 1 hour | none | Do before step 4 so baselines are born on the version we keep; baselines break on browser upgrades |

Skip list: Storybook, Histoire, Ladle, BackstopJS, Percy, Chromatic, hosted Argos, Style Dictionary, stylelint-declaration-strict-value, Web Awesome, Shoelace, Lit, Open Props, Pico, community a11y skills, Playwright MCP and Chrome DevTools MCP as gates.

Rules for the practice file (each is derived from a bug above):
- Containers: one shell token for max-width and one for the content left edge; sections inherit it, never set their own.
- Stacking: the map container gets `isolation: isolate`; no z-index above the documented scale in `core.css`.
- Sticky: every sticky or fixed bar publishes its height as a token and the page sets matching `scroll-padding` and bottom padding.
- Control groups: controls in one bar share height token, border treatment and radius 0; a group is declared in the styleguide.
- Selects: custom or reset selects carry arrow room (`padding-right` token).
- Copy: no device words in strings visible at wide widths; use neutral wording ("tap or click") or a viewport variant.
- Assets: nothing referenced from HTML/CSS lives unhashed in `public/` unless listed with a reason.
- Review: before "done" on UI, the matrix and styleguide screenshots at 390/768/1280/1920 light and dark have been looked at, by the author and by the reviewer subagent.

## 5. Sources (checked 2026-11-28)

- Playwright visual comparisons: https://playwright.dev/docs/test-snapshots ; assertion options: https://playwright.dev/docs/api/class-pageassertions
- Claude Code skills: https://code.claude.com/docs/en/skills
- Playwright MCP: https://github.com/microsoft/playwright-mcp ; npm @playwright/mcp 0.0.86
- Chrome DevTools MCP: https://github.com/ChromeDevTools/chrome-devtools-mcp
- Anthropic plugins: https://github.com/anthropics/claude-plugins-official ; https://github.com/anthropics/claude-code/tree/main/plugins ; listing https://claude.com/marketplace/plugins/frontend-design ; raw SKILL.md at https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/frontend-design/skills/frontend-design/SKILL.md
- Vercel: https://github.com/vercel-labs/agent-skills ; https://github.com/vercel-labs/web-interface-guidelines
- Community a11y skills (not inspected): https://github.com/AccessLint/skills ; directory results via skills.sh
- Stylelint-strict-value: https://github.com/AndyOGo/stylelint-declaration-strict-value ; Lighthouse CI: https://github.com/GoogleChrome/lighthouse-ci
- Storybook web components + Vite: https://storybook.js.org/docs/get-started/frameworks/web-components-vite
- Web Awesome: https://github.com/shoelace-style/webawesome ; Shoelace sunset: https://blog.fontawesome.com/how-does-web-awesome-stack-up-against-shoelace/ and https://shoelace.style
- Argos: https://github.com/argos-ci/argos ; https://argos-ci.com/docs
- Versions and licences: npm registry (https://registry.npmjs.org/<package>) for every package named in section 2, read 2026-11-28
- Repo files read: `AGENTS.md`, `CLAUDE.md`, `docs/practices/*.md`, `docs/design/UX-AUDIT-CONSULTORIA.md`, `docs/design/ux-redesign-v2/README.md`, `tests/playwright.config.ts`, `frontend/public/sw.js`, `frontend/build/bundle-budget.json`

Not verified: Lighthouse CI against this repo; Stylelint on CSS inside TS templates; Web Awesome radius theming; Vercel skill's runtime fetch (second-hand); the stale-cache root cause (hypothesis); Lit gzip size (not claimed); all CI timings (estimates).

## Appendix: draft `.claude/skills/ui-review/SKILL.md`

```markdown
---
name: ui-review
description: Review a UI change visually and geometrically before calling it done. Use after editing CSS, components or HTML pages, or when asked to check, polish or review the UI. Builds the app, screenshots real pages at 390/768/1280/1920 in light and dark, runs the layout assertions, and applies the project checklist.
allowed-tools: Bash(npm run build) Bash(npm run typecheck) Bash(npx playwright *) Bash(${CLAUDE_SKILL_DIR}/scripts/*) Read
paths:
  - "frontend/src/**/*.css"
  - "frontend/src/components/**"
  - "frontend/*.html"
---

Read docs/practices/ui-standards.md, mobile-lens.md and ui-layout-review.md first.

1. Build: `npm run typecheck`, then build with the CI env (VITE_API_URL, VITE_KEYCLOAK_URL). Never review a stale dist.
2. Serve the build with `vite preview` and open real pages with the mock fixtures (tests/e2e/fixtures: mockApi, mockKeycloak*, mockTripView). Review these: index, a city page, dashboard (with trips and with none), editor, profile, /styleguide.
3. Capture: `cd tests && npx playwright test ui-layout-matrix ui-screenshots --project=chromium`. This runs the layout assertions (overlap, stacking via elementFromPoint, shared left edge, equal widths and heights in control groups, select arrow room, sticky coverage, no horizontal scroll, copy-by-viewport) and writes screenshots at 390, 768, 1280, 1920, light and dark.
4. Look at EVERY image (Read tool), one width at a time, and write down for each: what is on screen, then defects. Do not summarise across widths.
5. Checklist per image:
   - Anything painted over something else (map, sticky bars, sheets, toasts)? Anything cut off or hidden under a bar?
   - Controls in one row: same height, same border treatment, same baseline; arrows and icons have room.
   - Containers: same width and same left edge across sections.
   - Copy: no phone words at 768+ ; no desktop words at 390 ; Spanish strings fit.
   - Square corners, no emoji, tokens only, state not by colour alone.
   - Dark mode: contrast, borders visible, images not washed out.
   - Mobile lens: thumb zone, 44 px targets, nothing repeated on screen.
   - Hero and images identical at a given width in a fresh browser context and after a second load.
6. Independent pass: launch the ui-reviewer subagent with ONLY the screenshot paths and the checklist (it must not see the author's intent) and merge its findings.
7. Report: must-fix / suggestion / nit, each with page, width, theme and image path. If the assertions fail, fix code, not the assertion. Update a baseline only with the owner's approval of the picture.
```
