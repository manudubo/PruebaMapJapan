# Calendar subscription (private feed)

Status: implemented (EXPORT-02, follows EXPORT-01). Date: 2026-10-29.

Tags: VERIFIED = checked by a test or by reading the code in this repo; UNVERIFIED = depends on a service or a device this sandbox cannot run (listed again in section 13).

## 1. Problem and decision

EXPORT-01 gave the trip page one button, "Add to calendar (.ics)". It downloads a file. Normal people do not import `.ics` files: they want the trip to appear in Google Calendar, Apple Calendar or Outlook and to follow the plan when it changes.

Decision: a **private calendar subscription feed**. The owner switches it on; the server then answers `GET /api/calendar/<token>.ics` with the trip as an iCalendar (RFC 5545) document. The owner adds that address once to any calendar app ("subscribe to a calendar by URL"), and the app re-reads it by itself. The `.ics` download stays as a secondary link for a one-time copy.

### Rejected

| Option | Why not |
|---|---|
| Google Calendar API with OAuth (write events into the user's calendar) | Needs a Google Cloud OAuth app that Google verifies (the calendar scope is a sensitive scope: review, privacy policy, consent screen), a per-user consent for every owner, a refresh token stored per user (a new secret store and a new thing to leak), and quota handling. It only serves Google; Apple and Outlook users would still have nothing. It also adds a third-party processor to a privacy story that today has none. |
| Per-event `calendar.google.com/calendar/render?action=TEMPLATE` links alone | One link adds one event, after opening a Google page and pressing Save. A 30-day trip has more than a hundred events. Nothing updates afterwards. Google only. |
| A CalDAV server | Real two-way sync, but needs authentication that calendar apps support (Basic or OAuth), account provisioning per app and a protocol surface (PROPFIND, REPORT, sync tokens) far larger than the need. A read-only URL feed is what every calendar app already accepts. |
| Keep only the file download | Status quo: the problem above. |

## 2. Threat model

The feed is a URL that anyone holding it can read **without signing in**, because calendar apps send no `Authorization` header and no cookie. Its security is therefore the secrecy of the URL (a "capability URL", the same idea as the secret iCal address that Google and Apple offer).

| # | Threat | Mitigation | State |
|---|---|---|---|
| T1 | Guessing a token | 256 random bits (`crypto.getRandomValues`, 32 bytes, base64url, 43 characters), enforced by a CHECK on the table; a miss costs one indexed lookup, rate limited per IP | VERIFIED (`routes/calendar.test.ts`, `migrations.test.ts`) |
| T2 | Token read from a log | The backend logs the route pattern (`/api/calendar/:file`), never the path; the optional Node access log writes `/api/calendar/:token`; Caddy's access log is cut after `/api/calendar/` (section 4); the limiter logs only the bucket kind (`link`) | backend VERIFIED; Caddy rule written and pinned in source, UNVERIFIED against a real Caddy |
| T3 | Token read from a database dump or backup | Stored in clear (decision in section 3). Whoever reads the database already reads every field the feed shows, and more | accepted, documented |
| T4 | Link leaks (forwarded, pasted in a chat, shared calendar) | The owner can **Reset link** (new token, the old one answers 404 at once) or **Turn off** (row deleted). The panel says in words that anyone with the link sees the plan | VERIFIED |
| T5 | The feed reveals more than the plan | Content whitelist in section 6: no booking reference codes, budget, collaborators, owner identity, public slug | VERIFIED (corpus test and route test) |
| T6 | A collaborator or stranger obtains or changes the link | The `calendar` action exists for the owner only (`db/queries/access.ts`); collaborator 403, stranger 404 identical to a missing trip (SEC-22); rows in the collaboration matrix test, which fails if a route has no row | VERIFIED |
| T7 | Telling a turned-off link from a never-existing one (an oracle) | One response for unknown, malformed, reset and turned-off links: same status, headers and body | VERIFIED |
| T8 | Flooding the public endpoint | Per link 120/hour, per IP 300/minute, plus the global API ceiling. The per-IP number is deliberately high: Google fetches every subscriber's feed from a few shared addresses | VERIFIED |
| T9 | Shared caches keep the feed | `Cache-Control: private, no-cache`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer` (already global) | VERIFIED |
| T10 | The feed endpoint becomes a way around the bearer cascade | It is mounted outside `/api/trips`, reads no `Authorization` header, touches no user row and no session. The e-mail-verification gate test lists it as "not authenticated by design" | VERIFIED |
| T11 | The token travels in a URL, so it appears in browser history and in the calendar app's own settings | Inherent to the design; same as any secret calendar address. Reset is the answer | accepted |
| T12 | An owner's deleted trip or account keeps a live feed | The table references `trips(id) ON DELETE CASCADE` (account deletion cascades through the trip) | VERIFIED (trip delete test) |
| T13 | Token in an error log of the proxy, not of the backend | Caddy's *error* log (for example a 502 when the backend is down) records the request URI through the default logger, not the access-log snippet. Not redacted here: see section 4 | open, documented |

## 3. Data model and the token

`trip_calendar_feeds` (migration `0020_trip_calendar_feeds`): `trip_id` (primary key, FK to trips with cascade), `token` (varchar(64) with a CHECK for exactly 43 URL-safe characters, unique index), `created_at`, `rotated_at`, `content_hash`, `modified_at`.

* **A separate table, not columns on `trips`.** Trip rows are selected whole and spread into API responses in several places (`SELECT *`, `.returning()`, the trip tree). A credential on that row would reach a browser by accident the first time someone forgot a projection. VERIFIED: a migration test asserts `trips` gained no column.
* **A row exists exactly while the feed is on.** There is no `enabled` flag to forget: "Turn off" deletes the row, "Reset link" replaces the token. Fewer states, fewer bugs.
* **Why the token is stored in clear and not hashed.** The usual advice is to store only a hash. Here the owner must be able to copy the link again after a page reload; with a hash the only way back would be "Reset link", which breaks every calendar already subscribed, a bad price for normal users. Reading the token needs read access to the database, and that already shows every place, hotel and note the feed contains. The token is never logged and only the owner's routes return it (`Cache-Control: no-store`). If the threat model changes (for example, database backups leaving the server unencrypted) the switch is local: store `sha256(token)` and show the link once.
* `content_hash` and `modified_at` exist because editing a day or an activity does not touch `trips.updated_at`, so there is no honest "last modified" to read. See section 7.

Migration numbering (VERIFIED by `migrations.test.ts`): 0017-0019 are taken; 0020 has journal `when` 1791306000000, above the newest migration already applied on the server (1791219600000) because Drizzle applies only migrations whose `when` is greater than the last applied one, and the test asserts the journal strictly increases. The SQL is `IF NOT EXISTS`, so a database built by `drizzle-kit push` is fine, and the schema guard (`schema-guard.ts`) now requires the table, so a backend deployed before `db:migrate` answers 503 `schema_not_migrated` instead of failing deep in a query.

## 4. The URL and the logs

Form: `https://<host>/api/calendar/<43 characters>.ics`. The `.ics` suffix is what many calendar apps and Google's importer expect to see.

The path **is** the credential, so every place that records paths matters:

1. **Backend request log** (`middleware/request-context.ts`): logs `routeLabel`, the route pattern, never the path. VERIFIED (the log capture test searches every console line for the token).
2. **Node wrapper access log** (`LOG_REQUESTS=true`, off by default): wrote the raw path; now writes `/api/calendar/:token` (`redactSecretPath` in `node/runtime.ts`). VERIFIED.
3. **Rate limiter**: key is the first 16 characters of the token, in memory only; the log line carries the bucket kind (`link`), not the key. VERIFIED.
4. **Caddy access log** (OBS-01, `deploy/selfhost/caddy/snippets.caddy`, snippet `access_log`, used by every hosting mode): the OBS-01 filter already removed the query string. A log field takes **one** filter, so one regexp now does both jobs: `request>uri regexp ^(/api/calendar/)[^?]*(?:\?.*)?$|\?.* "$1"` keeps `/api/calendar/` for a feed request and strips the query of anything else. The shell test `caddy-access-log.test.sh` gained cases, and `scripts.test.sh` pins the rule in source. **UNVERIFIED against a real Caddy**: the sandbox has no Caddy binary, so the regexp and its `$1` expansion are written from Caddy's documented `regexp` filter (Go `ReplaceAllString`) and are not executed. Run `CADDY_BIN=... bash deploy/selfhost/tests/caddy-access-log.test.sh` once on a machine that has Caddy.
5. **Caddy's default (error) log** is not the access log and is not filtered. It can contain the request URI of a failed proxy attempt. Redacting it needs a `log` block in the global options of each of the three Caddyfiles (single-host, subdomains-https, subdomains-tunnel); not done here because a syntax slip in the global block stops the whole ingress and could not be tested. Follow-up for the owner.
6. **Cloudflare Workers** (the fallback host in `wrangler.toml`) log request URLs in the dashboard's request logs; that deployment is not the self-hosted default. If it is ever used for the feed, treat Workers logs as holding tokens.

## 5. Owner switch (routes and roles)

All under `/api/trips/:tripId`, inside the existing cascade (`authMiddleware`, `dbMiddleware`, user provisioning, verified e-mail), resolved once with `resolveTrip(..., 'calendar')`:

| Route | Meaning |
|---|---|
| `GET /calendar` | `{ enabled, path?, created_at?, rotated_at? }` |
| `POST /calendar` | Turn on. Already on: the same link (200, so a double click cannot break subscriptions); new: 201 |
| `POST /calendar/reset` | New token, old link dead at once; also turns it on |
| `DELETE /calendar` | Turn off; idempotent |

`calendar` is a new action in `db/queries/access.ts`, granted to the owner only. The four routes have rows in `collaboration-matrix.test.ts`, which fails when a `/api/trips` route has no row. Responses are `Cache-Control: no-store` because they carry the token. Writes are limited to 30 per hour per user.

The server returns a **path**, not a full URL: it does not know the public origin the browser reached it by (Pages, same-origin or a tunnel). The browser prefixes its own API base (`apiUrl`).

## 6. What the feed contains

From the trip tree, using the same fields a visitor of a public share link sees (and the generator reads nothing else):

* activities: with a time as a **floating local time** (no `TZID`, no `Z`; 09:30 shows as 09:30 wherever the viewer is; one hour long because the app stores a start only); without a time as an all-day event;
* hotel check-in and check-out as all-day events, with the hotel link and coordinates;
* each stay (destination with dates) as an all-day range;
* **transit legs** from departure to arrival (floating local time; one hour when there is no arrival; all-day on the arrival date when only that is known), summarised as "Train: Tokyo to Kyoto" with carrier and number in the description.

Never in the feed: booking **reference codes** (the query uses `PUBLIC_TRANSIT_COLUMNS`, so the column is not even loaded, and the generator's input type has no such field; every leg in the shared corpus carries one to prove it), budget and expenses (another table), collaborators and invitations, the owner's name or e-mail, the public slug, user ids. Nothing is added beyond what the trip itself holds. The one personal thing is free text the owner typed (notes, names): it is the owner's plan, visible to whoever holds the link, which the panel says.

The calendar name (`X-WR-CALNAME`) is the trip name.

## 7. HTTP behaviour

| Item | Behaviour |
|---|---|
| Methods | `GET` and `HEAD` (Hono answers HEAD from the GET handler with the same headers, no body). Any other method: 404 |
| `Content-Type` | `text/calendar; charset=utf-8`; `Content-Disposition: inline; filename="calendar.ics"` (no trip data in the name) |
| `ETag` | Strong, `"<first 32 hex of sha256>"` of the document built with a fixed `DTSTAMP`, so it changes only when the plan does |
| `Last-Modified` | The instant the content last changed, kept in `trip_calendar_feeds.modified_at` (updated by a conditional `UPDATE ... WHERE content_hash IS DISTINCT FROM`, safe under concurrent polls) |
| Conditional requests | `If-None-Match` (list, weak, `*`) wins; else `If-Modified-Since`; both give `304` with the validators and no body |
| `Cache-Control` | `private, no-cache`: the client may store it but must revalidate, and a 304 is cheap |
| Refresh hints | `REFRESH-INTERVAL;VALUE=DURATION:PT1H` and `X-PUBLISHED-TTL:PT1H` in the document |
| `METHOD:PUBLISH` | A read-only publication: no RSVP, no organiser |
| UIDs | `activity-<id>@travelmap.invalid`, `stay-<id>`, `hotel-in-<id>`, `hotel-out-<id>`, `transit-<id>`; stable across fetches and across the file download, so calendars update in place instead of duplicating |
| `DTSTAMP` | The `Last-Modified` instant, so the same plan is the same bytes on every fetch |
| Errors | One `404` (`{"success":false,"error":"Not found"}`, `no-store`) for unknown, malformed, reset and turned-off links |
| Rate limit | `calendarFeedPerLink` 120/hour, `calendarFeedPerIp` 300/minute; `429` with `Retry-After` |
| Auth | None. No `Authorization` header is read; nothing on this route touches the bearer cascade |

Cost of a poll: one lookup by token, one tree query, one string build and hash; at the per-link limit that is small. A cache of the document keyed by `content_hash` would need to know when the plan changed, which is the very thing this avoids storing; not worth it at this scale.

Google Calendar ignores `REFRESH-INTERVAL` and `X-PUBLISHED-TTL` and polls on its own schedule; people commonly report several hours up to a day. The panel says so in words. Apple Calendar and Outlook honour the hints or their own settings. UNVERIFIED (section 13).

## 8. One generator, two copies, one corpus

The generator that writes the document exists in two places:

* `backend/src/calendar/ics.ts` (the feed);
* `frontend/src/modules/icsExport.ts` (the "Download file" link, built in the browser with no request).

Sharing one file was considered and rejected for now: the backend Docker image copies only `backend/` and `config/` (`deploy/selfhost/backend/Dockerfile`), the frontend image only the frontend, the Worker bundle and Vite resolve imports differently, and the browser twin depends on `dates.ts` and `destinationOrder.ts`. A shared folder would touch both Dockerfiles, both `.dockerignore` files, both tsconfigs and the Worker bundle for ~300 lines of pure code. Instead `contracts/calendar-feed-corpus.json` (the pattern of `ai-draft-corpus.json`) holds five cases (numeric ids as the database gives them, string ids as the API gives them, an edge-case trip, an empty trip, an unnamed trip) with the exact expected document; `backend/src/calendar/calendar-corpus.test.ts` and `frontend/tests/calendar-feed-corpus.test.ts` both assert it byte for byte. Drift in either file fails a test in that file's suite. VERIFIED.

The browser file therefore also gained `METHOD:PUBLISH`, the refresh hints and transit legs, so file and feed show the same plan.

## 9. Frontend

`trip.html` has one `#calendar-panel` in the trip actions, filled by `modules/calendarPanel.ts` (logic and words in `modules/calendarLink.ts`, endpoints in `api/calendarApi.ts`).

* **Owner**: a disclosure button "Add to calendar" (`aria-expanded`, `aria-controls`). Opening it reads the state once. Off: a sentence about what the link is and "Create calendar link". On: **Google Calendar** (a plain `<a target="_blank" rel="noopener noreferrer">` to `https://calendar.google.com/calendar/r?cid=<webcal address, encoded>`), **Apple Calendar / Outlook** (`webcal://` link), **Copy link** (plus a read-only box with the https address for any other app), **Reset link** and **Turn off**, both asking first inline with focus on Cancel. Plain-words notes: what the link lists and never lists, that calendars refresh by themselves and Google can be slow, and that anyone with the link sees the whole plan. Every state is text, never colour or an icon alone; results go to the shared live region. Square corners and no emoji (existing guard tests pass).
* **Collaborator or visitor of a public link**: only "Add to calendar: download file". The subscription link is the owner's; handing it to a viewer of a public page would turn "public link" into "private feed" and the reverse, and a collaborator could re-share it without the owner knowing.
* **Private address warning**: Google's servers read the feed from the internet. When the API address is `localhost`, a private range, `.local`/`.lan`/`.internal` or a Tailscale CGNAT address, the panel adds a "Note:" saying Google cannot use it. A `*.ts.net` name is not flagged because Tailscale Funnel can make it public; the section 13 caveat applies.
* **CSP**: the Google button is navigation, not a request, so `connect-src` is unchanged and no `navigate-to` is used; the owner calls go to the API origin already allowed. Pinned by `trip-calendar-markup.test.ts`. The service worker never handles `/api/*`.

## 10. Why the per-IP limit is generous

Google Calendar (and Apple's and Microsoft's services for subscribed calendars) fetch from their own servers, from a small set of shared addresses, for all of their users. A tight per-IP limit would block one person's subscription because a stranger's subscription shares the address. Per-IP is a flood ceiling only; the per-link limit is what bounds one feed. At self-hosted scale (a handful of trips) both are far above real traffic.

## 11. Privacy

Nothing new is collected: no extra personal data, no third-party processor, no cookie. Fetching the feed leaves the same trace as any API request (an aggregated, query-free, address-truncated Caddy line; no token). The feed shows trip content to whoever holds the link, which is the product; the panel states it before and after the link is created.

## 12. What was not done

* Redacting Caddy's default (error) log (section 4, item 5).
* Per-collaborator feeds or a feed per calendar (only the owner has one link per trip).
* `webcals://`, a custom calendar colour or description, `VTIMEZONE` blocks (floating times are the intended behaviour).
* Showing the token only once / hashing it (section 3 says when to).
* A "last fetched" indicator for the owner (would need to write on every poll).

## 13. Unverified

* Real subscription in Google Calendar, Apple Calendar (macOS and iOS) and Outlook (desktop, web, mobile): that each accepts the document, shows floating times as intended, updates events in place by UID, and removes events deleted from the plan.
* The `webcal://` link: that the operating system opens the default calendar app and that the app then fetches over https (a plain `http` fetch against a Caddy that redirects should also work, not tried).
* Polling intervals: Google's (reported hours to a day), Apple's (configurable, defaults vary), Outlook's. The panel's wording ("a few hours", "much longer") is general, not measured.
* Google's `cid=` flow with a `webcal://` value, as written, from Google's documented "add by URL" link format.
* That Google's servers can reach the owner's host (public ingress needed; not reachable if the site is only on a tailnet).
* The Caddy log rule against a real Caddy (section 4).
* `wrangler deploy --dry-run` (the Worker build): not run; the Node bundle (`build:node`) builds and the new code uses only Web Crypto, `btoa` and `Response`, available on Workers.
