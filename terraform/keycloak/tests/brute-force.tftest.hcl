# KC-BF-01: brute-force escalation knobs and the concurrent-session limit. Defaults must stay exactly
# the realm's current values and add nothing to the browser flow.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/brute-force.tftest.hcl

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

run "defaults_are_the_current_realm_values" {
  command = plan

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].permanent_lockout == false,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].max_temporary_lockouts == 0,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].max_login_failures == 10,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].wait_increment_seconds == 60,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].max_failure_wait_seconds == 900,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].failure_reset_time_seconds == 43200,
    ])
    error_message = "Without opt-in the brute-force block must equal today's realm: temporary only, 10 failures, 60 s step, 900 s max, 12 h reset."
  }
}

run "defaults_add_nothing_to_the_browser_flow" {
  command = plan

  assert {
    condition     = length(keycloak_authentication_execution.user_session_limits) == 0 && length(keycloak_authentication_execution_config.user_session_limits) == 0
    error_message = "user_session_limit = 0 must create no execution and no config."
  }
}

run "escalation_is_opt_in_and_stays_non_permanent_at_the_top" {
  command = plan
  variables {
    brute_force_max_temporary_lockouts   = 5
    brute_force_max_failure_wait_seconds = 3600
    brute_force_failure_reset_seconds    = 86400
  }

  assert {
    condition = alltrue([
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].max_temporary_lockouts == 5,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].max_failure_wait_seconds == 3600,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].failure_reset_time_seconds == 86400,
      keycloak_realm.japan_trip.security_defenses[0].brute_force_detection[0].permanent_lockout == false,
    ])
    error_message = "The three variables reach the realm; permanent_lockout (immediate permanent lockout) stays false."
  }
}

run "escalation_keeps_the_signup_guard_in_production" {
  command = plan
  variables {
    registration_allowed               = true
    brute_force_max_temporary_lockouts = 3
    brute_force_max_login_failures     = 11
  }
  expect_failures = [keycloak_realm.japan_trip]
}

run "temporary_lockouts_out_of_range_fail" {
  command = plan
  variables {
    brute_force_max_temporary_lockouts = 21
  }
  expect_failures = [var.brute_force_max_temporary_lockouts]
}

run "max_wait_out_of_range_fails" {
  command = plan
  variables {
    brute_force_max_failure_wait_seconds = 30
  }
  expect_failures = [var.brute_force_max_failure_wait_seconds]
}

run "session_limit_adds_one_required_step_at_the_end_of_passkey_forms" {
  command = plan
  variables {
    user_session_limit = 5
  }

  assert {
    condition = alltrue([
      length(keycloak_authentication_execution.user_session_limits) == 1,
      keycloak_authentication_execution.user_session_limits[0].authenticator == "user-session-limits",
      keycloak_authentication_execution.user_session_limits[0].requirement == "REQUIRED",
      keycloak_authentication_execution.user_session_limits[0].parent_flow_alias == "passkey-forms",
      keycloak_authentication_execution.user_session_limits[0].priority == 30,
      keycloak_authentication_subflow.credential.priority == 20,
    ])
    error_message = "The limiter is a REQUIRED sibling after the credential step inside passkey-forms (never beside the top-level ALTERNATIVEs)."
  }
  assert {
    condition = alltrue([
      keycloak_authentication_execution_config.user_session_limits[0].config["userRealmLimit"] == "5",
      keycloak_authentication_execution_config.user_session_limits[0].config["userClientLimit"] == "0",
      keycloak_authentication_execution_config.user_session_limits[0].config["behavior"] == "Terminate oldest session",
    ])
    error_message = "Default behaviour terminates the oldest session; the limit counts the realm, not the client."
  }
}

run "deny_behaviour_maps_to_keycloaks_option_name" {
  command = plan
  variables {
    user_session_limit          = 3
    user_session_limit_behavior = "deny"
  }

  assert {
    condition     = keycloak_authentication_execution_config.user_session_limits[0].config["behavior"] == "Deny new session"
    error_message = "deny must map to Keycloak's `Deny new session`."
  }
}

run "unknown_behaviour_fails" {
  command = plan
  variables {
    user_session_limit          = 3
    user_session_limit_behavior = "kill"
  }
  expect_failures = [var.user_session_limit_behavior]
}

run "the_top_level_alternatives_are_untouched" {
  command = plan
  variables {
    user_session_limit = 5
  }

  assert {
    condition = alltrue([
      keycloak_authentication_execution.cookie.requirement == "ALTERNATIVE",
      keycloak_authentication_subflow.passkey_forms.requirement == "ALTERNATIVE",
      keycloak_authentication_subflow.credential.requirement == "REQUIRED",
    ])
    error_message = "Enabling the limit must not change any requirement of flows.tf."
  }
}
