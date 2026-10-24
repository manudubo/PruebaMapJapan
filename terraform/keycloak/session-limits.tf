# KC-BF-01: limit concurrent sessions per user with Keycloak's `user-session-limits` authenticator.
# Off unless user_session_limit > 0 (nothing is created, the flow is unchanged).
#
# Where it sits: the LAST step of `passkey-forms`, after the username form and the credential step:
#
#   passkey-forms (ALTERNATIVE)
#   ├── auth-username-form       REQUIRED  priority 10
#   ├── passkey-or-password      REQUIRED  priority 20   (flows.tf)
#   └── user-session-limits      REQUIRED  priority 30   (this file)
#
# - Every sibling at that level is REQUIRED, so adding one more REQUIRED cannot make Keycloak drop an
#   ALTERNATIVE (the KC-01 failure mode). It is NOT added to the top level of browser-passkey, whose
#   children are the ALTERNATIVEs `auth-cookie` and `passkey-forms`.
# - The user is already identified and has passed the credential step, passkey or password, by the time it
#   runs, so it limits both ways in. A passkey used on the username page is closed by `passkey-done` before
#   this step, so the passkey is not asked twice. It never touches the credential branches, so the rules of
#   flows.tf (and tests/e2e/idp-config.spec.ts, which parses flows.tf only) are unaffected.
# - The cookie path (`auth-cookie`, an existing SSO session) creates no new session and is not counted.
# - This file is deliberately separate from flows.tf: idp-config.spec.ts parses flows.tf with a regex.
#
# terminate_oldest (default) lets the new sign-in win and ends the oldest session of the user: the older
# device finds out on its next token refresh (the app shows its "session ended" notice). deny refuses the
# new sign-in with an error page, which locks a person out of a new phone until an old session expires:
# do not choose it without a way to end sessions (console, Users, Sessions).
#
# Gap while applying: the execution exists for a moment before its config does. UNVERIFIED whether the
# authenticator tolerates a missing config in that window (a sign-in in those seconds could answer 500);
# apply it when nobody is signing in.
locals {
  session_limits_enabled = var.user_session_limit > 0
  session_limit_behavior = var.user_session_limit_behavior == "deny" ? "Deny new session" : "Terminate oldest session"
}

resource "keycloak_authentication_execution" "user_session_limits" {
  count = local.session_limits_enabled ? 1 : 0

  realm_id          = keycloak_realm.japan_trip.id
  parent_flow_alias = keycloak_authentication_subflow.passkey_forms.alias
  authenticator     = "user-session-limits"
  requirement       = "REQUIRED"
  priority          = 30

  depends_on = [keycloak_authentication_subflow.credential]
}

resource "keycloak_authentication_execution_config" "user_session_limits" {
  count = local.session_limits_enabled ? 1 : 0

  realm_id     = keycloak_realm.japan_trip.id
  execution_id = keycloak_authentication_execution.user_session_limits[0].id
  alias        = "user-session-limits"
  config = {
    userRealmLimit  = tostring(var.user_session_limit)
    userClientLimit = "0"
    behavior        = local.session_limit_behavior
  }
}
