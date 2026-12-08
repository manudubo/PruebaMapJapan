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

## Verified later (2026-12-07 and 2026-12-08)
- Invitation to an address with no verified account (V4-10, migration 0034): kept, answered like any other address, activated as a pending invitation when the address verified, no e-mail sent before. Seen on production with fresh accounts.
- Ownership transfer on production: viewer accepts the invitation, owner offers, member accepts; the server is right at once. The old "View only" card stayed until a reload because the list compared a numeric id with a string: fixed (`72c16f0`), test added with a numeric id.
- A Viewer's card said Edit: now Open.
- Dashboard, signed in, measured three times: the keycloak-js chunk is requested at about 250 ms (it was 1.3 to 2 s). Settled time 3.6 to 3.9 s before; 2.8 s on the second and later visits of an account (trips and profile requests start together, `fb4f40f`); the first visit of an account on a device stays sequential by design. The rest is the Keycloak iframe chain (about 2 s), not skippable without breaking iOS.
- The token's `email_verified` claim is false for addresses the app verified itself (the truth is `users.email_verified_at`): never use the claim to decide anything about verification.
- Mail delivery was fine all along; the Gmail MCP search used here indexes new messages one to two minutes late and misses plus-addressed `to:` queries (a wrong diagnosis cost an hour). Recovery requests now log `recovery.request_outcome` (branch and outcome, no address, no code).
- Owner validated on real devices and browsers (2026-12-08): OTP autofill (Gmail, Apple Mail), phone fluidity, print, Firefox and WebKit.

## Not verified
Rate limits against production (covered by local tests; not exercised live to avoid flooding the sender).

Test data left in production: accounts +33 to +36, +40 to +44, trips 17, 19 and 20 ("Prueba V410", owned by +41 after the transfer), earlier +21 and +22.
