# The SPA client's optional scopes (SESS-AUDIT-02): the resource is authoritative, so the
# built-in optional scopes Keycloak attaches to new clients (offline_access above all, a 30-day
# refresh token that outlives the SSO session) are detached and nothing can be requested
# beyond the default scopes.
#
#   terraform -chdir=terraform/keycloak test -filter=tests/client-scopes.tftest.hcl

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

run "spa_client_has_no_optional_scopes" {
  command = plan

  assert {
    condition     = length(keycloak_openid_client_optional_scopes.japan_trip_frontend.optional_scopes) == 0
    error_message = "japan-trip-frontend must not be able to request offline_access, address, phone, organization or microprofile-jwt"
  }
}
