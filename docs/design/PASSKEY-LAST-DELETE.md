# The last passkey of a passkey-only account (ID-D05 / F7)

Status: investigated 2026-10-24. The identity-provider side is **not enforceable by static configuration**; what was
built is a page-side hardening and an opt-in realm kill switch. Everything that touches a real Keycloak is marked
**UNVERIFIED**: this was written without a running Keycloak 26.8.1.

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
