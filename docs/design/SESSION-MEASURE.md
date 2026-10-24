# Measuring the "checking session" time (SESSION-MEASURE-01)

Why: `docs/design/SESSION-ARCHITECTURE-DECISION.md` leaves option B (one app document for the signed-in area,
2 to 4 weeks) to a measurement on real devices. Until now nobody had a number: the sign-in check is one round trip
to Keycloak per page load, and the app only shows "Checking session" after `AUTH_PENDING_DELAY_MS` (700 ms). This
page says how the owner reads the real time on an iPhone and on a browser that blocks third-party cookies, and what
number decides.

## What is measured

From the moment the app starts the check (`begin()` in `frontend/src/auth/keycloak.ts`) to the moment the status
leaves `pending`, with one word for how it ended:

| Outcome | Meaning | Counts as a habitual check |
|---|---|---|
| `authenticated` | Keycloak answered, signed in | yes |
| `anonymous` | Keycloak answered, no session | yes |
| `timeout` | no answer in 4 s (`AUTH_INIT_TIMEOUT_MS`) | no |
| `error` | Keycloak or the iframe failed | no |
| `offline` | the browser said offline, no request made | no |
| `recovery-redirect` | the page left for Keycloak to recover a session (`prompt=none`); the time is until the redirect starts, not the round trip | no |

Every check also leaves a User Timing measure `travelmap:session-check` (with the outcome as its detail), which
Safari's and Chrome's developer tools can show. The last 20 results are kept in memory (`frontend/src/auth/sessionTiming.ts`).

Privacy: a record is `{ ms, outcome, at }`. No address, user id, token, e-mail or page name, and nothing is sent
anywhere. Nothing is readable and nothing is stored unless debug mode is on.

## Switching it on

Debug mode is off for everybody by default. Any one of these turns it on:

- open any page of the app with `?debug=session` at the end of the address (for example
  `https://<your host>/dashboard.html?debug=session`); it is remembered for that tab, until it is closed;
- `?debug=off` turns it off again for the tab;
- or set `localStorage['travelmap.debug.session'] = '1'` in the console (stays until cleared).

In debug mode the records of the tab are also kept in `sessionStorage`, so they accumulate across the full page
loads the app makes between pages (each page is a new document, and that is exactly the cost being measured).

Then, in the console:

```js
__sessionCheckTimings    // the last 20 records, oldest first
__sessionCheckSummary()  // { answered, medianMs, p90Ms, maxMs, overThreshold, other }
```

## On an iPhone (Safari Web Inspector)

Needs a Mac with Safari and a cable (or the same Wi-Fi with a paired device).

1. iPhone: Settings, Safari (or Apps, Safari on newer iOS), Advanced, switch Web Inspector on.
2. Mac Safari: Settings, Advanced, tick "Show features for web developers" (the Develop menu appears).
3. On the iPhone open Safari and the app with `?debug=session`. Sign in once if you want signed-in numbers.
4. Mac Safari: Develop, your iPhone's name, the app's page. The inspector opens on the phone's page.
5. Console tab: type `__sessionCheckSummary()`. Then navigate the way you normally do (dashboard, a trip, profile,
   back to the dashboard), 15 to 20 page loads, on Wi-Fi and again on mobile data; read the summary again.
6. Note `medianMs`, `p90Ms` and `overThreshold` for each network. Also note the iOS version.

The Timelines tab may also list the `travelmap:session-check` measures; the console is the primary way here, because
nothing else is needed. (Not verified on a device: this was written without an iPhone.)

Safari on iOS blocks third-party storage by default ("Prevent Cross-Site Tracking" on), so the silent check that
needs the hidden iframe cannot answer there and the app falls back to a `prompt=none` redirect (outcome
`recovery-redirect`, or a slower `anonymous`). Measure with the setting as it is; if you also want the best case,
measure once with it off.

## On a browser that blocks third-party cookies

Same steps, desktop is enough (the console is in every browser):

- Brave (Shields up, the default), Firefox with Enhanced Tracking Protection set to Strict, Chrome with "Block
  third-party cookies" on, or Safari on a Mac (ITP is always on).
- Same-origin hosting (`FRONTEND_MODE=selfhost`) already removes the third-party case when the app and Keycloak
  share one host; measure on the host you really use, and again on the GitHub Pages fallback if you want to see
  the difference.
- Read `__sessionCheckSummary()` after 15 to 20 loads, and look at the `other` count: many `recovery-redirect`
  entries mean the browser pays a redirect on pages, which `medianMs` does not show.

## Decision rule

- **Habitual check above about 700 ms** (the `medianMs` of answered checks, or `overThreshold` on more than about
  a third of the answered ones, on the owner's real devices and networks): start **option B** of
  `SESSION-ARCHITECTURE-DECISION.md`, beginning with the dashboard route.
- **Between 300 and 700 ms**: the notice never shows (it waits 700 ms), so nothing is visible; keep option A and
  re-measure after any Keycloak, hosting or browser change (triggers in section 5 of the decision).
- **Many `recovery-redirect`, `timeout` or `error` in the "other" count**: this is a different problem (blocked
  storage or an unreachable Keycloak), not a reason for B by itself; open it as its own item.
- The archived boosted-navigation patch is only worth merging together with B.

Record the numbers (device, iOS or browser version, network, median, p90, count) in
`.planning/NEXT-STEPS.md` under open item 1, so the decision is written with its evidence.

## Where the code is

- `frontend/src/auth/sessionTiming.ts`: marks, ring buffer, debug switch, summary.
- `frontend/src/auth/keycloak.ts`: `startSessionCheck()` in `begin()`, `endSessionCheck()` where the status leaves
  `pending` and before the recovery redirect.
- `frontend/tests/session-timing.test.ts`: the behaviour above.
