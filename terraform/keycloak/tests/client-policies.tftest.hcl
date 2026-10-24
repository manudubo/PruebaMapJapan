# KC-POL-01: dedicated client scope for the SPA client, full_scope_allowed switch and the PKCE / secure
# session client policy. Defaults must leave the SPA client exactly as it is today and create nothing.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/client-policies.tftest.hcl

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

run "defaults_create_nothing_and_keep_full_scope" {
  command = plan

  assert {
    condition = alltrue([
      length(keycloak_openid_client_scope.frontend) == 0,
      length(keycloak_openid_audience_protocol_mapper.frontend_scope_audience) == 0,
      length(keycloak_openid_client_default_scopes.japan_trip_frontend) == 0,
      length(keycloak_realm_client_policy_profile.frontend_hardening) == 0,
      length(keycloak_realm_client_policy_profile_policy.frontend_hardening) == 0,
    ])
    error_message = "With the defaults no scope, default-scope binding, profile or policy is planned."
  }
  assert {
    condition     = keycloak_openid_client.japan_trip_frontend.full_scope_allowed == true
    error_message = "full_scope_allowed keeps its current value (true) by default."
  }
}

run "dedicated_scope_carries_the_audience_and_keeps_the_default_scopes" {
  command = plan
  variables {
    frontend_dedicated_scope = true
  }

  assert {
    condition = alltrue([
      keycloak_openid_client_scope.frontend[0].name == "japan-trip-frontend",
      keycloak_openid_client_scope.frontend[0].include_in_token_scope == false,
      keycloak_openid_audience_protocol_mapper.frontend_scope_audience[0].included_client_audience == "japan-trip-frontend",
      keycloak_openid_audience_protocol_mapper.frontend_scope_audience[0].add_to_access_token == true,
    ])
    error_message = "The dedicated scope exists and its mapper adds the audience the API checks to the access token."
  }
  assert {
    condition = alltrue([
      for s in ["profile", "email", "roles", "web-origins", "acr", "basic", "japan-trip-frontend"] :
      contains(keycloak_openid_client_default_scopes.japan_trip_frontend[0].default_scopes, s)
    ])
    error_message = "The default scopes keep profile and email (the profile claims) and gain the dedicated scope."
  }
  assert {
    condition     = keycloak_openid_client.japan_trip_frontend.full_scope_allowed == true
    error_message = "Adding the scope alone does not change full_scope_allowed."
  }
}

run "the_existing_client_audience_mapper_is_kept_not_moved" {
  command = plan
  variables {
    frontend_dedicated_scope = true
  }

  assert {
    condition     = keycloak_openid_audience_protocol_mapper.audience.included_client_audience == "japan-trip-frontend"
    error_message = "The client-level audience mapper stays (moving it would be a destroy and recreate)."
  }
}

run "full_scope_off_needs_the_dedicated_scope" {
  command = plan
  variables {
    frontend_full_scope_allowed = false
  }
  expect_failures = [keycloak_openid_client.japan_trip_frontend]
}

run "full_scope_off_with_the_dedicated_scope" {
  command = plan
  variables {
    frontend_dedicated_scope    = true
    frontend_full_scope_allowed = false
  }

  assert {
    condition     = keycloak_openid_client.japan_trip_frontend.full_scope_allowed == false
    error_message = "frontend_full_scope_allowed = false reaches the client."
  }
}

run "other_clients_keep_their_scope_settings" {
  command = plan
  variables {
    frontend_dedicated_scope    = true
    frontend_full_scope_allowed = false
  }

  assert {
    condition     = keycloak_openid_client.japan_trip_api.full_scope_allowed == false && keycloak_openid_client.travelmap_recovery[0].full_scope_allowed == false
    error_message = "The API and recovery clients were already full-scope-off and stay so."
  }
}

run "policy_requires_pkce_s256_and_a_secure_session_for_the_frontend_scope" {
  command = plan
  variables {
    frontend_dedicated_scope = true
    client_policies_enabled  = true
  }

  assert {
    condition = alltrue([
      length(keycloak_realm_client_policy_profile.frontend_hardening) == 1,
      [for e in keycloak_realm_client_policy_profile.frontend_hardening[0].executor : e.name] == ["pkce-enforcer", "secure-session-enforcer"],
      keycloak_realm_client_policy_profile.frontend_hardening[0].executor[0].configuration["auto-configure"] == "true",
    ])
    error_message = "The profile carries the PKCE enforcer (auto-configure) and the secure-session enforcer."
  }
  assert {
    condition = alltrue([
      keycloak_realm_client_policy_profile_policy.frontend_hardening[0].enabled == true,
      contains(keycloak_realm_client_policy_profile_policy.frontend_hardening[0].profiles, "japan-trip-frontend-hardening"),
      keycloak_realm_client_policy_profile_policy.frontend_hardening[0].condition[0].name == "client-scopes",
      keycloak_realm_client_policy_profile_policy.frontend_hardening[0].condition[0].configuration["scope"] == jsonencode(["japan-trip-frontend"]),
      keycloak_realm_client_policy_profile_policy.frontend_hardening[0].condition[0].configuration["type"] == "Default",
    ])
    error_message = "The policy applies the profile only to clients whose DEFAULT scopes include japan-trip-frontend (not to account-console)."
  }
}

run "policy_never_selects_every_public_client" {
  command = plan
  variables {
    frontend_dedicated_scope = true
    client_policies_enabled  = true
  }

  assert {
    condition     = keycloak_realm_client_policy_profile_policy.frontend_hardening[0].condition[0].name != "client-access-type" && length(keycloak_realm_client_policy_profile_policy.frontend_hardening[0].condition) == 1
    error_message = "A condition on all public clients would also hit the built-in account-console client."
  }
}

run "policy_needs_the_dedicated_scope" {
  command = plan
  variables {
    client_policies_enabled = true
  }
  expect_failures = [keycloak_realm_client_policy_profile.frontend_hardening]
}

run "the_spa_client_pkce_and_flows_are_untouched" {
  command = plan
  variables {
    frontend_dedicated_scope = true
    client_policies_enabled  = true
  }

  assert {
    condition = alltrue([
      keycloak_openid_client.japan_trip_frontend.pkce_code_challenge_method == "S256",
      keycloak_openid_client.japan_trip_frontend.access_type == "PUBLIC",
      keycloak_openid_client.japan_trip_frontend.implicit_flow_enabled == false,
      keycloak_openid_client.japan_trip_frontend.direct_access_grants_enabled == false,
      length(keycloak_openid_client_optional_scopes.japan_trip_frontend.optional_scopes) == 0,
    ])
    error_message = "The client keeps PKCE S256, public access, no implicit or password grant and no optional scopes."
  }
}
