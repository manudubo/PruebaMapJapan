# V4-01 Collaboration and roles

Branch `wp/v4-01-collab`. Evidence: production findings 2b and 2c (`01-production-findings.md`, on branch `claude/intelligent-lamport-1nfq58`).

## What changed

| # | Before | After |
|---|---|---|
| 1 | "People on this trip" did not show the new invitation until a reload; "Nobody else is on this trip yet" stayed on screen while the list was refreshed | After "Send invitation" the list is fetched again, the "Nobody else" line is hidden while the fetch runs, and only the newest answer is drawn (a slow older answer cannot put the old list back). The pending row says "Pending: has not accepted yet" and "valid until ..." |
| 2 | Own e-mail answered "Invitation sent" | Server: 422 `invite_self` (checked against the caller's own account only). Panel: "You cannot invite yourself." Every other address keeps the neutral 202 |
| 3 | Viewer saw disabled edit/delete, "Add a destination", "Changes save automatically", "Share"; note read "...which is owned." | Action buttons and the move-to-day select are hidden, fields stay as disabled values, the Share tool and the save line are hidden. `GET /api/trips/:id` now carries `owner_name` for collaborators. Copy: `collab.readOnlyBy` ("...which belongs to {owner}. Ask {owner} for the Editor role...") and `collab.readOnly` when the name is unknown (en and es); `collab.by` removed |
| 4 | Editor saw "Before you share" | Heading and checklist only for the owner (`share` permission). Server permissions untouched |
| 5 | "Plan your first trip" dominated the invitee's first screen | With no own trips, "Shared with me" is loaded at once; if it has invitations, ownership offers or shared trips, the section moves above the list and the empty state is one quiet line (`cards.noOwn`). The full empty state only when there is truly nothing |
| 6 | Invitation to an account that never signed in: silently nothing | See decision below |

## Decision for 6 (root cause and choice)

Root cause: the `users` row is created at the first signed-in API request (`ensureUserProvisioned` / `upsertUser`). An invitation is a `trip_collaborators` row with a foreign key to `users.id`, so an address with no row inserts zero rows. The server must also answer identically for unknown addresses (no account-existence oracle), so it cannot tell the owner.

Chosen minimal fix: keep the neutral answer and make the sentence the owner reads true for that case: "Invitation sent, if that person has an account. ... If they have never signed in to TPlan, it cannot reach them: ask them to sign in once, then invite them again." No leak, no schema change.

Not chosen: storing pending invitations by e-mail for addresses without a row and redeeming them at first sign-in. It needs a migration, a retention rule for e-mails of non-users and abuse caps. Owner decision if wanted.

## Tests

- `frontend/tests/collaboration.test.ts`: refresh after invite, self-invite words, hidden actions, owner-only checklist, owner name in the note (with and without), `loadShared` result, compact empty state.
- `frontend/tests/trip-view-es.test.ts`: Spanish read-only sentence.
- `backend/src/routes/collaboration.test.ts`: self-invite 422 (any case, nothing written), never-signed-in address (202, nothing written, works after the row exists), `owner_name` for collaborators only. Role x action matrix still green.
- `tests/e2e/mobile-collab-visible.spec.ts`: Viewer sees no Share tool, save line or "Add a destination".

## Not verified

- Playwright specs were edited but not run (no browsers in this environment).
- Real production behaviour of problem 1: the code already reloaded the list after inviting, so the exact production cause was not reproduced; the fix removes the stale "Nobody else" line and the stale-answer race. Check on production.
- No screenshots at 390/768/1280/1920 (ui-review not run); the compact empty state and the moved section are unseen.
- `frontend/tests/workflows.test.ts` and `build-toolchain.test.ts` fail on the base commit too (`qa-continuous-audit.yml` is not SHA-pinned); not touched.
