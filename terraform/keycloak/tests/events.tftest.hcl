# KC-EV-01: opt-in storage of security events and admin events, with an expiry. Defaults must stay
# exactly what the realm has today (nothing stored); the security-notice listeners never change.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/events.tftest.hcl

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

run "defaults_store_nothing" {
  command = plan

  assert {
    condition = alltrue([
      keycloak_realm_events.security_notices.events_enabled == false,
      keycloak_realm_events.security_notices.admin_events_enabled == false,
      keycloak_realm_events.security_notices.admin_events_details_enabled == false,
      length(keycloak_realm_events.security_notices.enabled_event_types) == 0,
      keycloak_realm_events.security_notices.events_expiration == null,
    ])
    error_message = "With no opt-in the realm stores no user or admin events and sets no expiry (unchanged from before KC-EV-01)."
  }
}

run "security_events_opt_in_stores_the_wider_set_for_30_days" {
  command = plan
  variables {
    store_security_events = true
  }

  assert {
    condition = alltrue([
      keycloak_realm_events.security_notices.events_enabled == true,
      keycloak_realm_events.security_notices.events_expiration == 30 * 86400,
      contains(keycloak_realm_events.security_notices.enabled_event_types, "LOGIN_ERROR"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "LOGIN"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "REGISTER"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "CODE_TO_TOKEN_ERROR"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "USER_DISABLED_BY_TEMPORARY_LOCKOUT"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "USER_DISABLED_BY_PERMANENT_LOCKOUT"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "UPDATE_CREDENTIAL"),
      contains(keycloak_realm_events.security_notices.enabled_event_types, "REMOVE_CREDENTIAL"),
    ])
    error_message = "store_security_events stores sign-in, sign-up, token and lockout types plus the credential types, expiring after 30 days by default."
  }
  assert {
    condition     = keycloak_realm_events.security_notices.admin_events_enabled == false
    error_message = "Admin events stay off unless store_admin_events is set."
  }
}

run "security_events_never_store_a_secret_bearing_type" {
  command = plan
  variables {
    store_security_events = true
  }

  assert {
    condition     = !anytrue([for t in keycloak_realm_events.security_notices.enabled_event_types : can(regex("PASSWORD|TOKEN$|CODE_TO_TOKEN$|SECRET", t))])
    error_message = "No stored type may be one that records a password or a token value (only the _ERROR variants of the code exchange are listed)."
  }
}

run "retention_is_a_variable" {
  command = plan
  variables {
    store_security_events          = true
    security_events_retention_days = 7
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_expiration == 7 * 86400
    error_message = "security_events_retention_days sets the realm expiry."
  }
}

run "security_events_supersede_the_credential_only_option" {
  command = plan
  variables {
    store_credential_events = true
    store_security_events   = true
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_expiration == 30 * 86400 && contains(keycloak_realm_events.security_notices.enabled_event_types, "LOGIN_ERROR")
    error_message = "With both on, the wider set and its retention win (it already contains the credential types)."
  }
}

run "credential_only_option_is_unchanged" {
  command = plan
  variables {
    store_credential_events = true
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_expiration == 90 * 86400 && length(keycloak_realm_events.security_notices.enabled_event_types) == 2
    error_message = "store_credential_events alone still stores exactly the two credential types for 90 days."
  }
}

run "admin_events_only_have_no_representation_and_an_expiry" {
  command = plan
  variables {
    store_admin_events = true
  }

  assert {
    condition = alltrue([
      keycloak_realm_events.security_notices.admin_events_enabled == true,
      keycloak_realm_events.security_notices.admin_events_details_enabled == false,
      keycloak_realm_events.security_notices.events_enabled == false,
      keycloak_realm_events.security_notices.events_expiration == 30 * 86400,
    ])
    error_message = "store_admin_events stores admin events without representation, no user events, with the 30-day expiry."
  }
}

run "listeners_do_not_depend_on_storage" {
  command = plan
  variables {
    security_notice_emails = true
    store_security_events  = true
    store_admin_events     = true
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_listeners == toset(["jboss-logging", "email"])
    error_message = "The security-notice e-mail listener keeps working whatever is stored."
  }
}

run "retention_out_of_range_fails" {
  command = plan
  variables {
    store_security_events          = true
    security_events_retention_days = 366
  }
  expect_failures = [var.security_events_retention_days]
}
