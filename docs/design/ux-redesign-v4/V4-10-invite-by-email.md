# V4-10 — Invite someone who has never signed in

Status 2026-12-07: built (backend migration 0034, tests, copy). Not deployed until the owner runs the update.

## Problem
Inviting an address with no verified account inserted nothing and the owner got the same neutral answer: the invitation was lost, and the owner had to ask the person to sign in once and invite again (V4-01 note).

## Decision
Keep the invitation, but never write to the address until it proves itself.

* New table `pending_email_invitations` (0034): trip, inviter, lower-cased address, role, 14-day expiry, unique per trip and address.
* `inviteByEmail` stores a row only when no VERIFIED account owns the address. Blocked people, duplicates and existing members still go through the ordinary statement, so the answer stays identical (202) in every case.
* `markEmailVerified` (first proof only: sign-up verification, recovery, the verify route) calls `materializeEmailInvitations`: each live stored invitation becomes a normal PENDING `trip_collaborators` row (fresh 14 days, same role and inviter). It is skipped when the person blocks all invitations or blocked that owner, when the owner is the person, or when the owner no longer owns the trip. Every stored row for the address is erased afterwards.
* The invitee still accepts in the app. A forwarded message grants nothing, because nothing is sent.

## What this does NOT do (on purpose)
* No e-mail to the invited address. `COLLABORATION.md` section 4 forbids mailing an address the app has not verified; sending to strangers is an abuse and reputation risk (the sender is a single Gmail account). The owner decided on 2026-12-08 not to buy a custom domain, so this stays out of scope. If it is ever wanted, it needs its own caps (per owner, per recipient, global), a suppression list and a sending domain with DKIM/DMARC. The owner is told in the confirmation to let the person know.
* No new row in the owner's member list: the neutral answer is kept.

## Limits and privacy
* Stored rows count toward the existing ceilings (10 per trip, 20 pending per owner), so inviting people without accounts is not a way around them. Expired rows of a trip are purged on its next insert.
* Account deletion erases rows that name the deleted address and rows the person sent (a third party's address is not kept past its purpose).
* Rollback: an older backend image ignores the table.

## Tests
`backend/src/routes/email-invitations.test.ts` (store, uniform answer, no mail, materialize with role and inviter, expiry, both kinds of block, owner transferred the trip, ceiling, renewal, verified account keeps the ordinary path). The rate-limit test in `collaboration.test.ts` now cycles a few addresses because distinct ghosts reach the 409 ceiling first.

## Owner actions on deploy
The migration runs with `update.sh`. Nothing else.
