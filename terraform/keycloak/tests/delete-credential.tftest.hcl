# ID-D05: the delete_credential action is off by default (the backend deletes passkeys); true is the rollback.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/delete-credential.tftest.hcl
#
# What a mock cannot prove (needs a real Keycloak): that alias delete_credential exists in the realm and
# what Keycloak does with a direct kc_action link once it is disabled (docs/design/PASSKEY-LAST-DELETE.md).

mock_provider "keycloak" {}

variables {
  profile        = "production"
  kc_url         = "http://127.0.0.1:28081/auth"
  kc_admin_pass  = "not-a-real-password"
  ssl_required   = "all"
  webauthn_rp_id = "box.tail1234.ts.net"
  smtp_host      = "smtp.gmail.com"
  smtp_from      = "owner@gmail.com"
  smtp_port      = 587
  smtp_starttls  = true
  smtp_user      = "owner@gmail.com"
  smtp_password  = "not-a-real-app-password"
}

run "default_switches_the_action_off" {
  command = plan

  assert {
    condition = alltrue([
      keycloak_required_action.delete_credential.alias == "delete_credential",
      !keycloak_required_action.delete_credential.enabled,
      !keycloak_required_action.delete_credential.default_action,
    ])
    error_message = "By default delete_credential is disabled for the realm and is never a default action for new accounts."
  }
}

run "true_is_the_rollback" {
  command = plan
  variables {
    delete_credential_action_enabled = true
  }

  assert {
    condition     = keycloak_required_action.delete_credential.enabled
    error_message = "delete_credential_action_enabled = true must enable the action again."
  }
}
