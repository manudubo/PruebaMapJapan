# The one e-mail sender (MAIL-01): Keycloak's smtp_server block carries the address and
# display name that keycloak-apply.sh also hands to the backend (MAIL_FROM / MAIL_FROM_NAME
# in deploy/selfhost/.env). Bad values and the local placeholder fail the plan.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/sender.tftest.hcl

mock_provider "keycloak" {}

variables {
  profile        = "production"
  kc_url         = "http://127.0.0.1:28081/auth"
  kc_admin_pass  = "not-a-real-password"
  ssl_required   = "all"
  webauthn_rp_id = "box.tail1234.ts.net"
  smtp_host      = "smtp.gmail.com"
  smtp_port      = 587
  smtp_starttls  = true
  smtp_user      = "owner@gmail.com"
  smtp_password  = "not-a-real-app-password"
  smtp_from      = "owner@gmail.com"
}

run "sender_pair_reaches_the_realm" {
  command = plan
  variables {
    smtp_from_display_name = "Japan Trip"
  }

  assert {
    condition = alltrue([
      one(keycloak_realm.japan_trip.smtp_server).from == "owner@gmail.com",
      one(keycloak_realm.japan_trip.smtp_server).from_display_name == "Japan Trip",
    ])
    error_message = "the realm smtp_server must carry exactly smtp_from and smtp_from_display_name"
  }
}

run "local_placeholder_sender_fails_in_production" {
  command = plan
  variables {
    smtp_from = "noreply@japan-trip.local"
  }
  expect_failures = [keycloak_realm.japan_trip]
}

run "local_profile_keeps_the_placeholder" {
  command = plan
  variables {
    profile           = "local"
    create_test_users = false
    kc_url            = "http://localhost:8080/auth"
    smtp_from         = "noreply@japan-trip.local"
    smtp_host         = "mailpit"
    smtp_port         = 1025
    smtp_starttls     = false
    smtp_user         = ""
    smtp_password     = null
  }

  assert {
    condition     = one(keycloak_realm.japan_trip.smtp_server).from == "noreply@japan-trip.local"
    error_message = "the local profile (Mailpit) keeps its placeholder sender"
  }
}

run "display_name_in_the_address_fails" {
  command = plan
  variables {
    smtp_from = "Japan Trip <owner@gmail.com>"
  }
  expect_failures = [var.smtp_from]
}

run "not_an_address_fails" {
  command = plan
  variables {
    smtp_from = "owner"
  }
  expect_failures = [var.smtp_from]
}

run "header_injection_in_the_display_name_fails" {
  command = plan
  variables {
    smtp_from_display_name = "Trip\nBcc: victim@example.org"
  }
  expect_failures = [var.smtp_from_display_name]
}

run "angle_brackets_in_the_display_name_fail" {
  command = plan
  variables {
    smtp_from_display_name = "Trip <x>"
  }
  expect_failures = [var.smtp_from_display_name]
}
