# The last passkey of a passkey-only account (ID-D05 / F7)

Status: investigated 2026-10-24; **built 2026-11-01 as "deleting through the backend"** (sections 6 and 7). The
identity-provider side is not enforceable by static configuration, so the rule moved to the backend and the realm
action is now switched off by default. Sections 1 to 5 are the analysis that led there and are kept as written (the
page-side check of section 3 was replaced). Everything that touches a real Keycloak is marked **UNVERIFIED**: this was
written without a running Keycloak 26.8.1.

## 1. What is known (verified earlier on the real realm)

`tests/e2e/real-stack-account.spec.ts` test 1 (finding F7): the profile page refuses to delete the last passkey, but a
direct request to Keycloak with `kc_action=delete_credential:<credential id>` shows Keycloak's confirmation page and,
once confirmed, removes the last passkey of a passkey-only account. The rule "register another passkey first" is
therefore only the page.

How bad it is: the account is not lost. Account recovery by the e-mail code (`routes/recovery.ts`) sets a password,
and Keycloak mails the owner of the account about every removed credential (`REMOVE_CREDENTIAL`,
`docs/design/EMAIL-TEMPLATES.md`). It is self-inflicted (or needs a live session in the browser, because the action
runs on Keycloak's cookie, not on a bearer token).

## 2. What static configuration can and cannot do

| Lever | Result |
|---|---|
| `keycloak_required_action` (Terraform) for `delete_credential` | The provider exposes `enabled`, `default_action`, `priority` and a free `config` map. Nothing documented there is a "minimum number of credentials". It can only switch the action on or off for the whole realm. |
| Authentication flows and conditions (`flows.tf`) | `delete_credential` is an application-initiated action (a required-action provider), not an execution in a login flow, so flow conditions never see it. |
| Realm settings / password policy / WebAuthn policy | No setting keeps one credential of each kind. |
| Account REST API | `DELETE /account/credentials/{id}` is refused (405) for WebAuthn credentials in this version (comment in `profile.ts`), which is why the page uses the action at all. |
| Custom code in Keycloak (a `RequiredActionProvider` that wraps `delete_credential`, or an event listener on `REMOVE_CREDENTIAL`) | The only place a real "never the last one" rule can live inside the IdP. A JAR in the image (`keycloak/Dockerfile`), built and maintained by the project. **Not built.** A listener can only react afterwards, and a passkey-only account without a passkey cannot sign in to be forced to enrol, so it would end in recovery anyway. |
| Deleting through the backend (admin API with the `travelmap-recovery` client, advisory lock per user, "last passkey" check there) | Feasible, and it would let the realm switch the action off without losing the feature. It replaces a cookie-bound action with a bearer-only request, so a stolen access token (5 minutes) could remove passkeys; that needs the step-up of ID-D04 (`auth_time` or `acr` required by the backend) first. **Not built.** |

## 3. What was built

1. **Page: decide on a fresh list.** `modules/passkeyDelete.ts`, wired in `pages/profile.ts`. When the person confirms a
   delete, the page re-reads the passkeys from Keycloak and only then sends the action; if the credential is the only one
   it shows the "register another passkey first" guard, if it is gone it refreshes the list, and if the read fails it
   deletes nothing. This closes the stale-count case of the audit (two tabs, or a passkey removed on another device).
   It is still the page: a hand-made link is not stopped by it.
2. **Page: say it when the action did nothing.** Before the round trip the page stores the credential id in
   `sessionStorage` (`travelmap.passkeyDelete.pending`, an id, no secret); after it, if that credential is still listed,
   a persistent `role="alert"` message says it was not removed. That also covers a realm where the action is off.
3. **Realm kill switch, off by default.** `terraform/keycloak/delete-credential.tf`, variable
   `delete_credential_action_enabled` (self-host: `DELETE_CREDENTIAL_ACTION_ENABLED` in `.env`, passed by
   `keycloak-apply.sh`). Default `true`: the action stays as it is. `false` disables it for the whole realm, so the
   direct link cannot remove the last passkey, at the price of **no passkey removal at all** in the profile page and in
   Keycloak's account console until the backend path of section 2 exists. Kept out of `flows.tf` and `main.tf`
   (`tests/e2e/idp-config.spec.ts` parses them).

Tests: `frontend/tests/passkey-delete.test.ts`, `terraform/keycloak/tests/delete-credential.tftest.hcl` (offline, mock
provider), `deploy/selfhost/tests/scripts.test.sh` (the variable reaches the tfvars and a bad value is refused).
The pinned real-stack test (`real-stack-account:1`) is unchanged: with the default the realm behaves as before.

## 4. UNVERIFIED (needs a real Keycloak 26.8.1)

- That the alias `delete_credential` exists in the realm with that name, so Terraform manages (updates) an existing
  action instead of failing. The first plan after this file must show only `keycloak_required_action.delete_credential`
  being created or changed; read it before applying.
- What Keycloak does with `kc_action=delete_credential:<id>` once the action is disabled. Expected: it logs that the
  action does not exist or is disabled and continues the login, the credential stays. It may instead show an error page.
- That Keycloak's account console and every other client of the realm do not rely on the action.
- That the page's fresh read sees the credential list without a cache (it is a `GET` with the bearer token, like the first
  read).

To verify, on a throwaway account: set `DELETE_CREDENTIAL_ACTION_ENABLED=false`, `./scripts/keycloak-apply.sh --dry-run`,
read `state/terraform/keycloak/plan.txt`, apply, open the direct link of `real-stack-account:1` for the last passkey
and expect the credential to remain. Roll back by setting the variable to `true` and applying again (the action is
updated, not destroyed).

## 5. Decision left to the owner

Switch the realm action off (closes the direct link, loses passkey removal), build the Keycloak provider (the real
fix, a JAR to maintain), or build the step-up plus backend deletion (no JAR, needs ID-D04 first). Until one of them,
the rule is a page rule with a recovery path and a mail notice behind it.

## 6. Built: deleting a passkey through the backend (2026-11-01)

`DELETE /api/users/me/passkeys/:credentialId` (`backend/src/routes/users.ts`), the option "deleting through the backend" of
section 2, with the step-up that was missing then (the `auth_time` check of the account deletion, ACC-01).

Rules, in the order the route applies them:

1. A verified address and a normal session. Rate limited (20 per hour per IP, 10 per hour per user). `503 try_again_later` when the
   server has no Keycloak service account (nothing is touched).
2. **A recent sign-in**: `auth_time` no older than 300 s (and not in the future by more than a minute), the same helper and the same
   `403 reauth_required` as the account deletion (`hasRecentSignIn`). The page answers it with `prompt=login&max_age=0` and finishes the
   delete when it comes back; a stolen access token (5 minutes) alone cannot remove a passkey.
3. A malformed id is `404 passkey_not_found` without asking Keycloak.
4. A per-user **lease** (`credential_leases`, migration 0022, 30 s, expires by itself) so two requests for the last two passkeys cannot
   both pass the check; the second gets `409 passkey_busy`. It is a row and not an advisory lock because the list and the delete are two
   HTTP calls to Keycloak, and a transaction-scoped lock cannot span them on the Neon HTTP driver (no interactive transactions).
5. The credentials of the user are read from Keycloak (`GET /admin/realms/{realm}/users/{id}/credentials`). The requested id must be one
   of **this** user's credentials and of type `webauthn-passwordless`; otherwise `404 passkey_not_found` (the same answer for an unknown
   id, another account's id and a password id: no oracle).
6. **The rule**: if it is the only passkey and the account has no `password` credential, `409 last_passkey` and nothing is deleted. An
   account that **also has a password may delete its last passkey**: it can still sign in. (Other credential types, such as an OTP
   authenticator, do not count as a way to sign in.)
7. `DELETE .../credentials/{id}`; `200 { remaining }`. Keycloak unavailable at any step: `503 try_again_later`, nothing deleted.

**The owner is told by the backend.** Keycloak mails REMOVE_CREDENTIAL (`security_notice_emails`, KC-EVENTS-01) for a credential removed
through the account flow it controls, i.e. the `delete_credential` action. A credential removed through the admin API is, most likely, not a
user event, so Keycloak would stay silent, and a removed passkey is exactly what a stolen session would do. So after every successful delete
the route sends the notice itself (`notifyPasskeyRemoved`, `src/auth/security-notice.ts`): in the background, never blocking or failing the
answer, to the account address through the same transport as the one-time codes, in the language of `Accept-Language`, saying what happened,
when (UTC), approximately from where (only when the proxy chain is configured), how many passkeys are left, and how to recover the account if it
was not the owner. No credential id, label or token in the mail or the log (`passkey_delete.notice_sent` / `.notice_failed` carry the request id and
the internal user id). If Keycloak also sends its own, the owner gets two; that is accepted, a missing one is not.

Nothing about the credential is logged (no id, no label, no token): the lines carry the request id, the internal user id and the stage or
status. Each call counts as a use of the recovery client (`recovery.client_used`, operation `passkey_delete`). The same client and role as
the rest (`manage-users`): no new role.

Page (`pages/profile.ts`, `modules/passkeyDelete.ts`): the confirmation dialog is unchanged; it sends the request and says what happened,
by status and `code`, never the server's text. `reauth_required` stores the credential id and a time in `sessionStorage` (no secret),
signs in again and, back on the profile page with a fresh sign-in and the passkey still listed, finishes the delete (a second
`reauth_required` after coming back is a message, never a second redirect). `last_passkey` shows the existing "register another passkey
first" guard. The old pre-check of the list and the "not removed" message are gone: the server is the rule.

Tests: `backend/src/routes/passkey-delete.test.ts` (26: success, last passkey, last with a password, foreign/non-passkey/malformed ids,
stale or missing `auth_time`, Keycloak down at each step, parallel deletes, live lease, rate limit, no ids in logs),
`frontend/tests/passkey-delete.test.ts`, `tests/e2e/profile-passkey-delete.spec.ts` (strict fake API, `mockApi` models the route).

## 7. Switching the realm action off (the owner's steps)

`terraform/keycloak/delete-credential.tf`: `delete_credential_action_enabled` now defaults to **false** (and so does
`DELETE_CREDENTIAL_ACTION_ENABLED` in `keycloak-apply.sh` and `.env.example`). With the app deleting through the backend, nothing uses the
Keycloak action any more, and switching it off closes the direct `kc_action=delete_credential:<id>` link. It also ends passkey removal in
Keycloak's own account console, which is a deliberate trade.

**Order.** The new backend (with migration 0022) and the new frontend must be running **before** the realm change: with the action off,
the old profile page can no longer delete a passkey. `update.sh` deploys the code and only prints the Keycloak plan
(`keycloak-apply.sh --dry-run`); the change reaches the realm when the owner runs `./scripts/keycloak-apply.sh`, so:

1. `./scripts/update.sh` (backend, frontend, migration). Check a passkey delete in the profile page works (a fresh sign-in is asked if
   the last one is older than 5 minutes).
2. `./scripts/keycloak-apply.sh --dry-run`, then read `state/terraform/keycloak/plan.txt`. Expected: only
   `keycloak_required_action.delete_credential` changes (`enabled` true to false). If the plan lists anything else, or wants to create or
   destroy the action, stop.
3. If an existing `.env` has `DELETE_CREDENTIAL_ACTION_ENABLED=true` (it was copied from the old `.env.example`), set it to `false` or delete the
   line, or the plan shows no change.
4. `./scripts/keycloak-apply.sh`. Then, on a throwaway account, open the direct link of `real-stack-account:1` for its last passkey and
   expect the credential to remain.
5. **Rollback**: `DELETE_CREDENTIAL_ACTION_ENABLED=true` in `.env` and `./scripts/keycloak-apply.sh` again (the action is updated, not
   destroyed). The profile page keeps working either way, because it no longer uses the action.

**Still UNVERIFIED against a real Keycloak 26.8.1** (nothing in this repo could run one): (a) the admin credential calls
(`GET /users/{id}/credentials` and `DELETE .../credentials/{id}`) for a `webauthn-passwordless` credential and the `type` strings they
return, (b) that the alias `delete_credential` exists in the realm so the plan updates it, (c) what the realm does with
`kc_action=delete_credential:<id>` once the action is off (expected: it logs that the action is disabled and continues the login; it may
show an error page), (d) that the token carries `auth_time` and `prompt=login&max_age=0` works with the passkey-first login page (the same
assumption as the account deletion). `tests/e2e/real-stack-account.spec.ts` test 1 was updated for the new path and for what it pins, and
**was not run**; it still expects the direct action to remove the last passkey (the realm default before this change) and must be flipped
once the action is off.

**What CI checks (real Keycloak + backend + Mailpit; not run where this was written).** The CI realm is applied by
`scripts/ci/keycloak-flow.sh` with `delete_credential_action_enabled = false` written out (it is also the default).
`tests/e2e/real-stack-account.spec.ts`: test 1 (profile page: add, delete through the backend, the server refuses the last, and the direct
`kc_action=delete_credential` link no longer removes the last passkey; it does NOT assert what Keycloak shows for a disabled action) and test 1b
(the API with a real token: 200 and one left, `409 last_passkey` and the credential stays, 404 for an unknown id, and at least one "A passkey was
removed" mail in Mailpit, with the number of mails recorded as an `observed` annotation, which answers whether Keycloak also mails).
`tests/e2e/idp-security-notices.spec.ts` keeps the "passkey added" mail (Keycloak's) and removes the passkey through the admin API without
asserting a Keycloak "removed" mail. A stale sign-in (`403 reauth_required`, then `prompt=login`) is covered by the backend tests and the mocked
profile spec, not against a real Keycloak.
