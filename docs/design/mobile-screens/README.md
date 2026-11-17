# Mobile review screenshots

Regenerated on 2026-11-14 from the WP-18 branch on top of 122dc40 (Vite 8.3.8); every phone-width capture below shows the new header (product name as text and the theme button only, 48px: Home, My Trips, Search and Account live in the bottom bar, Sign out is at the top of the account page); the landscape captures are unchanged (no bottom bar there, the header is complete). Previously regenerated on 2026-11-13 from commit 04b1fe5 (build of the current state, hermetic mocks for Keycloak, API and map tiles; the map shows a flat placeholder instead of real OpenStreetMap tiles).

Command (opt-in generator, `tests/e2e/mobile-screens.spec.ts`):

```
cd frontend && CSP_ALLOW_MISSING_ORIGINS=true npx vite build --outDir <dist> --emptyOutDir
npx vite preview --outDir <dist> --port 5304 --strictPort &
cd tests && MOBILE_SCREENSHOTS=<out> SKIP_REAL_AUTH=1 E2E_BASE_URL=http://localhost:5304/PruebaMapJapan/ \
  npx playwright test --project=mobile mobile-screens
```

Built with `VITE_REGISTRATION_ENABLED=true` so the header shows "Sign in" and "Sign up" for visitors where there is no bottom bar (a demo-only build hides "Sign up"); on phones a visitor sees "Sign in" as the fourth bottom bar item. Map tiles are simulated (flat placeholder colours, not real OpenStreetMap), and the trip-city map only shows the hotel because of the test data.

The generator writes about 100 PNG; only the keepers below are committed. The width in the name is the CSS px width, full page height (capped at 3200).

| File | Shows |
|------|-------|
| landing-demo-390-light | Landing at #demo (the tall capture viewport stretches the hero: the blank space is a capture artifact) |
| city-tokyo-430-light | Public Tokyo city page: day bar, map with Expand map, activity list, bottom bar |
| dashboard-360-dark | Dashboard with two trips and the next-trip banner |
| dashboard-390-light | Same, light |
| recover-390-light | Account recovery page |
| trip-overview-360-dark | Trip overview with city cards and map |
| trip-city-390-light | City of a saved trip (options day, weather and news cards) |
| profile-360-light | Profile with passkeys |
| verify-email-360-light | Verify-email code entry |
| passkey-dialog-360-light | Passkey onboarding dialog |
| editor-trip-390-light | Editor step 1, trip details |
| editor-route-390-light | Editor route step |
| editor-route-landscape-dark | Editor route, 667x375 landscape |
| editor-city-390-light | Editor city: days, activities, hotel |
| editor-city-360-dark | Same, dark 360 |
| editor-city-landscape-light | Same, landscape |
| editor-share-430-light | Editor share step |
| city-bottom-nav-expand-390-light | New: city page at 390x844 with bottom bar and Expand map button |
| search-sheet-390-light | New: search open as a full-screen sheet |
| delete-trip-dialog-360-dark | New: native alertdialog "Delete this trip?" |
| inapp-banner-390-light | New: in-app browser notice (Instagram user agent) |
