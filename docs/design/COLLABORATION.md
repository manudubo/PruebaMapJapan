# Multi-traveller trips (collaboration)

Status: analysis only, for the owner's go/no-go. No code, migration or Keycloak change follows from this document. Date: 2026-10-27. Task DESIGN-GEMINI-01, part 2 of 4. Source of the idea: `docs/audits/2026-10-26-AUDITORIA-GEMINI.md` section 13.4 ("invite registered users by e-mail with roles Editor or Companion").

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
