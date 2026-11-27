# 05 - Dashboard ("My Trips") and Profile

Source: `docs/design/UX-AUDIT-CONSULTORIA.md` sections 0c, 3.4 and 5 (problems verified on the live, logged-in site).

## What changed

Dashboard
1. **No duplicate trip.** The "happening now" banner is the focal element. `renderTodayWidget` now returns the trip it shows and `renderTripGroups` takes `omitTripId`, so that trip's card is left out of the list (and its "In progress" group with it). The banner keeps what the card had: Open itinerary (primary), Edit and More, in the same row, so the banner keeps the height the static room in `dashboard.html` holds (no layout shift).
2. **One link per card.** The "View" button is gone. The title link is stretched over the whole card (stretched-link pattern, already in place), so the card is the one link to the trip and there is no nested interactive element. Edit and More are quiet text actions in one 44 px row at the foot (Edit left, More right), still siblings of the link and above its hit area.
3. **Calm, consistent cover.** One accent-tint cover (`--jp-accent-subtle`) with a hairline for every trip, instead of a random HSL gradient per trip (`coverColors` removed). An uploaded image still sits on top. Dates and counts share one line ("1 Mar 2019 - 9 Mar 2019 · 1 city · 9 days"). A zero count is left out; a trip with no stop says "No stops yet. Use Edit to add a city." instead of "0 cities 0 days 0 places".
4. **Progress with meaning.** The bar shows only for a trip with stops that is in progress or completed; never for an empty trip. It uses `--jp-accent`, not success green (the trip page keeps its own bar). The phase is also in words (cover badge, `aria-valuetext`).
5. **Grid.** Each group is its own grid (`.trips-group` with `.trips-group-cards`, `auto-fit`): a lone card is not left in one third of a row. At 720 px and up a lone card becomes a horizontal card (cover left), capped at 820 px. Skeleton heights updated to the shorter card. New Trip on the phone was checked, not changed: its bottom offset is `max(--jp-bottomnav-h, safe-bottom) + 16px`.
6. **Empty / slow / error.** Empty (title, body, "Create your first trip" and "See the demo") and error (shared failure piece with "Try again") already said what happened and the next step; the slow notice now adds the choice in words ("You can wait, or try again.") beside its Try again button. Static square skeletons stay in `dashboard.html`; no shimmer added.

Profile
- **Name without dangling dash.** `modules/personName.ts` (`cleanPersonName`) keeps only the parts that exist (collapses spaces, drops separators at the ends). Used by the profile header, the "Name" row and the dashboard greeting.
- **One Sign out.** `<travel-nav>` carries Sign out everywhere except the phone layout (`max-width 640 and (min-height 501 or portrait)`). The page's own Sign out now shows only in exactly that phone layout (`account.css`, the exact inverse media condition); on wider screens the bar's is the only one.
- **Language is a card** with its own heading ("Language") and a one-line note, above the select (still labelled "Language / Idioma"). Hidden when the build has one language. The footer selector is untouched.

Not done on purpose: the "Upcoming" banner ("Next trip: X") still has a card for the same trip below it (the audit only names "in progress"; the banner there adds the countdown). Same fix (omit and carry Edit/More) is a few lines if the owner wants it.

## Mobile lens (7 questions)
1. Journey and cost: "open my trip from the dashboard" (COVERAGE journey for the dashboard). 1 tap on the card or on "Open itinerary" (was 1 tap on View; same, measured by the unit tests of links); Edit 1 tap; More 1 tap plus 1 in the sheet (estimated).
2. Thumb zone and keyboard: card actions at the card's foot, 44 px; New Trip floats bottom right above the bar (measured at 390x844: button bottom 772, bar top 787); it hides when the keyboard opens (unchanged CSS).
3. States: loading (static skeleton), slow ("Still loading... You can wait, or try again." + Try again), empty (words + Create + demo), error (what failed, "Your trips are safe", Try again), offline and expired session (unchanged shared pieces: offline banner, session notice). Empty trip card says what to do.
4. Alternatives and reflow: all actions are buttons or links, no gesture only; targets 44 px; the card group reflows (auto-fit, `min(300px, 100%)`), card text wraps. 320 px / 195 px reflow not re-measured here: unverified (existing `mobile-reflow-195.spec.ts` covers the page).
5. User data: none new. Name cleaning is display-only; nothing stored.
6. Nothing repeated: the in-progress trip appears once (banner); the card has one link plus Edit and More (no View); Sign out once per layout; language selector in the profile card and the footer is the owner's accepted pair (footer left as asked).
7. Coverage row: see below.

## Evidence
- `cd frontend && npx tsc --noEmit && npx vitest run`: 275 files, 7794 passed, 3 skipped. Bundle budget (`BUNDLE_BUDGET_REQUIRE=1`, build with `CSP_ALLOW_MISSING_ORIGINS=true`) passes; the budget was not raised: dead card rules in `trip-view.css` (View/Edit button sizing, gradient) were removed to pay for the new ones.
- Screenshots (Chromium via the Playwright fixtures `mockKeycloakLoggedIn` + `mockApi`, against `vite preview`, fake data; 1280x800 and 390x844, light and dark) in `docs/design/ux-redesign-v2/dashboard/`: `dashboard-*`, `profile-*`, a lone in-progress and a lone upcoming card, and phone viewport shots with the bottom bar. In the full-page phone shots the fixed bottom bar and New Trip appear mid-page (screenshot artifact); the `viewport-bottom` shot shows the real position.
- The sign-out rule and the phone layout of the profile were seen at 390 px; the wide layout (no page Sign out) at 1280 px. Not verified: real Keycloak data (the "Manu -" name comes from the identity provider, reproduced only by the unit test), real devices, Spanish layout at 195 px.
- Tests updated deliberately: `trip-cards`, `trip-cards-mobile` (View button removed, Edit/More 44 px in `dashboard.css`), `collab-visible` (actions `Edit`, `Edit, More`), `trip-list-summary`, `dashboard-es` (zero counts), slow-notice text in `dashboard-trips-states` and `dashboard-auth-pending`. New: `person-name`, `dashboard-banner`, `dashboard-profile-redesign`. The two phone e2e specs that named the View button (`mobile-trip-view-tap`, `mobile-collab-visible`) were edited to the new card but not run (the `mobile` projects were not run here): treat them as unverified until CI runs them.

## COVERAGE.md row (paste, do not edit that file from here)
| Dashboard and account | Open a trip, create, manage, sign out, change language | The in-progress trip once (banner with Open, Edit, More); each card is one link plus Edit and More; empty trips say the next step; a lone card spreads; one Sign out per layout; language card in the profile | `trip-cards.test.ts`, `dashboard-banner.test.ts`, `dashboard-profile-redesign.test.ts`, `person-name.test.ts`; screenshots in `docs/design/ux-redesign-v2/dashboard/` |
