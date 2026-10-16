# KC-EVENTS-01: Keycloak's `email` event listener (security notices for password / passkey changes
# made on Keycloak's own pages). Off unless asked for; never stores events; never includes admin events.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/security-notices.tftest.hcl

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

run "off_by_default_keycloak_keeps_its_own_logging_listener_only" {
  command = plan

  assert {
    condition     = length(keycloak_realm_events.security_notices.events_listeners) == 1 && contains(keycloak_realm_events.security_notices.events_listeners, "jboss-logging")
    error_message = "Without security_notice_emails the realm keeps Keycloak's default listener (jboss-logging) and no e-mail listener."
  }
}

run "on_adds_the_email_listener_and_keeps_logging" {
  command = plan
  variables {
    security_notice_emails = true
  }

  assert {
    condition     = length(keycloak_realm_events.security_notices.events_listeners) == 2 && contains(keycloak_realm_events.security_notices.events_listeners, "email") && contains(keycloak_realm_events.security_notices.events_listeners, "jboss-logging")
    error_message = "security_notice_emails = true adds exactly the `email` listener next to jboss-logging."
  }
}

run "never_stores_events_or_admin_events_by_default" {
  command = plan
  variables {
    security_notice_emails = true
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_enabled == false
    error_message = "User events must not be stored (IP, user id and credential details would sit in the database)."
  }
  assert {
    condition     = keycloak_realm_events.security_notices.admin_events_enabled == false && keycloak_realm_events.security_notices.admin_events_details_enabled == false
    error_message = "Admin events (and their representations) must stay off."
  }
}

run "the_local_profile_plans_with_notices_on" {
  command = plan
  variables {
    profile                = "local"
    ssl_required           = "external"
    webauthn_rp_id         = "localhost"
    smtp_host              = "mailpit"
    smtp_from              = "noreply@japan-trip.local"
    smtp_port              = 1025
    smtp_starttls          = false
    smtp_user              = ""
    smtp_password          = null
    create_test_users      = false
    security_notice_emails = true
  }

  assert {
    condition     = contains(keycloak_realm_events.security_notices.events_listeners, "email")
    error_message = "The local/CI profile (Mailpit) supports the notices; the e2e spec relies on it."
  }
}

run "audit_storage_is_opt_in_credential_types_only_with_expiry" {
  command = plan
  variables {
    store_credential_events = true
  }

  assert {
    condition     = keycloak_realm_events.security_notices.events_enabled == true && keycloak_realm_events.security_notices.events_expiration == 90 * 86400
    error_message = "Opt-in storage keeps events for credential_events_retention_days (default 90)."
  }
  assert {
    condition     = length(keycloak_realm_events.security_notices.enabled_event_types) == 2 && contains(keycloak_realm_events.security_notices.enabled_event_types, "UPDATE_CREDENTIAL") && contains(keycloak_realm_events.security_notices.enabled_event_types, "REMOVE_CREDENTIAL")
    error_message = "Only credential-change events are stored (no LOGIN_ERROR etc.)."
  }
  assert {
    condition     = keycloak_realm_events.security_notices.admin_events_enabled == false
    error_message = "Admin events stay off even when storing."
  }
}

run "retention_out_of_range_fails" {
  command = plan
  variables {
    store_credential_events          = true
    credential_events_retention_days = 0
  }
  expect_failures = [var.credential_events_retention_days]
}
