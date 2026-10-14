# Refresh-token rotation (docs/design/SESSION-MANAGEMENT.md gap G6). Off by default = the
# previous behaviour; on, reuse defaults to 1 (one retry after a lost response); a reuse
# value without rotation, or out of range, fails the plan.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/refresh-tokens.tftest.hcl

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

run "defaults_keep_rotation_off" {
  command = plan

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.revoke_refresh_token == false,
      keycloak_realm.japan_trip.refresh_token_max_reuse == 0,
    ])
    error_message = "defaults must keep rotation off and max reuse 0 (Keycloak's own defaults)"
  }
}

run "rotation_defaults_to_one_reuse" {
  command = plan
  variables {
    revoke_refresh_token = true
  }

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.revoke_refresh_token == true,
      keycloak_realm.japan_trip.refresh_token_max_reuse == 1,
    ])
    error_message = "rotation on must reach the realm with max reuse 1"
  }
}

run "strict_single_use_is_allowed" {
  command = plan
  variables {
    revoke_refresh_token    = true
    refresh_token_max_reuse = 0
  }

  assert {
    condition     = keycloak_realm.japan_trip.revoke_refresh_token == true && keycloak_realm.japan_trip.refresh_token_max_reuse == 0
    error_message = "an explicit 0 means strict single use"
  }
}

run "explicit_reuse_reaches_the_realm" {
  command = plan
  variables {
    revoke_refresh_token    = true
    refresh_token_max_reuse = 2
  }

  assert {
    condition     = keycloak_realm.japan_trip.refresh_token_max_reuse == 2
    error_message = "an explicit reuse count is passed through"
  }
}

run "reuse_without_rotation_fails" {
  command = plan
  variables {
    refresh_token_max_reuse = 1
  }
  expect_failures = [keycloak_realm.japan_trip]
}

run "reuse_above_three_fails" {
  command = plan
  variables {
    revoke_refresh_token    = true
    refresh_token_max_reuse = 4
  }
  expect_failures = [var.refresh_token_max_reuse]
}

run "negative_reuse_fails" {
  command = plan
  variables {
    revoke_refresh_token    = true
    refresh_token_max_reuse = -1
  }
  expect_failures = [var.refresh_token_max_reuse]
}

run "fractional_reuse_fails" {
  command = plan
  variables {
    revoke_refresh_token    = true
    refresh_token_max_reuse = 1.5
  }
  expect_failures = [var.refresh_token_max_reuse]
}
