# Fewer documents, fewer session checks (trip page <-> editor first)

**Status: proposal for the owner. Nothing here is implemented or authorised.** It narrows option B of
`SESSION-ARCHITECTURE-DECISION.md` ("SPA for the authenticated area") to the smallest step that removes
real session checks, and leaves the later steps as gates. Date: 2026-11-30.

## 1. Problem

Tokens live only in the memory of each document (`frontend/src/auth/keycloak.ts`). Every full navigation
between app pages is a new document, so it pays `initKeycloak()` again: a hidden `check-sso` iframe plus a
token POST, or in Safari/Brave/Firefox-strict a top-level `prompt=none` round trip. The owner wants fewer of
those checks without changing what the person sees.

## 2. What the code says today

| Fact | Where | Consequence |
|---|---|---|
| Authenticated documents: `dashboard`, `trip`, `trip-edit`, `profile`, `recover` | `vite.config.ts`, `BOOT_GUARD_PAGES` | Each hop between them is one check |
| Every link to the editor is a plain `<a href="trip-edit.html?tripId=N">` | `tripCards.ts:167`, `tripDetail.ts:690,1611`, `dashboard.ts:211`, `tripCover.ts:117`, `changeQueue/tools.ts:126`, `aiPlanner.ts:1541`; `dashboard.ts:547` uses `location.href` after creating a trip | One place to intercept; all targets already known |
| The editor already exports `mountEditor({trip})` and bootstraps from `trip-edit.ts` (140 lines) | `pages/trip-edit.ts`, `pages/trip-edit/app.ts:91` | The editor is already a mountable unit |
| Neither page has a teardown: both add `window` listeners (`popstate`, `online`, `offline`, `beforeunload`, `pagehide`, `visibilitychange`, `keydown`) and never remove them | `app.ts:581-594`, `tripDetail.ts:1749,1758` | **Main engineering cost**: two pages cannot share one document until each can be paused or disposed |
| Editor routes with the URL hash (`#trip`, `#route`, `#city/<id>/<date>`, `#share`, `#budget`) and pushes sheet states into `history.state` | `trip-edit/nav.ts`, `ui/mapSheet.ts:176` | Hash is owned by the editor; the trip page owns query and `pushState` (`tripDetail.ts:1239`): they must not both listen at once |
| Different CSS sets: trip = `trip-view/trip-city/trip-save/today-now/print`; editor = `trip-edit*.css` (26 KB budget) with selectors such as `body:has(#te-snackbar...)` and `.te-container {max-width:1440px}` | `tripDetail.ts:22-30`, `trip-edit.ts:7-11`, `trip-edit.css:168` | Loading both sheets in one document risks leakage: the visual-regression risk of this plan |
| Bundle budgets: trip 135 000 B JS, editor 169 445 B JS + 26 004 B CSS | `build/bundle-budget.json` | Bundling the editor into trip would raise the trip page by about 125% and break the budget: it must load lazily |
| `trip.html` also serves **public, anonymous** views (`?slug=`, no auth) | `tripDetail.ts:1766` | The editor chunk must never load or require auth on that path |
| `trip-edit.html` is a registered redirect page (Keycloak, terraform, `LOGIN_REDIRECT_PAGES`), precached by the SW, checked by selfhost smoke/deploy scripts, and used by 45+ test files via `page.goto('trip-edit.html?...')` | `terraform/keycloak/main.tf:45`, `public/sw.js:22`, `deploy/selfhost/scripts/*`, `tests/e2e/*` | **Deleting the page is the expensive part, not merging the code.** Keeping the URL avoids all of it |

## 3. Options

### O1. Delete `trip-edit.html`; the editor becomes a mode of `trip.html`
Single document, URL `trip.html?tripId=N&edit=1`. Rejected as a first step: rewrites the redirect-page
contract (terraform, `LOGIN_REDIRECT_PAGES`, SW, smoke and deploy scripts, 45+ specs), collides the hash
ownership, and every deep link and installed PWA hits a changed URL.

### O2. In-document handoff, both URLs stay (recommended)
`trip-edit.html` and `trip.html` remain real, registered entry points (reload, new tab, shared link,
redirect from Keycloak all work exactly as today). In addition, when the person is **already signed in** in a
loaded document and follows an in-app link to the other page, a small client router loads the other view
into the *same document*, updates the URL with `history.pushState` to the very URL the link had, and keeps
the live Keycloak instance. No new document means no new check.
- Visuals: the same markup and CSS as the entry page, mounted into `#main-content`; nothing new to design.
- Contract: unchanged (same URLs, same registered redirect pages, same terraform). Rollback = remove the
  interceptor; the links still work as plain links.
- Cost: teardown/pause for both views (section 2), CSS isolation, lazy chunk. About 1 to 2 weeks.

### O3. Full SPA shell (option B)
Everything in section 3 O2, extended to `dashboard`, `profile`, `recover`. This is the natural phase 3 of O2,
not a separate rewrite, because O2 builds the router, the mount/teardown contract and the CSS loading rules.

## 4. Recommended plan (O2, gated)

Each phase is its own small CL (`docs/practices/engineering-process.md`), behind a build flag until the gate
passes, with the rule "no flag, no interceptor: links behave as today".

**Phase 0, measure (0.5 day, no code).** Use `?debug=session` (`auth/sessionTiming.ts`) on iPhone Safari,
Brave and desktop Chrome; record median and p90 of the check on `trip -> trip-edit` hops.
*Gate:* median above 700 ms (`SESSION_CHECK_THRESHOLD_MS`) on a device that matters, or the owner wants it
regardless. Otherwise stop here; the gain is small.

**Phase 1, make the two views mountable (3 to 4 days).**
1. `mountEditor` returns `dispose()`: removes every `window`/`document` listener it added (`popstate`,
   `online`, `offline`, `beforeunload`, `pagehide`, `visibilitychange`, `keydown`), the history sheet state
   and its DOM. Unit test: add/remove listener counts equal after mount + dispose, twice in a row.
2. Trip page gets `teardown()` (destroy only, see "Correction" below): its `popstate`/`online`/`theme-changed`
   listeners, timers, both Leaflet maps, the countdown, weather, feed, today card, change queue, docs and offline-panel
   mounts are all stopped, and its DOM is removed.
3. No behaviour change yet: entry points call the same functions as before.

**Phase 2, the handoff (3 to 4 days).**
1. New `src/modules/appRouter.ts` (small): intercepts same-origin clicks on `a[href]` that resolve to
   `trip.html` or `trip-edit.html` (owner views only: never `?slug=`), only when
   `getAuthStatus() === 'authenticated'`, no modifier key, no `target`; everything else falls through to a
   normal navigation. Programmatic `location.href` callers (`dashboard.ts:547`) call `router.go(url)`.
2. `trip -> editor`: dynamic `import()` of the editor chunk and its CSS, `getTrip` result already in memory
   is passed to `mountEditor`, trip page `teardown()` and its container swapped for the editor's, `pushState(url)`.
3. `editor -> trip`: first version is a plain navigation (one check). Only when the trip page is re-mountable (Phase 3)
   does the router `dispose()` the editor and mount a fresh trip page from a pristine copy of its markup, refetching
   the trip. Back/Forward use the same two paths. `beforeunload` guard is replaced
   inside the document by the same unsynced/offline check on the handoff (ask, or flush then go).
4. Failure always falls back to a plain navigation (`location.assign(url)`): chunk 404 after a deploy,
   mount error, anonymous status. The person never lands on a dead state.
5. Editor CSS is loaded as a `<link>` added and removed with the view; selectors that look at `body`
   (`body:has(#te-snackbar...)`) are scoped to `.te` or the body gets a `data-view` attribute set by the router.

**Phase 3, decide.** Measure again. If worthwhile, add `dashboard` (largest source of hops) with the same
contract; then `profile`. Only then consider retiring entry pages (O1), one by one, with the terraform and
SW changes of `SESSION-ARCHITECTURE-DECISION.md` section 6.

### Phase 0 procedure (owner, about 10 minutes per device)
The instrument already exists (`auth/sessionTiming.ts`); nothing needs deploying.
1. On the device, open `<app>/dashboard.html?debug=session` signed in (the flag stays for that tab; `?debug=off` clears it).
2. Do the real hops, 5 times each: dashboard -> trip card -> Edit -> back to the trip -> back to My trips. Use a normal tab, not a private one, and repeat once in a private tab on iOS Safari.
3. Read the result in the same tab: `__sessionCheckSummary()` (median, p90, max, count over 700 ms, non-answers). On iOS without a console, Safari Web Inspector from a Mac works; the records also stay in `sessionStorage` under `travelmap.debug.session.timings`.
4. Devices that matter: iPhone Safari, one Chromium browser on Android or desktop, and Brave or Firefox strict if you use them.
5. Decision: median over 700 ms on any device you care about, or any visible "Checking session" notice during the hops, means go to Phase 1. Otherwise stop: the gain would be small.

### Phase 0 result (2026-11-30, owner's Mac, Chrome, signed in, public host, trip page and dashboard hops)
`__sessionCheckSummary()`: `answered 5, median 2612 ms, p90 2899 ms, max 2899 ms, over 700 ms: 5 of 5, other 0`.
That is 3.7 times the threshold on every hop, so the gate is passed: go to Phase 1. (An anonymous run from a
cloud container against the same host gave a median of 1781 ms, over 700 ms as well; it is not used for the decision.)
The console of that session also showed two Keycloak iframes, `/auth/realms/japan-t...ookies/step1.html` and `step2.html` (the
name is cut off in the screenshot; it looks like keycloak-js's third-party-cookie check), loading next to `silent-check-sso.html` on each page. Not investigated yet: worth a look in
Phase 2, because each extra iframe is a round trip inside the number above and the handoff removes all of them anyway.

### Correction (2026-12-01): the trip page cannot be "paused", only torn down
Reading `tripDetail.ts` before writing `pause()`/`resume()` showed the first design was wrong:
- Both pages use the same element ids (`#map`, `#main-content`) and the trip page reads its DOM with
  `document.getElementById` (`byId`, `tripDetail.ts:111`, plus `countdown.ts` and other modules). Keeping the trip DOM
  hidden next to the editor's gives duplicate ids; detaching it makes every late async callback hit a null.
- The trip page has about 25 module-level mutable variables (`trip`, `ref`, `mode`, `viewSeq`, `loadSeq`, `overviewMap`,
  `cityMap`, stop functions for countdown, weather, feed and today card, `queueHandle`, `docsHandle`, `panelMounted`...)
  and runs `init()` once at import. Re-mounting it in a living document means resetting all of that, which is its own CL.
- So: `trip -> editor` needs the trip page to be **destroyed**, which is cheaper and enough for that direction.
  `editor -> trip` stays a normal navigation until the trip page is re-mountable (Phase 3, optional). That keeps about half
  of the hops in the common loop (open trip, Edit) check-free from the first release.
- Why the check is slow, from `keycloak-js` 26.2.4 (`lib/keycloak.js`, `init()`): four phases in series: `loadConfig`, then
  `check3pCookiesSupported` (iframe `3p-cookies/step1.html` then `step2.html`, the two seen in the owner's console), then the
  silent `check-sso` iframe, then the token POST. There is no option to skip the third-party check while
  `silentCheckSsoRedirectUri` is set, so the cost per document cannot be cut inside the library; only fewer documents helps.

### Phase 1 status
- CL 1 (this branch): `mountEditor()` returns `dispose()`. All `window`/`document`/`MediaQueryList` listeners of
  `trip-edit/app.ts` carry one `AbortSignal`; `PreviewMap.destroy()` (map, theme listener, `window.currentMap`) and
  `SaveQueue.dispose()` (retry timer) are new. Guarded by `tests/trip-edit-dispose.test.ts`, which mounts the real editor
  on the real `trip-edit.html` body and fails on any page-level listener left after dispose (checked by planting a leak).
  Estimate revised: the inventory is about 20 listener sites across the editor tree, but only the ones above sit
  outside views that already have `destroy()`, so Phase 1 is nearer 1 week than the 3 to 4 days first written.
- CL 2 (done): `teardownTripPage()` in `tripDetail.ts`, registered through the new `modules/appViews.ts` (the router
  will call it without importing the page, because importing a page module runs its init). It aborts the page's window
  listeners (one `AbortSignal`), stops the auth watch, the timers, both maps, countdown, weather, feed, change queue,
  documents and the offline panel (`unmount()`, new), and sets `gone` so every answer that arrives later is dropped:
  the trip, a saved copy, a refresh after sync, and the chunks of the change queue, documents and panel (each disposes
  the handle it just received). The DOM is left for the caller to remove.
  Guarded by `tests/trip-page-teardown.test.ts` (real page on the real `trip.html`, signed in, over an in-memory
  IndexedDB; the listener spy moved to `tests/helpers/pageListeners.ts` and is shared with the editor's test). Each
  piece was checked by removing it and seeing the test fail: listeners, maps, change queue, offline panel, documents
  (before and after the chunk answers), and the late trip answer.
  **Not covered by a test, on purpose of scope:** the Today card's stop (`stopToday`: it only exists while the trip is
  under way, and the fixture trip is in 2027) and the late-arrival guard of the change queue chunk (same code shape as the
  documents one, which is tested). A listener that belongs to the document and not to the page stays (offline banner,
  theme, error handler, form normalisation, the install-prompt capture): `DOCUMENT_LEVEL` in the test lists them.
  Also left for CL 3: the trip page's stylesheets and `document.title` are not undone by the teardown (the router must).
- CL 3 (done, OFF by default): `modules/appRouter.ts` and the `trip -> editor` handoff (Phase 2), behind the build switch
  `VITE_FEATURE_INDOC_HANDOFF=true` (`modules/handoffFlag.ts`, opt-in; unset means every link is the full navigation it
  always was). Installed by `tripDetail.ts` for the owner view only, as a lazy chunk.
  How a click on `trip-edit.html?tripId=N` (or `?new=1`) is handled: the pure `editorTarget()` accepts only an
  unmodified primary click, same origin, no `target`/`download`, no `?slug=`; then the editor module and the editor's HTML
  shell are fetched in parallel (the module is imported with its self-start deferred, `appViews.deferEntryStart()`), and
  only if both arrived does the router tear the trip page down, swap `.container` and the snackbar, turn the trip-only
  stylesheets off (`disabled`) and the editor's on, copy the title and description, `pushState` the editor URL and call
  `initTripEdit()`. `keycloak.ts` state is module-level, so the editor's `watchAuth` joins the check that already answered:
  no second one (the e2e counts the `3p-cookies/step1.html` iframe loads).
  Fallbacks, all "the normal navigation, only slower": shell not fetched or not the editor's (`#te-workspace` missing),
  module download failed (the trip page is untouched), trip page not the view that owns the document; the one failure
  after the point of no return (the editor throwing while it starts) reloads the editor URL. Back from the editor to the
  trip page (CL 4 swaps it in place). The bundler adds the editor's stylesheets to the
  page while it is still the trip page: they are held off (`media="not all"`) until the swap.
  Made idempotent for a second page start in one document: `installGlobalErrorHandler`, `setupSystemThemeListener`.
  Differences from a direct load, on purpose: `body.ready` stays on during the swap (the editor's "Loading trip..." shows
  instead of a blank page); scroll is reset to the top.
  Tests: `tests/app-router.test.ts` (23, with mutation checks on teardown and on the style hold) and
  `tests/e2e/trip-editor-handoff.spec.ts` (needs a build with the switch on, `HANDOFF_BUILD=1`; against a build with the switch
  off the "no second check" test fails, as it should). The e2e is not in the CI job list yet: it needs a second build with
  the switch on. Layout equivalence is asserted by comparing boxes and computed styles of the editor frame against a direct load.
  Bundle: the largest chunk (trip-edit) is 43446 B gzip; ceiling raised to 44316 (it was already 87 B over after CL 1).
  To try it on the self-hosted frontend: `FEATURE_INDOC_HANDOFF=true` in `deploy/selfhost/.env`, then `./scripts/update.sh`; to go back,
  `false` and the same command (nothing is stored by the switch). Re-measure with `?debug=session` on trip page then editor.
  Not done: measuring the gain on the owner's device (needs that build), and
  the copy of the editor shell in the service worker (the router fetches the page itself, which the worker already precaches).

- CL 4 (done, same switch): the way back, and editor -> trip in the same document (Phase 3).
  `mountTripPage()` (new export of `tripDetail.ts`) starts the page again on a fresh shell after `teardownTripPage()`.
  What made it safe: every async path now remembers the `epoch` it began in (`stale(born)`), because `gone` is false again
  after a restart and an answer asked for by the first run must still be dropped; the teardown resets the module state a
  second run would inherit (`queueMounting`, `panelMounted`, `currentSub`, `coverShown`, `showingOffline`, `shownIndex`,
  `todayModel`, `mode`, `ref`) and the `AbortController` is replaced on restart.
  The router is now two-way (`PageKind` trip/editor) and one per document (either entry installs it): a click on the
  editor's "View trip", and Back/Forward between the two addresses, swap in place. Inside one page (hash, sheets) the
  page's own popstate handler decides.
  Leaving the editor in place asks it first (`AppView.settle`, `EditorApp.settleForLeave`): it flushes and waits up to 4 s
  for the save queue to go idle; anything unsynced, refused, offline or still queued means the normal navigation (or a reload
  on Back/Forward), so the browser's own "leave site?" question appears exactly as before. Nothing is ever dropped silently.
  Stylesheets: each page remembers what it was using when left (`needs`), so a page entered again gets back what it added
  lazily (the map's, the sheet's) and the other page's styles stay off; found by comparing the trip frame against a direct
  load (the map lost its styles on the way back), now covered by a unit test and the e2e.
  Tests: `tests/trip-page-teardown.test.ts` +4 (restart, double mount, full cycle without leaks, stale answer after restart; the
  last two and the restart fail when the epoch or the state reset is removed), `tests/app-router.test.ts` 30,
  `tests/e2e/trip-editor-handoff.spec.ts` 7 (56 of 56 passes over 8 repeats; the service worker is blocked in it because a
  worker-answered request is invisible to `page.route`).

- **CL5 (dashboard in the handoff).** `trips` pages are a third kind (`PAGE_FILE`, `PAGE_MARKER = trips-grid`); the router
  now takes `kind` from the link target and skips only a link to the page it is already on. `modules/handoffInstall.ts` is the
  one place that installs the router (loaders for editor, trip, dashboard), so each page only asks for it behind the flag.
  `dashboard.ts` exports `teardownDashboard` and `mountDashboard`: the `pageshow` listener lives in `init()` with the life
  signal, the near-viewport observers return stoppers, and answers from an earlier run are dropped (same epoch rule as the
  trip page). `swapBody` replaces the page-owned nodes (`PAGE_OWNED`: `.container`, the editor snackbar, the create-trip
  content) and `refreshNavigation()` redraws the top and bottom bars from the new address. Navbar links (shadow DOM) stay
  normal navigations; creating a trip still ends in a full navigation to the editor. `<html data-handoff="ready">` marks
  an installed router so tests wait for it instead of sleeping. A refused handoff says why once in the console
  (`[handoff] normal navigation instead`) and then navigates normally.
  Tests: `tests/dashboard-teardown.test.ts` 8, `tests/app-router.test.ts` 34, e2e 8 tests (24 of 24 over 3 repeats).
  Found while testing: the fixture `routeOwnerTrip` matched `/api/trips/invitations` and `/api/trips/shared` and answered them
  with the trip, which made the lazy "Shared with me" chunk throw, Vite report it as a preload error and the page reload
  itself ~300 ms after load; the fixture now matches numeric ids only. Product code was not at fault.
  Bundle budget raised for dashboard, profile and recover up-front JS (about 60 B gzip each, see the note in the budget file).
  CL6 (done): creating a trip ends in the editor in the same document (`goInDocument` in `modules/appViews.ts`, the router
  registers the hop; `skipSettle` because the trip exists and the open dialog is not "half done work"; any refusal is the
  normal navigation). The Today card and the change-queue late-arrival guard now have tests that fail without their guard.
  Decided not to do: the profile page. Its only entries are the top and bottom bars, which live in shadow DOM and stay
  normal navigations by design, so the hop would never be taken; profile is rare, and its account-deletion flow is the one
  place where a stale document is worse than a reload. Revisit only if the bars get a router-aware link.

## 5. What does not change
Keycloak client, redirect URIs, token storage (memory only), DPoP/step-up, the recovery markers, the
anonymous demo pages and their skipped check, the CSP, URLs and hashes the person sees, all copy and layout.

## 6. Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Leaked listeners or stale state after dispose (duplicate autosave, double `popstate`) | High if skipped | Phase 1 listener-count test; e2e: trip -> editor -> trip -> editor x3, one PUT per edit |
| Editor CSS leaks into the trip view or the reverse | Medium | CSS added/removed per view; `ui-layout-lint` and the styleguide at 390/768/1280/1920, light and dark; picture baselines only from the CI runner (`visual-baselines.md`) |
| Unsaved edits lost on the in-document exit (no `beforeunload`) | Medium | Same predicate (`store.hasUnsynced()`, queue `error`/`offline`) gates the handoff; `store.flush()` then `persistDraft()` before dispose |
| Session ends while the document lives (it now lives longer) | Medium | Existing `expireSession()` and `onAuthStatusChange` already drive the notice in both views; test expiry after a handoff in both directions |
| Offline: lazy editor chunk not cached | Medium | Fall back to the plain navigation (the SW already serves `trip-edit.html` offline); e2e in `mobile-offline-cold` |
| Trip page budget / perf | Low | Editor stays a lazy chunk; `bundle-budget.json` unchanged for entry pages; add a budget row for the chunk |
| a11y: focus and announcements on view change | Medium | Move focus to the new `h1`, update `document.title`, announce via the existing live region; axe run on both directions (`scripts/a11y-axe.mjs`) |
| Public `?slug=` view affected | Low | Router never intercepts it; spec asserts no editor chunk is requested there |

## 7. Test plan
- Unit: dispose listener balance; router decision table (modifier keys, `target`, slug, anonymous, foreign
  origin, `#hash` only); URL after handoff equals the link's `href`.
- e2e (mocked): after `trip -> editor`, no second Keycloak authorize/iframe request and
  `window.__sessionCheckTimings` length unchanged (`?debug=session`); Back returns the trip view with its
  scroll; reload on the pushed URL loads the entry page normally; chunk 404 falls back to a full load.
- e2e (real stack): `real-stack-sessions` hop trip -> editor -> trip with a live session, then expire it.
- Existing specs keep passing unchanged, because every `page.goto('trip-edit.html?...')` still hits a real page.
- Gate: `npm run typecheck && npm run test:run`, plus the UI review skill for the four widths.

## 8. Decisions for the owner
1. Run Phase 0 first, or go straight to Phase 1? (Recommended: Phase 0.)
2. Accept "both URLs stay" (O2), or prefer deleting `trip-edit.html` now (O1, much larger)?
3. Is `dashboard` in scope for Phase 3, or are trip <-> editor hops enough?
