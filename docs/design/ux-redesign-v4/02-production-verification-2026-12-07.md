# V4 production verification (2026-12-07, after deploying `ce410bb`)

Method: Playwright against `https://legion-server.tailad4a36.ts.net`, accounts created for the test (aliases +33 to +36 of the owner's mailbox; code read from the mailbox), 390 and 320 px. Passwords only in environment variables, not stored.

## Verified working
- Sender is "TPlan <travellerplanmap@gmail.com>"; the Keycloak realm took the change.
- Sign-up creates the account without a password; "Get a code by email" leads to the recovery page; six code boxes plus a new password work end to end.
- Recovery e-mail: subject "Your TPlan recovery code" (no code), preheader "Open this message to see your code", body line "Your TPlan code is 123456". Delivery took from seconds to a few minutes.
- Login page runs the `japan-trip-v4` theme (`jp-login.js` loaded).
- Dashboard (empty state, shared card), create trip (dialog with generic placeholder, editor open in 0.95 s), destination search scoped to the trip country, place search, day hints with why-lines, sort by proximity with Undo, no horizontal overflow at 390 and 320.
- Collaboration: self-invite says "You cannot invite yourself"; invitation lists the person as Pending at once; the invitee sees the invitation first with the owner's name; accept lands in "Shared with me"; an Editor sees the Share panel read-only, and the trip name field is disabled with an explanation.
- AI planner dialog has no Japan wording.

## Found and fixed in this pass
- Destination search listed "Lisbon, Portugal" twice (same label a few km apart): now one row (backend cache and demo build; test added).
- Undo toast read `Sorted "Sort by proximity" by proximity`: now "Places sorted by proximity".
- AI privacy and error copy said "TravelMap": now TPlan (EN and ES), tests updated.
- Shared trip card showed "Leave trip" as a wide button above "Edit": now a quiet word at the foot next to Edit.

## Re-verified on production after deploying `0c0ebb3`
Destination search lists Lisbon once; the AI dialog says TPlan (no TravelMap); the undo toast reads "Places sorted by proximity"; the shared card shows Edit at the left and a quiet "Leave trip" at the right (44 px targets). The dashboard of an account with one shared trip took 3 to 5 s to settle through the funnel (six API calls), and the "Still loading your trips" notice appeared meanwhile: worth a look if it persists on a real phone.

## Known and left
- One console `PAGEERR "Transition was aborted ... ViewTransition opt-in disabled"` at the redirect from the login page back to the app. Raised by the browser (the login page has no `@view-transition` opt-in), once per sign-in, harmless.
- Place search shows two names for one place ("Comércio Square" and "Praça do Comércio"): different names, so not merged.
- Geocoder latency 1.8 to 2.4 s per search (public Nominatim); not under our control.
- The floating Plan/Map switch can cover a line of the sort preview while scrolling.

## Not verified (needs a person or a device)
Real-device OTP autofill (Gmail, Apple Mail), phone fluidity and print, Firefox and WebKit, ownership transfer, rate limits.

Test data left in production: accounts +33 to +36 (+35 and +36 with passwords), trip 19 "Prueba Lisboa" owned by +35 and shared with +36 as Editor; earlier +21, +22 and trip 17.
