# MASTER-PASSKEY-01: passkey sign-in for the MASTER realm (admin console) is opt-in and additive.
# Offline against a mocked provider:
#
#   terraform -chdir=terraform/keycloak init -lockfile=readonly
#   terraform -chdir=terraform/keycloak test -filter=tests/master-passkeys.tftest.hcl
#
# What a mock cannot prove (needs a real Keycloak, see docs/SELF-HOSTING.md): that the import plus
# ignore_changes writes the live master attributes back unchanged, and that the flow lets the
# password-only bootstrap admin in.

mock_provider "keycloak" {}

# A mock provider cannot run an import block; this override stands in for the imported master realm.
override_resource {
  target = keycloak_realm.master
  values = {
    id = "master"
  }
}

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

run "off_by_default_master_is_untouched" {
  command = plan

  assert {
    condition = alltrue([
      length(keycloak_realm.master) == 0,
      length(keycloak_authentication_flow.master_browser_passkey) == 0,
      length(keycloak_authentication_bindings.master_browser_flow) == 0,
      length(keycloak_authentication_execution.master_password_form) == 0,
    ])
    error_message = "without master_passkeys_enabled no master-realm resource may exist (nothing imported, nothing bound)"
  }
}

run "on_manages_only_the_passwordless_policy_and_the_browser_flow" {
  command = plan
  variables {
    master_passkeys_enabled = true
  }

  assert {
    condition = alltrue([
      keycloak_realm.master["master"].realm == "master",
      keycloak_realm.master["master"].terraform_deletion_protection == true,
      keycloak_realm.master["master"].web_authn_passwordless_policy[0].relying_party_id == "box.tail1234.ts.net",
      keycloak_realm.master["master"].web_authn_passwordless_policy[0].user_verification_requirement == "required",
      keycloak_realm.master["master"].web_authn_passwordless_policy[0].require_resident_key == "Yes",
      keycloak_realm.master["master"].web_authn_passwordless_policy[0].authenticator_attachment == null,
      keycloak_realm.master["master"].web_authn_passwordless_policy[0].passwordless_passkeys_enabled == true,
      contains(keycloak_realm.master["master"].web_authn_passwordless_policy[0].signature_algorithms, "RS256"),
    ])
    error_message = "master policy: rpId = webauthn_rp_id, user verification required, discoverable, any authenticator, deletion protected"
  }
  assert {
    condition     = keycloak_authentication_bindings.master_browser_flow[0].browser_flow == "master-browser-passkey" && keycloak_authentication_bindings.master_browser_flow[0].realm_id == "master"
    error_message = "the master browser flow is bound (and nothing else of the bindings is set)"
  }
  # The other flows (direct grant: the admin-cli password grant of keycloak-apply.sh) are
  # optional+computed in the provider schema and not configured, so the plan leaves them unknown
  # (= keep the server value); a mock plan cannot assert an unknown, the .tf has no such argument.
}

run "password_only_users_keep_the_password_form" {
  command = plan
  variables {
    master_passkeys_enabled = true
  }

  # The credential step is ONE required subflow whose branches are ALTERNATIVEs, each guarded by
  # conditional-user-configured: a password-only account (the bootstrap admin) reaches the password
  # form, and nobody gets in without a credential (same invariants as browser-passkey).
  assert {
    condition = alltrue([
      keycloak_authentication_subflow.master_credential[0].requirement == "REQUIRED",
      keycloak_authentication_subflow.master_passkey[0].requirement == "ALTERNATIVE",
      keycloak_authentication_subflow.master_password[0].requirement == "ALTERNATIVE",
      keycloak_authentication_subflow.master_passkey_if_configured[0].requirement == "CONDITIONAL",
      keycloak_authentication_subflow.master_password_if_configured[0].requirement == "CONDITIONAL",
      keycloak_authentication_execution.master_password_form[0].authenticator == "auth-password-form",
      keycloak_authentication_execution.master_password_form[0].requirement == "REQUIRED",
      keycloak_authentication_execution.master_password_condition[0].authenticator == "conditional-user-configured",
      keycloak_authentication_execution.master_passkey_condition[0].authenticator == "conditional-user-configured",
      keycloak_authentication_execution.master_webauthn_passwordless[0].authenticator == "webauthn-authenticator-passwordless",
    ])
    error_message = "master flow must keep the password branch and guard each credential with conditional-user-configured"
  }
  assert {
    condition = alltrue([
      keycloak_authentication_execution.master_webauthn_passwordless[0].priority < keycloak_authentication_execution.master_passkey_condition[0].priority,
      keycloak_authentication_execution.master_password_form[0].priority < keycloak_authentication_execution.master_password_condition[0].priority,
    ])
    error_message = "the authenticator is the first execution of its conditional subflow (Try another way needs it)"
  }
  assert {
    condition     = keycloak_authentication_execution.master_cookie[0].requirement == "ALTERNATIVE" && keycloak_authentication_subflow.master_forms[0].requirement == "ALTERNATIVE" && keycloak_authentication_execution.master_username_form[0].requirement == "REQUIRED"
    error_message = "top level: cookie or forms, never a REQUIRED/ALTERNATIVE mix at one level"
  }
}

run "webauthn_discoverable_credential_switch_applies_to_master" {
  command = plan
  variables {
    master_passkeys_enabled          = true
    webauthn_discoverable_credential = true
  }

  assert {
    condition     = keycloak_realm.master["master"].web_authn_passwordless_policy[0].discoverable_credential == "required" && keycloak_realm.master["master"].web_authn_passwordless_policy[0].require_resident_key == null
    error_message = "Keycloak >= 26.7 uses discoverable_credential; the legacy attribute is dropped"
  }
}

run "production_refuses_localhost_rp_id" {
  command = plan
  variables {
    master_passkeys_enabled = true
    webauthn_rp_id          = "localhost"
  }

  # The japan-trip realm refuses the same value too (production); both guards must fire.
  expect_failures = [keycloak_realm.master, keycloak_realm.japan_trip]
}
