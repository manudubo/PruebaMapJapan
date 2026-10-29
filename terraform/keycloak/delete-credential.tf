# ID-D05: who may run Keycloak's own `delete_credential` application-initiated action.
#
# The app's "register another passkey first" rule is only the page (profile.ts). Keycloak's action
# `kc_action=delete_credential:<id>` has no "last credential" check that this repo can configure: a direct
# link removed the last passkey of a passkey-only account on the real realm (tests/e2e/real-stack-account.spec.ts,
# test 1, pinned as F7). Refusing it server side needs code in Keycloak (a custom RequiredActionProvider or
# an event listener that re-checks after the fact), which a static realm config cannot express; that is not
# built. docs/design/PASSKEY-LAST-DELETE.md has the analysis and what is verified.
#
# What a static realm CAN do is switch the action off for everyone. That closes the direct link at the
# identity provider, and it also ends passkey removal in the profile page and in Keycloak's own account
# console (both use this action), so it is a deliberate trade, OFF by default (action stays enabled, so
# the first apply of this file changes nothing about behaviour). With it off the page says, after the round
# trip, that the passkey was not removed (modules/passkeyDelete.ts). Accounts stay recoverable by the e-mail
# code either way (routes/recovery.ts), and every removal mails the owner of the account (REMOVE_CREDENTIAL).
#
# UNVERIFIED against a real Keycloak 26.8.1: that alias `delete_credential` is registered in the realm and that
# a disabled action makes `kc_action=delete_credential:<id>` a no-op (Keycloak logs "Requested action ... does
# not exist or is disabled" and continues the login) instead of an error page. Dry-run first
# (`keycloak-apply.sh --dry-run`), then try the direct link in a throwaway account.
#
# Kept out of flows.tf and main.tf on purpose: tests/e2e/idp-config.spec.ts parses those files.
variable "delete_credential_action_enabled" {
  description = "Keep Keycloak's delete_credential action available (default true). false switches it off for the whole realm: no direct-link removal of the last passkey, but also no passkey removal from the profile page or Keycloak's account console. ID-D05, docs/design/PASSKEY-LAST-DELETE.md."
  type        = bool
  default     = true
}

resource "keycloak_required_action" "delete_credential" {
  realm_id       = keycloak_realm.japan_trip.realm
  alias          = "delete_credential"
  enabled        = var.delete_credential_action_enabled
  default_action = false
  name           = "Delete Credential"
}
