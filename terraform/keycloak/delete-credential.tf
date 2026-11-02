# ID-D05: who may run Keycloak's own `delete_credential` application-initiated action.
#
# Keycloak's action `kc_action=delete_credential:<id>` has no "last credential" check that this repo can configure:
# a direct link removed the last passkey of a passkey-only account on the real realm
# (tests/e2e/real-stack-account.spec.ts, test 1, pinned as F7). A static realm config cannot express that rule.
#
# The rule now lives in the backend: the profile page deletes a passkey with DELETE /api/users/me/passkeys/:id,
# which needs a sign-in no older than 5 minutes and refuses the last passkey of an account without a password
# (backend/src/routes/users.ts). So the action is OFF by default: nothing in the app uses it any more, and
# switching it off closes the direct link at the identity provider. It also ends passkey removal from Keycloak's
# own account console, which is a deliberate trade. Accounts stay recoverable by the e-mail code (routes/recovery.ts),
# and every removal mails the owner of the account (REMOVE_CREDENTIAL).
#
# ORDER: the backend and the frontend that call that route must be running before this is applied, because an
# older profile page still uses the action and could no longer delete a passkey. Rollback: set
# DELETE_CREDENTIAL_ACTION_ENABLED=true (self-host .env) or this variable to true, and apply again.
# docs/design/PASSKEY-LAST-DELETE.md has the analysis, the steps and what is verified.
#
# UNVERIFIED against a real Keycloak 26.8.1: that alias `delete_credential` is registered in the realm and that
# a disabled action makes `kc_action=delete_credential:<id>` a no-op (Keycloak logs "Requested action ... does
# not exist or is disabled" and continues the login) instead of an error page. Dry-run first
# (`keycloak-apply.sh --dry-run`), then try the direct link in a throwaway account.
#
# Kept out of flows.tf and main.tf on purpose: tests/e2e/idp-config.spec.ts parses those files.
variable "delete_credential_action_enabled" {
  description = "Keep Keycloak's delete_credential action available (default false: the backend deletes passkeys and keeps the 'never the last one' rule). true turns it back on, the rollback. When off, no direct-link removal of the last passkey and no passkey removal from Keycloak's account console. ID-D05, docs/design/PASSKEY-LAST-DELETE.md."
  type        = bool
  default     = false
}

resource "keycloak_required_action" "delete_credential" {
  realm_id       = keycloak_realm.japan_trip.realm
  alias          = "delete_credential"
  enabled        = var.delete_credential_action_enabled
  default_action = false
  name           = "Delete Credential"
}
