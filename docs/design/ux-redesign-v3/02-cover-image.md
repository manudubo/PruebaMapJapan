# 02 Cover image: pick a photo, keep it small, let it follow the trip

Owner's ask (translated): getting to a trip's cover was very hard (a raw URL field). It should be easy and allow uploading
from a device, but images must not take up space on the server; they should stay cached on the device. But the cover must
not be missing when the trip is opened from another device or by someone it is shared with.

## What was wrong (measured in the code, not assumed)

- The cover was a raw `https://` link, two steps down: open the trip card, open "More options", paste.
- **Most links never showed.** The page CSP (`frontend/build/cspPlugin.ts`) lets images load only from `'self'`, `data:`, the
  OSM tile host and the two Wikimedia hosts. A cover link to any other host was silently blocked and the card kept its tint.
  The editor now says so (hint plus an inline message) instead of leaving a mystery blank.

## The three requirements pull apart

| | wants | against |
|---|---|---|
| (a) easy | pick from the camera roll, take a photo, drag and drop | a file picker gives a multi-megabyte original |
| (b) light server | no disk or object storage, no big blobs | something must hold the picture |
| (c) follows the trip | other devices and collaborators see it | a device-only copy cannot |

## Decision: small database copy as the source of truth, the device caches it (candidate 3)

The browser decodes the photo, cuts a 16:9 frame, draws it at most 1280x720 and re-encodes it (WebP, JPEG where WebP cannot be
encoded) with a quality ladder until it is at most **100 KB**. Only that picture is sent. The server stores it in Postgres in
its own table and every device keeps a Cache Storage copy.

Why this is the simplest thing that satisfies all three:

- (b): no file or object storage exists. The cost is bytes in a table, bounded per picture (120 000 bytes by the route, 128 KiB
  by a CHECK) and per owner (20 MB).
- (c): the trip row carries only `cover_version` (16 hex digits). Every list and the public payload say "version X"; no blob is
  ever inlined in a list (the dashboard list response stays a few KB; asserted in `cover.test.ts`).
- (a): no server round trip to preview; the preview is the blob the browser just made.

### How it is served, and why auth shapes it

The app authenticates with a Keycloak bearer token held in memory (`src/api/client.ts`); an `<img>` cannot send it. So:

- `GET /api/trips/:id/cover?v=<version>` is behind the normal auth chain: owner and accepted collaborators only, anyone else
  gets 404 exactly like a missing trip (SEC-22). The page fetches it **with the token** and shows a `blob:` URL.
- Public trips: `GET /api/public/trips/:slug/cover` needs no token, only works while the trip is public, and dies with the
  slug on "stop sharing". (The trip page that would show it belongs to another change; the endpoint and `getPublicCoverBlob`
  are ready.)
- Caching: the URL naming the *current* version answers `private, max-age=31536000, immutable` (public: 1 day); any other URL
  answers `no-cache` and revalidates by ETag (304). I did not rely on the browser HTTP cache alone: it is not guaranteed to
  keep a response to a request carrying `Authorization`, so the device copy is explicit, in Cache Storage
  (`modules/coverCache.ts`), keyed by trip id and version, at most 60 entries, emptied on sign-out and when the session
  ends. A changed cover is a new key, so an old copy is never shown for a new version. Result: second view is instant and
  works offline; first view offline (never seen on this device) falls back to the tint, never a broken-image icon.

### Alternatives rejected

1. **Data URL inline in the trip row or list.** Puts up to 100 KB into every list response and every card, defeats HTTP
   caching, and the list is read on every dashboard visit. Rejected: this is exactly the "big blob" the owner fears.
2. **IndexedDB / local only.** Zero server cost, but requirement (c) fails: another device or a collaborator sees nothing.
   Rejected alone; its good half (device cache) is kept as the cache layer above.
3. **`bytea` column on `trips`.** Every trip query selects the whole row (list, tree, public payload, export); the blob would
   be read for each trip of the dashboard. Rejected for a separate `trip_covers` table; `trips` gets only `cover_version`.
4. **Object storage (S3/R2) or files on disk.** Explicitly excluded by the owner, and needs credentials, lifecycle and
   cleanup. Rejected.
5. **Server-side fetch of a pasted link and re-encode.** Would make every link work, but is an SSRF surface and the Worker
   has no image decoder. Rejected.
6. **Widen `img-src` to `https:`.** Would make any link work and also lets injected markup beacon to any host. Rejected;
   the supported way for any other picture is the device.

## Security

- Accepted upload types are re-encoded by the browser and checked again by the server (`validation/cover-image.ts`): signature
  decides the type (the claimed `Content-Type` must agree), only WebP and JPEG, no SVG/GIF/PNG/AVIF/HEIC, RIFF length must
  equal the file, JPEG must start and end with markers, header-declared size at most 1920 px a side, animated WebP refused,
  floor 64 bytes, cap 120 000 bytes (413 `cover_too_large`), quota 20 MB per owner (413 `cover_quota_exceeded`).
- **Honest limit:** the server never decodes (a Worker has no image library), so a hand-made request can store bytes that are
  well formed but not decodable. They are only ever served with a fixed image type, `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox` and `inline` disposition, never inside HTML, so they cannot be
  anything but a failing image. Pass-through of the *original* never happens in the normal flow: the canvas re-encode drops
  EXIF (including GPS) and any embedded script.
- Writes: owner only (`edit_trip`; editors and viewers get 403). Reads: any role on the trip. Rate limit 40 writes per hour per user.
- The link option keeps its `http(s)` validation (client and server). `PATCH` with a link drops the uploaded picture; with
  `null` it leaves it.
- CSP: `img-src` gains `blob:` and nothing else. `blob:` URLs can only be created by this origin's script, so it opens no
  host. The guard test now allows `blob:` for `img-src` only. **Owner decision, flagged.**
- A public share exposes the uploaded picture; the Share preview lists it ("anyone with the link sees it").

## Size numbers (measured in Chromium, same ladder as the code, WebP)

| source | source size | first try | final | tries |
|---|---|---|---|---|
| real photo `landing-photo.jpg` 1280x1164 | 103 KB | 33.8 KB (q0.82) | 33.8 KB | 1 |
| real photo `landing-photo-1920.webp` | 100 KB | 31.9 KB | 31.9 KB | 1 |
| synthetic smooth 4000x3000 PNG | 26.3 MB | 9.9 KB | 9.9 KB | 1 |
| synthetic portrait 3024x4032 PNG | 28.6 MB | 8.9 KB | 8.9 KB | 1 |
| UI screenshot (text heavy) 1.1 MB PNG | 1065 KB | 174 KB | 74.6 KB (q0.7, 1024 px) | 5 |
| worst case, random noise 4000x3000 PNG | 41 MB | 368 KB | 93.4 KB (q0.46, 1024 px) | 7 |

Honest caveat: only two of these are real photographs (the repo has no others); real 12-megapixel phone photos are noisier
than the synthetic ones and will sit between the real-photo and the screenshot rows, typically 40 to 90 KB.
Beyond the budget: the ladder keeps lowering quality, then size (13 steps down to 0.3 quality at half size). If even that is over 100 KB
(not reached by pure noise in the measurement above) the person is told "too detailed to shrink under 120 KB, choose a simpler
or smaller picture" and nothing is sent. The server's own cap is a second wall (413).

## Cost for the owner

Typical stored cover 30 to 90 KB, hard cap 120 KB. **100 trips with a cover: about 3 to 9 MB; worst case 12 MB.** A per-owner cap of
20 MB bounds a runaway account. Neon free tier gives 0.5 GB: 1000 covers at 100 KB is 100 MB, 20 percent of it. Transfer:
each device downloads a cover once per version (then it is cached), so a 100 KB cover costs 100 KB per device, not per view.
The cover is excluded from the account export in this change (the export still lists the link); see open items.

## UX

Replaces the bare URL input by a Cover block placed right under the trip name (`ui/coverField.ts`): 16:9 preview with square
corners (a CSS background, so never a broken-image icon), primary "Choose a photo" (becomes "Change photo"), "Take a photo" on
touch devices (`capture="environment"`; there is no dependable feature test for `capture`, so the rule is a touch-first
pointer), a drop zone on desktop (and a guard so a stray drop does not navigate away), "Remove cover", and for a tall or wide
photo two native range sliders ("Move the frame up or down") that re-encode on release. "Use an image link instead" folds the
old field with its validation. One live region (`role=status`) says: preparing, saving, saved with the size, offline, not a
picture, cannot be used, too detailed, quota, too many, failed. Viewers see the preview and no control.

Reach: trip editor, card "Trip details" (1), "Choose a photo" (2). New trip: on the first screen, 1 click. `#cover` in the editor
URL opens the card with Choose focused: an "Edit cover" link on the trip page header (another agent owns that page) only needs
`trip-edit.html?tripId=N#cover`.

Screenshots: `img/cover-*.png` (390 and 1280, light and dark, empty, saved, position, error, link, dragging, touch).

## Mobile lens (seven questions)

1. **Journey and cost.** Journey "put a cover on a trip" (COVERAGE N35). 2 taps editor to picker (measured 390x844 in the
   iPhone project, `mobile-trip-cover.spec.ts`); was open card, open More, paste a link (3, plus typing a URL, estimated).
2. **Thumb zone and keyboard.** Choose is full width right under the preview, inside the first 844 px (asserted). The block has
   no text field on the main path, so the keyboard is not involved; the link field is opt-in and keeps the app's keyboard handling.
3. **States.** Slow: "Preparing your photo…" then "Saving the cover…" (busy frame, aria-busy). Empty: "No cover yet" with the action.
   Error: seven specific messages, each says what to do. Offline: "You are offline. Connect to change the cover; the current one stays."
   Expired session: the client's existing 401 handling (session notice); the cover is not changed.
4. **Alternatives and reflow.** Every gesture has a button (drag has Choose, drag-to-position has sliders). Targets at least 44 px
   (asserted for the buttons, slider and summary). No horizontal scroll at 390, 320 and 195 px (asserted).
5. **User data.** The photo is decoded in memory and re-encoded; the original is never stored or sent; EXIF/GPS is dropped by the
   re-encode. A device copy (Cache Storage) of covers viewed, cleared on sign-out. No tokens in storage. Stored cover is
   private to the trip's people unless the trip is shared publicly (stated in the Share preview).
6. **Nothing repeated.** The block appears once; no action in the header repeats it.
7. **Coverage row.** N35 in `docs/design/mobile-ux-v2/COVERAGE.md`.

## Migration (owner must run)

`backend/src/db/migrations/0033_trip_covers.sql`, additive and idempotent: `ALTER TABLE trips ADD COLUMN IF NOT EXISTS cover_version text`
and a new `trip_covers` table. Run `npm run db:migrate --workspace=backend` (never `db:push`) **before or with** the backend
deploy: the schema guard now requires `trip_covers` and answers 503 `schema_not_migrated` until it exists. Rollback: an older backend
ignores both (drop nothing). No frontend deploy ordering issue: an old backend simply has no `cover_version`, and the new UI then
fails an upload with "not saved".

## Tests

Backend (Postgres): `validation/cover-image.test.ts` (9), `routes/cover.test.ts` (15: auth, roles, 404 vs 403, type and size
refusals, quota, cache headers and 304, list carries no bytes, public route, link/photo exclusivity), migration 0033 tests (4),
schema guard. Frontend Vitest: `cover-image.test.ts` (15, pure helpers and the ladder), `trip-cover.test.ts` (10, display and
device cache). Playwright (real canvas and file chooser in Chromium): `trip-cover.spec.ts` at 390 and 1280 px, light and dark
(20), `mobile-trip-cover.spec.ts` (8). The canvas encode is only exercised by Playwright (jsdom has no canvas).

## Open items for the owner

1. Approve `blob:` in `img-src` (see Security) or accept the alternative: convert to a `data:` URL (about 33 percent bigger in memory, no CSP change).
2. Run migration 0033.
3. The account export lists the cover link but not an uploaded picture; add a base64 field if portability of the picture matters.
4. The public trip page and the trip page header do not show the cover yet (files owned by another change); use
   `coverSourceOf` / `paintCover` (`modules/tripCover.ts`) and `getPublicCoverBlob`, and link "Edit cover" to `#cover`.
5. "Remove cover" has no Undo (re-choosing is one step); say if you want one.
6. Real-device checks not possible here: iOS Safari WebP encode fallback (JPEG is used when WebP encoding is unavailable),
   HEIC decode in non-Safari browsers (a clear message is shown), camera capture on Android and iOS.
