# Multi-traveller trips (collaboration)

Status: sections 1 to 12 are the original analysis (2026-10-27) that led to COLLAB-01; section 13 records the follow-ups built afterwards (COLLAB-02, decisions delegated by the owner) and wins where the two differ. Date: 2026-10-27, addendum 2026-11-06. Task DESIGN-GEMINI-01, part 2 of 4. Source of the idea: `docs/audits/2026-10-26-AUDITORIA-GEMINI.md` section 13.4 ("invite registered users by e-mail with roles Editor or Companion").

Tags: VERIFIED = read in this repo (file given); ASSUMED = my inference; not verified = could not confirm.

## 1. Summary

Today a trip belongs to one user and is either private or public read-only through a random link. Collaboration changes the most security-sensitive rule in the backend, "a trip is reachable only by its owner", into "by its owner or by a member with a role". Every route, every query, the share link, the delete rules and the privacy story are touched. It is the highest-risk item of the four documents in this series. The smallest useful slice is a **read-only companion**: an invited registered user can see a private trip but cannot change anything, so the write path and its concurrency problems stay untouched.

## 2. What exists today (VERIFIED)

* `trips.user_id` is the single owner, `ON DELETE CASCADE` from `users` (`backend/src/db/schema.ts`).
* Every nested resource is resolved by one query that matches the trip id **and** the owner (`backend/src/db/queries/ownership.ts`, `resolveChain`). There is deliberately no "forbidden" outcome: a foreign trip is indistinguishable from a missing one (SEC-22), so ids cannot be enumerated.
* All `/api/trips` routes run `authMiddleware`, `dbMiddleware`, `ensureUserProvisioned`, `requireVerifiedEmail` (`backend/src/routes/trips.ts`). Trip creation is rate limited per IP and per user.
* Sharing is `is_public` plus a `public_slug` UUID, read through `GET /api/public/trips/:slug` (`backend/src/routes/public.ts`). Open bug F8: re-sharing republishes the same slug, so a revoked link comes back to life (`.planning/ROADMAP.md`, v4.1 list).
* `users.email` is unique case-insensitively (`users_email_unique_idx`), and `email_verified_at` records proof of ownership of the address in this app.
* The editor has a save queue with last-writer-wins semantics per request; whether two concurrent editors would corrupt a trip: not verified, and not a case that exists today because there is one writer.

## 3. Roles

| Role | Sees private trip | Edits content | Manages members | Shares publicly | Deletes trip |
|---|---|---|---|---|---|
| Owner | yes | yes | yes | yes | yes |
| Editor | yes | yes (destinations, days, activities, hotel) | no | no | no |
| Companion | yes | no | no | no | no |

Rules: exactly one owner per trip; ownership transfer is out of scope for v1; leaving a trip removes only your membership; a member never sees the member list's e-mails of other members unless the owner allows it (privacy, section 7). Editors cannot change the trip's name, dates, countries or visibility (they are trip-level facts the owner decides); that avoids most conflicts about what the trip is.

## 4. Invitation by e-mail, registered users only

* The owner types an e-mail. The server looks it up in `users` (case-insensitive). If it matches a user with `email_verified_at` set, a pending invitation row is created. If it does not match, the response must be identical (same status, same body, same timing as far as practical) to avoid turning the form into an account-existence oracle. The owner is told "if that person has an account, they will see the invitation". No e-mail is sent to unregistered addresses: the app must never mail an address it has not verified (the project already treats this carefully; sign-up verification mail is the one exception and is capped per IP, per user and per address in `rate-limit.ts`).
* The invitee sees the invitation inside the app (dashboard) and accepts or declines. Accepting is an authenticated action by the invited user id, never a token in a link, so a forwarded e-mail grants nothing.
* An optional notification e-mail to a **verified** registered user is a later nicety, with its own per-owner and per-recipient caps, and a "stop inviting me" switch. Not in the first slice.
* Limits to propose: at most 10 members per trip, 20 pending invitations per owner, 30 invitations per owner per day.
* Invitation states: `pending`, `accepted`, `declined`, `revoked`, `expired` (for example after 14 days). Accepted creates the membership; revoke deletes it.

## 5. Authorization cascade changes

The central change is `resolveChain` (and its callers in `ownership.ts`, plus every query that filters on `trips.user_id`, including list queries and the public read). Today:

```
WHERE trips.id = :id AND trips.user_id = :caller
```

With members it becomes "owner, or has a membership row with a role that allows the action":

* Read paths (trip, destinations, days, activities, hotel, trip list): owner or any accepted member.
* Write paths on destinations, days, activities, hotel: owner or editor.
* Trip-level writes (rename, dates, countries, visibility), delete, member management: owner only.

Requirements that must survive:

1. **SEC-22 stays.** A caller with no membership still gets `not_found`. A companion who tries a write should get a `403`/`404` decision made once and documented; since the companion already knows the trip exists, a clear `403 read_only` is acceptable and helps the UI, but only for trips the caller is a member of.
2. **One query, one decision.** Do not add a second SELECT for the role: join the membership in `resolveChain` and return `{ role }`, so there is no round trip added and no gap between check and use. The action-to-role table lives in one function with a test per route.
3. **Every list that returns "my trips" gets a second source** (owned plus member of), with a `role` field so the UI can hide controls. The UI hiding is cosmetic; the server enforces.
4. **Row count and cascade:** `trip_members` rows are deleted with the trip (`ON DELETE CASCADE`) and with the member's user (account deletion, ACC-01 in the v4.1 list). Account deletion of an owner deletes the trip for everyone; the member must be told before accepting ("this trip is owned by X; if X deletes the trip it disappears"). Ownership transfer on owner deletion is out of scope.
5. **Token epoch and sessions** (`tokens_valid_after`) already invalidate a recovered account's old tokens; memberships do not need changes there.
6. **Rate limits and per-user quotas** (trip count caps, if any) count owned trips only; members consume the owner's storage, not their own.
7. **Tests:** the existing `ownership.test.ts` pattern (trip tree with two owners) extends to a matrix of roles by routes. Every route in `trips.ts` must appear in the matrix, enforced by a test that fails when a new route is missing from it. That test is the main safety net for the whole feature.

## 6. Interplay with share and revoke (F8)

* Public link and membership are independent mechanisms. A member does not need the public link; revoking a member does not touch the link; making the trip private does not remove members.
* F8 must be fixed first. Today re-sharing republishes the same `public_slug`. With members, an editor-visible "share" control would multiply the confusion, so only the owner may toggle public, and revoke must **rotate** the slug (new UUID on every publish, old one answers 404). That is the F8 fix proposed in the roadmap and is a prerequisite, not part of collaboration itself. Order: F8, then COLLABORATION.
* The public view must never show member e-mails or names; it shows what it shows today. Companion role must not be implemented by handing out the public slug (a leaked slug would then reach a "private" trip).
* A member who sees a private trip must not be able to copy its content into a public trip of their own without the owner knowing; that is a product question, not a technical control. State it in the invitation text: "anything you can see, you can copy".

## 7. Abuse and privacy risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Invitation spam / harassment | A user can push unwanted trips into another user's dashboard | Per-owner caps, decline and "block this inviter", invitations visible only to the invited user |
| Account enumeration | The invite form tells whether an e-mail has an account | Identical response; invitation only becomes visible after the invitee logs in |
| Leaking e-mails of members | Members learn each other's addresses | Show display names only; e-mail only to the owner |
| Insider with Editor role damages the trip | Deletes days or activities | Editors cannot delete the trip; an undo or history is not built: ASSUMED needed for any editor slice (not for companion) |
| Concurrent edits | Last-writer-wins corrupts or loses edits | Not verified how the save queue behaves with two writers; needs a version column or per-row `updated_at` check before Editor ships |
| Account takeover amplification | A recovered or squatted account gets access to trips shared with it | Only invite users with `email_verified_at`; the password campaign already drops unverified accounts' credentials |
| Data retention after leaving | A removed member kept a copy | Cannot be prevented; say so |
| Legal/privacy | A trip holds hotel names, dates, locations of several people | A short privacy note; deletion and export of a member's data belong with ACC-01 |
| Realtime expectations | The audit title says "real time"; this design is not real time | Polling or refresh on load; no WebSocket on the single server in v1 |

## 8. Migration sketch (numbers are provisional)

Migration numbers 0015 to 0019 are taken (app_events, client_errors, account_deletion, transits, trip_budget), so collaboration is 0020 (`0020_trip_collaborators.sql`; later renumbered from 0019 when main took 0017).

```sql
-- 00NN_trip_members.sql
CREATE TABLE trip_members (
  trip_id    integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text    NOT NULL CHECK (role IN ('editor','companion')),
  invited_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX trip_members_user_idx ON trip_members (user_id);

CREATE TABLE trip_invitations (
  id         serial PRIMARY KEY,
  trip_id    integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  invitee_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text    NOT NULL CHECK (role IN ('editor','companion')),
  invited_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     text    NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, invitee_id)
);
```

Additive only; existing rows and routes are unchanged until the cascade change ships behind a feature flag. The repo's schema guard and migration tests (`backend/src/db/schema-guard.ts`, `migrations.test.ts`) must be updated with it. Rollback: drop the two tables; no existing data depends on them. The owner row stays `trips.user_id`; there is no `owner` row in `trip_members`, which keeps every current query valid.

## 9. Why this is high risk

1. It rewrites the authorization rule that every other feature relies on, in the one place (`ownership.ts`) where a mistake becomes a data leak instead of a bug.
2. SEC-22 (no existence oracle) is easy to break with a helpful error message.
3. It creates the first user-to-user interaction (invitations), hence the first spam/harassment surface, in an app that has so far had none.
4. It is the first time two people can write the same rows, which exposes concurrency behaviour that is untested (section 7).
5. It couples to account deletion (ACC-01, flagged high risk and not built), F8 (open), and privacy text that does not exist yet (`privacy.html` is PRIV-01, not built).
6. The Playwright/real-stack coverage for two users with two sessions does not exist: not verified; two-user flows need a second account in the real-stack scripts.

## 10. Recommended scope for a first slice: read-only companion

Slice 1 (M):

* Tables `trip_members` and `trip_invitations`, but only role `companion` is accepted by the CHECK in the first migration (widen later).
* Owner invites a verified registered user by e-mail; the invitee accepts in-app; the owner can revoke; the member can leave.
* The role matrix applies to read routes only. All write routes stay owner-only, so no write path changes.
* Companion sees the trip in the same read-only view as the public page (`trip.html`) with the "Today" card; no editor access (`trip-edit.html` redirects with a message).
* The role-by-route test (section 5, item 7) ships with this slice.
* No e-mail notification, no member e-mails shown, no real time.

Slice 2 (L, only after slice 1 has run for a while): Editor, after a concurrency check on the save queue and a per-row version or timestamp guard. Slice 3: notification e-mail and ownership transfer.

Prerequisites: F8 (rotating the slug) done; a decision that PRIV-01's privacy text will mention members.

## 11. What I could not verify

* How the editor save queue behaves with two writers.
* Whether any current query outside `ownership.ts` filters on `trips.user_id` (a full grep of callers was not done; the matrix test in section 5 is meant to catch them).
* Real-stack coverage for two sessions.
* Whether the audit's "real time" wording was meant literally.

## 12. Recommendation

**GO for slice 1 (read-only companion), after F8 is fixed. NO-GO for Editor in the same change and for any real-time editing.** Reason: slice 1 delivers the "plan together, travel together" value (everyone sees the plan) while leaving every write path owner-only.

Exact owner decision needed: "Approve a read-only companion role (invite a verified registered user by e-mail, accept in-app, owner revokes), to be built after the F8 slug-rotation fix, with Editor deferred? Yes / No. And: may members see each other's display names (e-mails visible to the owner only)?"

## 13. Addendum: follow-ups built after COLLAB-01 (COLLAB-02)

What COLLAB-01 shipped (migration 0020): roles `viewer` and `editor`, invitations to verified accounts with one uniform `202` answer, accept or decline in the app, owner-only budget and booking references, "Shared with me". It left five things open. The owner delegated the decisions to the implementer; they are recorded here before the code, one subsection per slice, and each slice is its own commit with its own migration (0025 to 0029, forward-only, `IF NOT EXISTS`). Separate migrations, not one file, so every commit builds, tests and rolls back on its own.

Numbers that apply to the whole addendum live in code constants and are repeated here:

| Constant | Value | Where |
|---|---|---|
| `INVITATION_TTL_DAYS` | 14 | `backend/src/db/queries/collaborators.ts` (invitations and ownership offers) |
| members + invitations per trip | 10 | unchanged (`COLLABORATOR_LIMITS.perTrip`); expired invitations still count until removed or resent |
| live pending invitations per owner | 20 | unchanged, but expired ones no longer count |
| invitation attempts | 30 per user per day, 60 per IP per hour | unchanged (`collabInvitePerUser/PerIp`); Resend counts as an attempt |
| invitation e-mails | 10 per owner per 24 h, 3 per recipient per 24 h | slice 5 (`EMAIL_CAPS`) |

### 13.1 Invitation expiry

* A pending invitation carries `expires_at` (set when it is created or resent; `created_at + 14 days` for rows that existed before 0025). Expiry is **lazy**: nothing runs on a timer; every read compares `expires_at` with `now()` in SQL. No cleanup job is needed because the per-trip cap bounds the rows; an owner clears old ones with Remove.
* The invitee never sees an expired invitation (it is not listed). The owner sees it in the panel as **Expired** (a word plus a tag, never colour alone) with **Resend**. Resend sets a new `expires_at`, keeps role and person, and is only for pending rows of that trip.
* Inviting the same address again while its invitation is expired behaves like Resend (same uniform `202`, the role is not changed). A live pending invitation, an accepted member, an unknown or unverified address, and the owner's own address still insert nothing and answer the same.
* Accepting an expired invitation fails with `410 invitation_expired` and a clear message. This is not an oracle: the invitation is the caller's own row, and "not yours" and "does not exist" keep answering the same `404`.
* Threat: none new for the owner's form, whose answer stays uniform; the invitee-side `410` reveals only what the invitee could already see.

### 13.2 Stop inviting me (block)

* Two switches, both on the invitee's side and both server-side: **block one owner** (rows in `invitation_blocks`, created from an invitation: "Decline and block NAME") and **block everyone** (`users.block_all_invitations`). They are dedicated columns and a table, not `users.preferences`: that JSON is replaced wholesale by `PATCH /api/users/me`, so an unrelated save from an older client would silently switch a block off.
* The check is inside the same `INSERT ... SELECT` that already decides whether the address exists (`NOT EXISTS (blocks)`), so a blocked invitation is not created, takes the same code path and the same single statement, and the owner's `202` is byte-identical. A blocked invitation does not count toward the owner's quotas (no row exists).
* Blocking deletes the pending invitations from that owner (or from everyone) and any ownership offer from that owner. It does not remove memberships already accepted: leaving a trip is its own action, offered next to it. Unblocking never recreates anything; the owner has to invite again.
* The block list is the invitee's data: GET shows owner display names (the invitee already saw those names on the invitations); the owner never learns about it.
* Threats: harassment (the reason it exists), oracle (uniform answer), block-list leak (only the blocker reads it), stale block after the owner deletes the account (explicit delete in the deletion statement, section 13.6).

### 13.3 Ownership transfer

* **Two steps, not typed confirmation.** The owner proposes to one existing collaborator; the recipient accepts in "Shared with me". The alternative (immediate transfer after typing the trip name) protects against a mis-click but not against the real risk, which is handing a trip, its cost and its owner-only data to someone who did not ask for it, or to an account the owner mistook for somebody else. A pending offer is reversible (the owner cancels, it expires after 14 days, the recipient declines); an immediate transfer is not.
* Only an **accepted** collaborator whose e-mail is **verified** can receive an offer (checked when the offer is made and again when it is accepted). One offer per trip (a new offer replaces the old one). The offer dies if the owner changed, if the recipient is no longer a member, or if it expired.
* On acceptance, in ONE SQL statement of data-modifying CTEs (one transaction on every driver; the Neon HTTP driver has no interactive ones), every part gated on the trip really having moved: `trips.user_id` moves to the recipient; the recipient's membership row is deleted; the previous owner becomes an **editor** (they keep working on the plan and can leave; the new owner can remove them or change the role); pending invitations on the trip are deleted (the new owner invites again, nobody joins a trip under an owner they did not choose); the public link is made private with a **new** `public_slug` (the old URL is dead, the new owner publishes on purpose); the calendar subscription link is switched **off** and its token deleted (the new owner turns it on and gets a new one); members the former owner had invited are re-pointed at the new owner (`invited_by` cascades from `users`, so without this, purging the former owner's placeholder row an hour after deletion would have removed them from the trip).
* **Consequences stated in the confirm text, both sides:** the budget (currency, rates, expenses) and the booking reference codes are owner-only data, so they move with the trip to the new owner and the previous owner stops seeing them. Nothing is copied.
* Account deletion (ACC-01) deletes the trips where `user_id` is the deleted account. A transferred trip belongs to the new owner, so it survives the former owner's deletion; the former owner's editor row goes with the account (removed by the deletion statement, not by a cascade, because the placeholder `users` row is kept for an hour). The reverse also holds: if the NEW owner deletes the account, the trip goes, as before; the offer text says so. Offers to or from a deleted account are removed by the same statement. Tested in `account/deletion-v42-data.test.ts`.
* Threats: hostile takeover (only the owner starts, only the named verified member accepts, both with explicit text), offer replay (the offer is deleted when answered and carries the owner it was made by), trip-dumping spam (one offer per trip, only to members who accepted an invitation, decline and leave exist), race between transfer and delete (one transaction, `trips.user_id` is compared in the `UPDATE`).
* The block switch is not consulted for offers: an offer only reaches somebody who already accepted an invitation, and **Leave** plus **block** ends it. A block action cancels offers from that owner.

### 13.4 Two writers: optimistic concurrency

* Verified before building: the editor saves per resource (`PATCH` destination, day, activity, transit, `PUT` hotel), last writer wins, and nothing detected two writers. With editors this loses edits silently.
* Mechanism: an integer `version` (default 1) on destinations, hotels, days, activities and transits, bumped by every `PATCH`/`PUT` of that row and returned in the row and as the `ETag` response header. The client sends `If-Match: "<version>"` with the version it last saw. A stale value answers **`409 stale_trip`** and writes nothing; the message is "Someone else changed this trip; reload to see their changes". Per row, not per trip, so two people editing different places never conflict, and a person's own consecutive saves never conflict with themselves (each response carries the next version).
* Never a silent overwrite: an **editor** must send `If-Match` (`428 precondition_required` without it). The **owner** may omit it on a trip with no editors (one writer, as before, so every existing client keeps working); on a trip with an accepted editor, a write without `If-Match` also answers `428`. The editor client always sends it.
* Not guarded on purpose: `POST` (creating), `DELETE` (the row is gone, a later `PATCH` of it answers 404 and the client shows the same reload message), reorder and move (they change position only, never the fields a `PATCH` writes, and bumping versions there would make every neighbouring row stale for the person who just moved one), and the trip's own facts (owner only, a single writer by design).
* `version` is projected out of the public payload (it is an internal counter).

### 13.5 Notification e-mail

* Optional and best effort, in the background (`waitUntil`), after the response is decided, so it can never change the owner's uniform `202` or its timing. It is sent only for a row that was actually created or renewed, to the **verified** address on that account, never to an address that was only typed.
* Two messages: to the invitee when invited (or when an expired invitation is resent), and to the owner when the invitation is accepted. English and Spanish from the same layout and tokens as the other mails (`email/layout.ts`, `config/email-theme.json`, radius 0, no images, no remote content). The only link goes to the app's dashboard; there is no token, accepting still happens signed in. The inviter's name and the trip name are escaped and shortened to 60 characters.
* Caps (counted in the database from `invite_notified_at`, so they hold across Workers isolates): 10 invitation e-mails per owner per 24 hours, 3 per recipient per 24 hours. Over a cap the invitation still exists and appears in the app; only the mail is skipped. Acceptance mails are bounded by the invitations that produced them and are claimed once per row (`accepted_notified_at IS NULL`).
* A user setting turns both kinds off (`users.collab_emails`, default on; `PUT /api/trips/invitations/settings { email_notifications }`, the checkbox in Invitation settings), and a blocked invitation sends nothing because no row exists. A column for the same reason as the block switch.
* Language: the account has no stored language, so the mail uses the language of the request that caused it (the inviter's, or the person who accepted). Known limit.
* Logs carry user ids and the event name, never an address, a trip name or a token (`collab.notice_sent` / `collab.notice_failed`).

### 13.6 Data categories (privacy and deletion)

New personal data: the invitee's block list (who blocked whom), ownership offers (from, to, trip), the two e-mail switches, and timestamps of invitation e-mails. All belong to the account holder, are removed by the deletion statement together with `trip_collaborators` (explicit deletes, because the `users` placeholder row outlives the data), and none is in a public payload. `docs/design/ACCOUNT-DELETION.md` is updated with it.

### 13.7 What was built, and what was not

Migrations 0025 (expiry), 0026 (blocks), 0027 (transfers), 0028 (row versions), 0029 (e-mail switch and stamps). Routes added to `routes/trips.ts` (every one is a row of the role matrix in `collaboration-matrix.test.ts`): `POST .../collaborators/:id/resend`, `POST /invitations/:id/block`, `GET|PUT /invitations/settings`, `DELETE /invitations/blocks/:id`, `GET /transfers`, `POST /transfers/:tripId/accept|decline`, `POST|DELETE /:tripId/transfer`.

Limits worth knowing: the invitation settings live in the dashboard's Shared with me area, which stays hidden until there is an invitation, an offer, a shared trip or a setting, so a person who has never been invited cannot switch "block everyone" on in advance; the e-mail language is the request's (no stored language); the block list and e-mail switches are in the account export from version 3 (`account.collaboration`, owner display names only); the editor shows one stale-save banner per dropped save until Reload; deletes, reorder, move and the trip's own facts are not version-guarded (see 13.4).
