# PWD-OTP-02a: UPDATE_PASSWORD asks for a new sign-in when the last one is older than
# max_auth_age (default 120 s). Out-of-range values fail the plan.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/reauth.tftest.hcl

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

run "default_is_two_minutes" {
  command = plan

  assert {
    condition     = keycloak_required_action.update_password.config["max_auth_age"] == "120"
    error_message = "UPDATE_PASSWORD must re-authenticate after 120 seconds by default."
  }
  assert {
    condition     = keycloak_required_action.update_password.alias == "UPDATE_PASSWORD" && keycloak_required_action.update_password.default_action == false
    error_message = "UPDATE_PASSWORD stays enabled and is not a default action."
  }
}

run "zero_always_asks" {
  command = plan
  variables {
    password_change_max_auth_age = 0
  }
  assert {
    condition     = keycloak_required_action.update_password.config["max_auth_age"] == "0"
    error_message = "0 means always re-authenticate."
  }
}

run "rejects_negative" {
  command = plan
  variables {
    password_change_max_auth_age = -1
  }
  expect_failures = [var.password_change_max_auth_age]
}

run "rejects_more_than_an_hour" {
  command = plan
  variables {
    password_change_max_auth_age = 3601
  }
  expect_failures = [var.password_change_max_auth_age]
}

run "rejects_fraction" {
  command = plan
  variables {
    password_change_max_auth_age = 1.5
  }
  expect_failures = [var.password_change_max_auth_age]
}
