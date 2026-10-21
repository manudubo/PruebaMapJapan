# KC-I18N-01: realm internationalization. The language follows the browser; English is the
# default when the browser asks for neither supported language. The behaviour itself is checked
# against a real Keycloak (tests/e2e/idp-i18n.spec.ts).
#
#   terraform -chdir=terraform/keycloak test -filter=tests/i18n.tftest.hcl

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

run "english_and_spanish_with_english_default" {
  command = plan

  assert {
    condition     = length(keycloak_realm.japan_trip.internationalization) == 1
    error_message = "the realm must enable internationalization (one block)"
  }
  assert {
    condition     = keycloak_realm.japan_trip.internationalization[0].default_locale == "en"
    error_message = "English must be the default when the browser language is neither supported nor present"
  }
  assert {
    condition     = keycloak_realm.japan_trip.internationalization[0].supported_locales == toset(["en", "es"])
    error_message = "supported locales must be exactly en and es (the languages the themes ship)"
  }
}
