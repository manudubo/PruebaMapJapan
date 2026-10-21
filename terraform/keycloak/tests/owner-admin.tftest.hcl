# OWNER-ADMIN-01: the owner's console account lives in the MASTER realm with the realm role
# "admin" (full power over every realm and the server), exists only when both credentials are
# supplied, and refuses weak or ambiguous input at plan time. Offline against a mocked provider:
#
#   terraform -chdir=terraform/keycloak init -lockfile=readonly
#   terraform -chdir=terraform/keycloak test

mock_provider "keycloak" {}

variables {
  profile                     = "production"
  kc_url                      = "http://127.0.0.1:28081/auth"
  kc_admin_pass               = "not-a-real-password"
  ssl_required                = "all"
  webauthn_rp_id              = "box.tail1234.ts.net"
  smtp_host                   = "smtp.gmail.com"
  smtp_from                   = "owner@gmail.com"
  smtp_port                   = 587
  smtp_starttls               = true
  smtp_user                   = "owner@gmail.com"
  smtp_password               = "not-a-real-app-password"
  kc_tls_insecure_skip_verify = false
}

run "no_owner_admin_by_default" {
  command = plan

  assert {
    condition     = length(keycloak_user.owner_admin) == 0 && length(keycloak_user_roles.owner_admin_roles) == 0 && length(data.keycloak_role.master_admin) == 0
    error_message = "nothing about the owner account without credentials"
  }
}

run "owner_admin_is_a_master_realm_admin" {
  command = plan
  variables {
    owner_admin_username = "owner"
    owner_admin_password = "a-long-passphrase-1"
  }

  assert {
    condition     = length(keycloak_user.owner_admin) == 1 && length(keycloak_user_roles.owner_admin_roles) == 1
    error_message = "both credentials: one user and one role grant"
  }
  assert {
    condition     = keycloak_user.owner_admin[0].realm_id == data.keycloak_realm.master[0].id && data.keycloak_realm.master[0].realm == "master"
    error_message = "the account belongs to the master realm (the only realm whose console can administer all realms)"
  }
  assert {
    condition     = data.keycloak_role.master_admin[0].name == "admin" && data.keycloak_role.master_admin[0].realm_id == data.keycloak_realm.master[0].id
    error_message = "the grant is master's realm role 'admin' (composite over every realm's realm-admin)"
  }
  assert {
    condition     = keycloak_user.owner_admin[0].enabled && keycloak_user.owner_admin[0].email_verified && length(keycloak_user.owner_admin[0].required_actions) == 0
    error_message = "enabled, e-mail verified, no required action: the first login must not be interrupted"
  }
  assert {
    condition     = keycloak_user.owner_admin[0].initial_password[0].temporary == false
    error_message = "the password the owner chose must not be temporary"
  }
  assert {
    condition     = keycloak_user_roles.owner_admin_roles[0].exhaustive == false
    error_message = "only add the admin role; keep default-roles-master"
  }
  assert {
    condition     = length(keycloak_openid_client.travelmap_recovery) == 1
    error_message = "the rest of the production realm is unchanged"
  }
}

run "owner_admin_without_password_fails" {
  command = plan
  variables {
    owner_admin_username = "owner"
  }
  expect_failures = [keycloak_realm.japan_trip]
}

run "owner_admin_without_username_fails" {
  command = plan
  variables {
    owner_admin_password = "a-long-passphrase-1"
  }
  expect_failures = [keycloak_realm.japan_trip]
}

run "owner_admin_short_password_fails" {
  command = plan
  variables {
    owner_admin_username = "owner"
    owner_admin_password = "short-pass-13"
  }
  expect_failures = [var.owner_admin_password]
}

run "owner_admin_password_with_username_fails" {
  command = plan
  variables {
    owner_admin_username = "manuel"
    owner_admin_password = "xx-Manuel-is-here-xx"
  }
  expect_failures = [keycloak_realm.japan_trip]
}

# Guard for the old default account: "admin" is Keycloak's bootstrap user (and what every
# scanner tries). The owner account must be a different, deliberately chosen name.
run "owner_admin_named_admin_fails" {
  command = plan
  variables {
    owner_admin_username = "admin"
    owner_admin_password = "a-long-passphrase-1"
  }
  expect_failures = [var.owner_admin_username]
}

run "owner_admin_bad_username_format_fails" {
  command = plan
  variables {
    owner_admin_username = "Owner Admin"
    owner_admin_password = "a-long-passphrase-1"
  }
  expect_failures = [var.owner_admin_username]
}

run "owner_admin_bad_email_fails" {
  command = plan
  variables {
    owner_admin_username = "owner"
    owner_admin_password = "a-long-passphrase-1"
    owner_admin_email    = "not an email"
  }
  expect_failures = [var.owner_admin_email]
}
