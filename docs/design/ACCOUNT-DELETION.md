# Account deletion and data export (ACC-01): design

Status: **built on branch `feat/account-deletion`, not yet run against the real server** (owner decisions of 2026-10-28 applied; deviations below). Written 2026-10-24 for the self-hosted stack (Keycloak realm `japan-trip`,
Postgres, Hono backend, Caddy). Everything below was read from the code and Terraform of `main` at `f392658`;
nothing was run against a real Keycloak or database (section 13 lists what is unverified). Items marked
OWNER DECISION are collected in section 15, each with a recommendation.

## 0. As built (differences from the text below)

- Immediate deletion, no grace period, no `scheduled` state; `DELETE /api/users/me` (not `POST .../delete`), no `GET` state route.
- Re-authentication failure is `403 reauth_required`, not 401: the SPA reads every 401 as a dead session.
- Row states are `deleting`, `erased` and `deleted`: the finished placeholder stays an hour (an access token lives 5 minutes) so a stale token cannot re-create the account from its claims; then it is purged.
- The ledger is a file in the `ledger` Docker volume (not `state/`), written by the backend, read by `restore.sh` through `replay-ledger.sh`.
- The orphan sweep is an operator command (`sweep-accounts.sh`, dry run by default); only the resumption of requested deletions runs on a timer.
- No new `app_events` type: the actor's rows are deleted in the erase statement.
- Terraform: no change (the design's claim that `manage-users` covers `DELETE /users/{id}` is still unverified).

## 1. Today

- Deleting an account is by hand: the owner deletes the user in the Keycloak console (`docs/SELF-HOSTING.md`, the
  "squatting" and `purge-unverified.sh` parts). The app's own rows stay.
- `scripts/purge-unverified.sh` is the only automated deletion (never-verified accounts, Keycloak user and app row).
- **F1** (`.planning/REQUIREMENTS.md`): after a manual Keycloak deletion, the same person signs up again, gets a new
  Keycloak `sub`, and `upsertUser` (`backend/src/db/queries/users.ts`) finds the old row holding the address
  (`users_email_unique_idx`), throws `EmailConflictError`, so every call answers `409 email_conflict`. The comment
  there is right that the row must never be relinked by e-mail (whoever controls an address would take over the
  old account's trips).
- There is no export, no `DELETE /api/users/me`, no `app_events` table yet (APPEV-01 is only proposed; section 4
  says what to do when it lands).

## 2. Principles

1. **Erase, do not archive.** A deleted account's trips, places, hotels, share slugs and e-mail leave the database;
   nothing is kept "just in case".
2. **Keycloak is the identity, Postgres is the data; both go, in an order that can be resumed** (section 5).
3. **No identifier of a deleted person stays in a place we control and can edit.** Where we cannot edit (backups,
   rotating logs, the mail provider), we state the maximum time it stays (section 9).
4. **The user decides, with proof it is them** (fresh sign-in, section 6), and the backend only ever deletes the
   account of the token it is talking to: no user id in the request.
5. Same rules as the rest of the repo: no paid service, no new dependency, square corners and no emojis in the UI.

## 3. What is deleted, anonymised or kept

| Where | What it holds about the person | Action | Notes |
|---|---|---|---|
| Keycloak `users` (realm `japan-trip`) | e-mail (also the username), name, `locale`, attributes | **Delete** the user | Cascades in Keycloak: credentials (passkeys, password, labels), consents, sessions, offline sessions, required actions, federated links. |
| Keycloak sessions | refresh tokens | **End** first (existing `end_session` calls) | Done in step 2, before the delete, so a stolen token dies even if the delete fails. |
| Keycloak events | with `store_credential_events` on: user id and IP of credential changes, with an expiry; default off | **Keep until expiry**, state it | `events_expiration` is `credential_events_retention_days`; admin events are off. If the owner enables them, deletion does not edit them. |
| `users` row | e-mail, name, avatar, preferences, `keycloak_id`, `email_verified_at`, `tokens_valid_after` | **Anonymise in step 1, hard delete in step 4** | The row is the resumability marker between steps (section 5). |
| `trips`, `destinations`, `hotels`, `days`, `activities` | everything the person wrote, place names, coordinates, notes, dates, countries | **Delete** | `ON DELETE CASCADE` from `users.id` already removes the whole tree (`schema.ts`); the design relies on that and a test pins it. |
| `trip_covers` (0033), `trips.cover_version` | the cover photo the owner uploaded for a trip (a re-encoded WebP/JPEG of at most 120 000 bytes) | **Delete** (cascade from `trips`) | `trip_covers.trip_id` is `ON DELETE CASCADE`, so the one erase statement that deletes the trips removes the pictures; `routes/account-export-cover.test.ts` proves it (the person's row goes, another person's stays). Device copies (Cache Storage) are emptied on sign-out. |
| `trips.public_slug` / `is_public` | the capability link of a shared trip | **Deleted with the trip** | The public route then answers 404 (checked in the real-stack test). Cached copies: see section 9. |
| `trip_collaborators` (0020, 0024, 0028) | who was invited to or joined which trip, role, dates, when an invitation e-mail was sent | **Delete** the rows of the person (as invitee, step 3) and of their own trips (with the trip) | Explicit `DELETE` in the erase statement, not only the FK cascade: the placeholder `users` row outlives the data for an hour. Members invited by a former owner are re-pointed at transfer time (`invited_by`), so purging the placeholder cannot remove them. |
| `invitation_blocks`, `users.block_all_invitations` (0025) | who the person refused invitations from, and the "refuse everyone" switch | **Delete** blocks set by the person AND blocks others set against them; reset the switch | Same erase statement. Not in the export (a settings list that names other people's display names). |
| `trip_transfers` (0026) | an open offer to hand a trip over: trip, from, to, expiry | **Delete** offers made by or to the person | Same erase statement. A trip the person had already handed over belongs to the new owner and stays; one they own goes with their trips. |
| `users.collab_emails` (0028) | the switch for invitation e-mails | Reset with the row | Not personal data beyond the choice. |
| `email_otp_codes` | hashed codes, attempts, purposes | **Delete** (cascade) | Includes unused codes of every purpose. |
| `app_events` (when APPEV-01 lands) | actor as HMAC or null, closed event enum | **Delete the rows of that actor** at step 4, or make the actor key unlinkable | The HMAC of `users.id` stays computable only while the secret and the id exist: either `DELETE ... WHERE actor = hmac(id)` in the same transaction, or null them (`UPDATE ... SET actor = NULL`). Prefer the delete for the actor's rows; aggregate counts that were already rolled up are not personal data. The APPEV-01 migration must reference this document. |
| Backend logs (`docker logs`, json-file, 3 x 10 MB) | scrubbed JSON: no e-mail, token or OTP (`observability/logger.ts`); may carry `user_id`, route, status, IP if added by the proxy | **Not edited.** Expire by rotation | Maximum age is bounded by size, not time (section 9). |
| Caddy access log | IP, path, user agent; OBS-01 plans to drop the query | **Not edited.** Expire by its retention | OBS-01 must declare it. |
| Mail provider (the SMTP account used for OTP and Keycloak mail) | mails sent to the address | **Out of our control** | Say so in the privacy page (PRIV-01). |
| Mailpit and the OTP sink | only in tests and local stacks, never production | Nothing to do in production | The e2e specs delete their own users. |
| Backups (`backups/<stamp>/travelmap.dump`, `keycloak.dump`, off-site copy) | everything above, as of the backup | **Not edited.** Expire by `BACKUP_KEEP` | Plus the deletion ledger so a restore does not resurrect the person (section 9). |
| Browser (local/session storage, SW caches) | session hint, drafts, caches | Cleared by the app on sign-out (`clearUserStorage`, existing) | After deletion the page clears it too. |

What is **not** personal data and stays: aggregate counters if any, the migrations, the fact that "some account was
deleted at time T" in the deletion ledger with only the Keycloak `sub` (a random UUID that points to nothing once
the user is gone).

## 4. Interfaces (proposed)

All under `/api/users/me`, all behind the existing auth and user middleware, all rate limited (section 11).

| Call | Purpose |
|---|---|
| `GET /api/users/me/export` | The JSON export (section 8). Sends `Content-Disposition: attachment`. Needs a normal session. |
| `POST /api/users/me/delete` | Starts the deletion. Body: `{ "confirm": "<the account's e-mail, typed>" }`. Needs a fresh sign-in (section 6). Answers `202 { state: 'deleting' }` or `200 { state: 'deleted' }` when everything finished inside the request. |
| `GET /api/users/me/delete` | State for a page that came back after a failure: `none`, `scheduled` (grace, section 7), `deleting`. After `deleted` the token is refused, so there is nothing to ask. |
| `DELETE /api/users/me/delete` | Cancel a scheduled deletion (grace option only). |

Built as `0017_account_deletion` (main); the later migrations were renumbered 0018 and up.
`deletion_state text null check in ('scheduled','deleting')`, `deletion_requested_at timestamptz null`,
`deletion_attempts int not null default 0`. No other table changes.

## 5. Order of operations, idempotent and resumable

The state lives in the `users` row (`deletion_state`) so any step can be repeated and a sweeper can finish a deletion
nobody is waiting for. Each step is safe to run twice.

1. **Lock and fence (one transaction).** `SELECT ... FOR UPDATE` the user's row. If `deletion_state` is already set,
   continue from the recorded state instead of failing (idempotent). Otherwise set `deletion_state = 'deleting'`,
   `deletion_requested_at = now()`, `tokens_valid_after = now()` (the existing security epoch, RI-01: every token
   issued before this instant is refused from now on, so no request can write into an account being erased).
2. **End the sessions and disable login in Keycloak.** Existing calls: `GET /users/{id}/sessions`,
   `DELETE /sessions/{id}`; plus `PUT /users/{id}` with `enabled=false`. This makes a failure in step 3 or 4 harmless
   (nobody can sign in with a half-deleted account). Keycloak answers 404 for a user that is already gone: treat as done.
3. **Erase the data (one transaction).**
   In one transaction: delete the actor's `app_events` rows (if the table exists), delete the trips (the cascade
   removes destinations, hotels, days, activities and the share slugs) and the OTP codes, then anonymise the row
   (`email = 'deleted-<id>@invalid'`, unique per row so `users_email_unique_idx` is never hit; `name = ''`,
   `avatar_url = null`, `preferences = '{}'`). From here the address is free in the database (F1 cannot happen for
   this address any more). Counts of deleted rows go to the log as numbers only.
4. **Delete the Keycloak user.** `DELETE /admin/realms/japan-trip/users/{id}`. 204 or 404 means done. Anything else
   (503, timeout: the existing `KEYCLOAK_ADMIN_TIMEOUT_MS` is 4 s) leaves `deletion_state = 'deleting'`,
   `deletion_attempts + 1`, and the request answers `202`.
5. **Finish.** `DELETE FROM users WHERE id = $1` (the tombstone), append the Keycloak `sub` and the UTC time to the
   deletion ledger (section 9), log `account.deleted` with the numbers and no identifiers.

Why the data goes before the Keycloak user: step 2 already makes the person unable to sign in, so erasing the data
next never races a live session, and the row left behind after step 3 holds no personal data to retry from. The
reverse order (Keycloak first) would leave personal data in the database with no identity able to ask for its
removal, which only a sweeper could finish. The cost of this order is that the data is gone even if Keycloak then
refuses to delete: the person asked for deletion, and the sweeper completes the identity part.

**Failure handling.**

| Failure | State left | What recovers it |
|---|---|---|
| Crash or error before step 1 commits | nothing changed | the user presses the button again |
| Keycloak down in step 2 | `deleting`, tokens refused by epoch | retry on the next request or by the sweeper; the account is already inert for the API |
| Crash in step 3 | transaction rolled back, `deleting` stays | retry |
| Keycloak down in step 4 | data gone, Keycloak user disabled, tombstone row | the sweeper |
| Crash between 4 and 5 | Keycloak user gone, tombstone row | the sweeper deletes the row (Keycloak answers 404) |

**Sweeper.** A script like `scripts/purge-unverified.sh` (same pattern: dry run by default, `--apply`, a `--max`
cap, a systemd timer installed by the owner, fail closed when the database cannot be asked). It finds tombstones with
`deletion_state = 'deleting'` older than 5 minutes and runs steps 2 to 5; after 10 failed attempts it stops and
`status.sh` reports it. It also handles the **orphans** of F1 (section 10). Idempotent by construction.

## 6. Keycloak: which role is needed

- The backend already holds the service account `travelmap-recovery` (`terraform/keycloak/main.tf`, REG-06), a
  confidential client with `service_accounts_enabled`, `full_scope_allowed = false`, the realm-management role
  **`manage-users`** assigned to its service account **and** listed in its scope
  (`keycloak_role.realm_management_manage_users`). The scope mapping is what makes the token carry the role; the
  recovery code already depends on it.
- Its current calls (`keycloak-admin.ts`): `GET` users, `PUT` user, sessions list and delete, credentials list and
  delete, logout. All fall under `manage-users`.
- **`DELETE /admin/realms/{realm}/users/{id}` is also covered by `manage-users`** in Keycloak's permission model
  (the user resource checks "manage" for modify and delete, "view" for read; `manage-users` implies view). So **no
  new role and no change to Terraform are needed**, and the client must not be given `realm-admin`. This is from
  Keycloak's documented behaviour and the existing code, **not tested here against 26.8.1**: the first test of the
  real-stack plan (section 12) is exactly "the service account deletes a throwaway user and gets 204".
- Blast radius, said plainly: that service account can already reset any user's password in the realm (a full
  takeover), so adding delete does not raise the ceiling, but it does make "a compromised backend deletes every
  account" possible. Mitigations that exist: Keycloak and the backend are only on internal networks, the secret is in
  `.env`, backups cover the realm; one new one in this design is the ledger and a per-hour global cap on deletions
  (section 11).
- The backend never takes the target from the request: it deletes `c.get('user').sub` only.

## 7. Re-authentication (step-up) and the grace period

**Step-up before deleting.** A stolen or left-open session must not be enough. Proposed, in the order of effort:

1. **Now, no new Keycloak configuration:** the frontend sends the user to the authorize endpoint with
   `prompt=login&max_age=0` (the passkey or password is asked again), returns to a confirmation page, and the backend
   requires the token's `auth_time` to be at most 300 seconds old, else `401 reauth_required`. Plus the typed
   confirmation of the e-mail address (against mistakes, not against attackers). Keycloak's own required action for
   password change already uses the same idea (`password_change_max_auth_age`, spec `idp-reauth`).
2. **Later, KC-STEPUP-01:** an ACR/LoA level (`acr.loa.map`) that the backend requires, which also lets passkey-only
   accounts prove "passkey, not password". It replaces the `auth_time` check; the endpoint contract does not change.
3. **Fallback if the token has no `auth_time`** (see unverified list): an e-mail code through the existing OTP
   machinery with a new purpose `account_deletion` (the `CHECK` of migration 0011 lists the purposes, so it needs a
   migration; the password-change OTP is the template).

**Grace period (OWNER DECISION).** Option A, immediate: steps 1 to 5 run in the request. Option B, N days: the request
only does step 1's fence plus `deletion_state = 'scheduled'`, ends the sessions and disables the Keycloak user
(`enabled=false`, so no login), sends a mail with a cancel link (a one-time token, same OTP table, purpose
`account_deletion_cancel`), and the sweeper runs steps 3 to 5 when `deletion_requested_at + N days` has passed.
Cancelling re-enables the user and clears the state. Cost of B: one more state, one mail template (en and es), one
branch in the sweeper, a cancel page. During the grace the data still exists, so the export is still possible.
Recommendation: **A with the export offered first** for this app (a personal planner with few users and trips that
can be exported); B only if the owner wants a safety net against regret.

## 8. Export

> Version 2 (ACC-01-EXPORT-V42) adds per trip `transits` (stops as indexes plus city names), `budget` (base
> currency, expenses, exchange rates, or `null`), `collaborators` (role, status and dates only: other people's names
> and e-mail addresses are not the account holder's data) and `calendar_feed` (`enabled`, created and renewed times,
> never the token, a capability like the share slug).
>
> Version 3 (COLLAB-02 follow-up) adds `account.collaboration`: `block_all_invitations` and `collab_emails` (the two
> invitation switches) and `blocked_owners`, the person's own block list as `{ name, blocked_at }`. Decision: the
> name is the display name the person already saw on the invitation (the same field `GET /api/trips/invitations/settings`
> returns), so the export shows them nothing new; never an e-mail address, a user id or the block's own id, because
> those would hand over another person's identifiers. Not in the export on purpose: invitations the person received
> (they belong to the owner's trip), ownership offers, and e-mail send stamps (`invite_notified_at`, operational
> counters, not content).
>
> Version 4 (BUDGET-01 transit link) adds the leg's optional price (`price_minor`, `price_currency`) to each `transits` entry and `transit` to each budget expense: the index of the leg it pays for in the same trip's `transits`, or `null`. The JSON sketch below is the version 1 shape.
>
> Version 5 (trip cover photo) adds, to each trip that has an uploaded cover, `cover: { content_type, version, size, data_base64 }`: the picture itself as one-line standard base64 (`image/webp` or `image/jpeg`), its 16-hex `version` and its `size` in bytes. A trip with no uploaded cover has no `cover` key (not `null`); a cover given as a link stays in `cover_image_url`. Only trips the person owns are exported, so the cover of a trip shared with them never is. Size: a cover is at most 120 000 bytes and the owner's covers at most 20 MiB together (174 covers of 120 000 bytes), so the base64 adds at most 26.6 MiB (27.8 MB) to the file; `MAX_EXPORT_BYTES` is therefore 32 MiB (it was 20 MiB), the test builds the worst case and checks it passes. The whole document is built in memory and measured before it is sent (no streaming); at the worst case that is about 28 MB of text, once as the string and once as the encoded body.

- `GET /api/users/me/export`, JSON, `Content-Type: application/json`, `Content-Disposition: attachment;
  filename="travelmap-export-<date>.json"`. Downloaded by the page (a button on the profile page and as a step before
  deletion), **never e-mailed** (no personal data in mail).
- Shape, versioned so it can evolve:

```json
{
  "format": "travelmap-export",
  "version": 1,
  "exported_at": "2026-10-24T12:00:00Z",
  "account": { "email": "...", "name": "...", "created_at": "...", "preferences": {} },
  "trips": [
    {
      "title": "...", "start_date": "...", "end_date": "...", "countries": ["JP"],
      "is_public": false,
      "destinations": [
        { "name": "Kyoto", "lat": 35.01, "lng": 135.76, "start": "...", "end": "...",
          "hotel": { "name": "..." },
          "days": [ { "date": "...", "label": "...", "color": "...", "activities": [ { "name": "...", "lat": 0, "lng": 0, "time": "...", "notes": "..." } ] } ] }
      ]
    }
  ]
}
```

- Built from the same serializer as the trip detail endpoint, so what the user sees is what they get; internal ids,
  `keycloak_id`, OTP rows and password data are **not** included. The share slug is not exported (it is a capability,
  and the person can see the link in the app): the export says `is_public` only. OWNER DECISION: include it or not.
- Only the signed-in user's rows (the same `user_id` filter as every trips query; a test with two users).
- Size: capped (32 MiB since version 5, then `413`; it was 20 MB) and the rate limit below.
- Not exportable and said so on the page: passkeys and passwords (Keycloak does not release credentials).
- Other formats (CSV, GPX, iCal) are not part of this item; the JSON is the portable one. OWNER DECISION: is JSON
  enough, or should GPX of the places also be offered (map apps)?

## 9. Backups, logs and what "deleted" means

Backups cannot be edited to remove one person, and the repo's own restore note says a backup "can also resurrect
state removed afterwards (deleted users...)". Statement to publish (privacy page, PRIV-01) and enforce:

> When you delete your account we erase your data from the live database and from the sign-in service immediately
> (or after the grace period you chose). Encrypted backups made before that moment keep a copy until they are
> rotated out: at most **14 daily backups, so up to 14 days** locally, and the same for the off-site copy. Those
> backups are not read for any purpose, and if one is restored your deletion is applied again before the service
> starts.

Mechanisms needed for the last sentence:

- A **deletion ledger**: `state/deleted-subs.log` on the server **outside the backup directory** (it is rewritten on
  every deletion; the backup scripts must not rotate it away, and it is kept at least as long as the longest backup
  kept, then trimmed). One line per deletion: Keycloak `sub` and UTC time, nothing else (a random UUID points to
  nobody once the user is gone).
- `restore.sh` replays the ledger after restoring: for each `sub`, delete the Keycloak user if present and the app row
  and its cascade (the same steps 3 to 5, idempotent). A shell test in `deploy/selfhost/tests/` restores a backup
  that contains a person and checks they are gone afterwards.
- **Retention numbers to confirm** (OWNER DECISION): `BACKUP_KEEP=14` is a count of backups, so the time is 14 days
  only while the daily timer runs daily; the off-site copy follows `BACKUP_RCLONE_REMOTE`'s own retention, which this
  repo does not set (unverified). If the owner wants a hard promise it should be stated in days and the off-site
  rotation made explicit.
- **Logs.** The backend logs carry no e-mail, token or OTP by construction (`scrubString` and the sensitive-key list).
  Docker's json-file driver keeps 3 files of 10 MB, so age depends on traffic, not time. Caddy's access log (IP,
  path) needs the retention OBS-01 declares. Deletion does not rewrite logs; the statement says "rotated out within
  N days" with N from those settings.
- **Share links in caches.** A public trip page fetched by someone else may sit in their browser or the service
  worker cache; deletion makes the API answer 404 and nothing else can be done. The public route's `Cache-Control`
  must be short (unverified: check `routes/public.ts` answers when building).
- **Mail provider.** Mails already sent stay in the provider's logs; out of our control, stated on the page.

## 10. F1: signing up again after a deletion

Two sources of the problem, two fixes:

1. **Deletions made through the new flow** free the address in step 3 (the row is anonymised and later removed), so a
   new sign-up finds no conflict. Nothing else is needed for them.
2. **Deletions made by hand in the Keycloak console** (and any past ones) leave the old app row with the old `sub`.
   Self-healing, and safe, because the proof is the *new* account:
   - On `EmailConflictError`, the backend asks Keycloak (`GET /users/{old keycloak_id}`) whether the old identity
     still exists. If it does, the conflict is real (a recreated realm or a different login for the same address):
     keep the 409, but with an honest message and code (`email_conflict`: "This address already has an account with
     a different sign-in. Contact the owner.") instead of "We couldn't load your trips".
   - If Keycloak answers 404 **and the new token's e-mail is verified** (`email_verified` true, which sign-up with the
     code guarantees), run steps 3 and 5 for the old row (erase its data, free the address), then continue with the
     new user. This is not relinking by e-mail: nothing of the old account is handed to the new one, it is erased.
   - OWNER DECISION: erase the old data automatically (recommended: the person or the owner already deleted the
     identity) or keep it for N days for the owner to look at first.
   - The sweeper does the same for all orphans in one pass (`app users whose sub is not a Keycloak user`), dry run
     first, with the `--max` cap.
3. Test: `real-stack-sessions:3` today pins the broken behaviour; it becomes "re-signup after deletion works and the
   dashboard is empty", and a second spec keeps the honest 409 for the real-conflict case.

## 11. Abuse and denial of service

- **Fresh sign-in plus typed confirmation** (section 6) is the main control; the confirmation also blocks a
  mis-click.
- **Rate limits** with the existing `rateLimit` middleware: `delete` 3 per hour per user and 10 per hour per IP;
  `export` 5 per hour per user; `GET` state 60 per minute. A global cap of deletions per hour (proposal: 20) turns a
  bug or a compromised session store into an alarm instead of a wipe-out, and the sweeper obeys it too.
- **Concurrency.** Two delete requests at once: the row lock of step 1 serialises them, the second sees `deleting`
  and returns the same `202`. A write racing the deletion is refused by the `tokens_valid_after` epoch.
- **Cost.** One delete is one cascade over the person's trips. There is no per-user trip cap in the schema that this
  design verified; if a very large account is possible, run step 3 in batches of trips inside the same logical
  operation (state stays `deleting` between batches) so a single transaction cannot hold locks for long.
  Measure with a 500-trip account in the real-stack test.
- **Export** is read-only but unbounded: streamed, capped, rate limited, and it must not be served from a shared
  cache (`Cache-Control: no-store`).
- **Keycloak outage.** The 4 s timeout and `202` keep requests short; the sweeper retries; the status script reports
  stuck tombstones. A deletion never answers "done" before step 4 returned 204 or 404.
- **Griefing others.** Impossible by construction: the target is the token's `sub`; there is no admin or id parameter.
- **Admin deleting other people's accounts** is a separate decision (section 14): by default the owner uses the
  Keycloak console and then the sweeper erases the orphan data, which needs no new endpoint.
- **Enumeration.** The endpoints answer only about the caller; the sign-up and recovery flows are unchanged.

## 12. Test plan (real stack)

Backend unit and database tests (Vitest, real Postgres in CI, a fake of the Keycloak admin API like the recovery tests):

- the state machine: every step run twice gives the same result; a crash injected after each step (throw in a hook)
  and the retry finishes; Keycloak 404 counts as done; 503 leaves `deleting` and the next call completes.
- the cascade: a user with 3 trips, destinations, hotels, days, activities, a shared trip and OTP rows: zero rows
  left in every table, and rows of a second user untouched; the share slug answers 404.
- `app_events` rows of the actor gone (once APPEV-01 exists); the tombstone holds no e-mail, name or preferences.
- the epoch: after step 1 a token issued earlier gets 401; a write in flight fails.
- step-up: no `auth_time`, stale `auth_time` (> 300 s) and fresh `auth_time` against the endpoint; wrong typed
  confirmation; another user's confirmation.
- export: shape and `version`, two users isolated, size cap, no ids or credentials in the body, `no-store`.
- rate limits and the global cap; concurrency (two parallel POSTs).
- F1: orphan row plus new sign-up with verified e-mail heals; with an unverified e-mail stays 409; real conflict
  (old identity still in Keycloak) stays 409 with the honest code.

Real-stack Playwright (`tests/e2e/real-stack-account.spec.ts` family, throwaway Keycloak only, `E2E_ALLOW_NON_LOCAL`
rules apply):

1. **Service account can delete** a throwaway user: `travelmap-recovery` token, `DELETE /users/{id}` answers 204
   (settles the `manage-users` question on the real 26.8.1).
2. Sign up, create a trip, share it, export (compare with what the UI shows), delete with a fresh passkey sign-in
   (virtual authenticator): Keycloak user 404 via the admin API, database counts zero, public link 404, sign-in with
   the old address fails, sign up again with the same address works and the dashboard is empty (F1).
3. Stale session: deletion refused with `reauth_required`; the page offers the fresh sign-in and comes back to the
   confirmation.
4. **Resumability:** stop the Keycloak admin path (block the service account's secret or stop Keycloak), delete,
   see `202 deleting` and the page's honest message; restore Keycloak, run the sweeper, everything finishes.
5. Manual console deletion, then sign up again: heals (section 10).
6. Restore drill (`deploy/selfhost/tests`): backup with a person, delete, restore, replay the ledger: the person is
   gone again.
7. Grace option, if chosen: schedule, sign-in refused, cancel mail link works, expiry erases.
8. No-emoji and square-corner UI tests (`ui-no-emoji`, `ui-square-corners`) cover the new page and dialog.

## 13. Not verified

- That `manage-users` alone allows `DELETE /users/{id}` on Keycloak 26.8.1 (documented behaviour, not run).
- That the access token carries `auth_time` in this realm with `full_scope_allowed = true`, and that it still does
  once KC-POL-01 removes full scope (the dedicated scope must keep the claim).
- That `prompt=login&max_age=0` works with the passkey-first login theme and returns to the registered redirect pages.
- The off-site backup retention (not configured by this repo) and the real age of the backend and Caddy logs.
- The public route's `Cache-Control`, the worst-case cascade time for a very large account, and whether the SMTP
  provider keeps copies and for how long.

## 14. Build order (one focused commit each, after the owner decisions)

1. Migration (`deletion_state` columns) and the state machine with a fake admin client, unit tests (M).
2. Keycloak admin `deleteUser` and `disableUser` next to the existing calls, tests (S).
3. Endpoints, step-up check, rate limits, export (M).
4. Sweeper script, timer installer, `status.sh` line, kit tests (S/M).
5. Deletion ledger and `restore.sh` replay with a kit test (S).
6. Frontend: profile page section (export button, delete dialog with typed confirmation, the fresh sign-in
   round trip), en and es strings (M; after I18N-01 if that comes first).
7. F1 self-healing and the honest message (S).
8. Real-stack specs (M). Docs: `SELF-HOSTING.md`, privacy page text (with PRIV-01).

Total: about 2 to 3 weeks of work, high risk because it touches Keycloak, the database and backups together (REG-08).

## 15. OWNER DECISIONS needed

1. **Grace period:** immediate (recommended, with the export offered first) or N days with a cancel mail (7 days
   suggested if chosen).
2. **Backup retention promise:** state "up to 14 days" (today's `BACKUP_KEEP=14` with a daily timer) or set a
   different number; and make the **off-site** rotation explicit, since this repo does not set it.
3. **Can an admin delete other accounts?** Recommended: no endpoint; the owner deletes in the Keycloak console and
   the sweeper erases the data (so no "delete any user" power exists in the API).
4. **Export format:** JSON only (recommended), whether the share slug is included (recommended: not), whether GPX or
   CSV should follow.
5. **Orphan data after a manual Keycloak deletion (F1):** erase automatically when the same address signs up again
   (recommended) or hold it N days.
6. **Step-up strength:** `prompt=login` plus `auth_time` now (recommended), or wait for KC-STEPUP-01 (ACR); and
   whether to also require the e-mail code.
7. **Whether the deletion ledger (random Keycloak ids, no e-mail) is acceptable** as the one thing kept after deletion.
8. **Wording of the privacy statement** about backups, logs and the mail provider (PRIV-01).
