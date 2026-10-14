# Passkeys stay discoverable whichever attribute carries it: the deprecated
# require_resident_key = "Yes" (default; the deployed Keycloak 26.6.1 rejects the new one)
# or discoverable_credential = "required" (Keycloak >= 26.7.0).
#
#   terraform -chdir=terraform/keycloak test -filter=tests/webauthn.tftest.hcl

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

run "default_is_the_legacy_attribute" {
  command = plan

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].require_resident_key == "Yes",
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].discoverable_credential == null,
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].user_verification_requirement == "required",
    ])
    error_message = "default must send require_resident_key = Yes and no discoverable_credential (works on Keycloak 26.6.1)"
  }
}

run "new_attribute_replaces_the_old_one" {
  command = plan
  variables {
    webauthn_discoverable_credential = true
  }

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].discoverable_credential == "required",
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].require_resident_key == null,
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].user_verification_requirement == "required",
      keycloak_realm.japan_trip.web_authn_passwordless_policy[0].passwordless_passkeys_enabled == true,
    ])
    error_message = "opt-in sends discoverable_credential = required and drops require_resident_key"
  }
}
