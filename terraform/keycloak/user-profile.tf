# KC-UP-01: the extra user-profile attributes and their en/es labels. The profile resource itself is in
# main.tf (keycloak_realm_user_profile.japan_trip); it renders local.extra_profile_attributes.
#
# What the audit found (static read of the repo; nothing run against the real realm):
#   - mappers.tf maps the user attributes `avatar_url` and `preferences` into the id token and userinfo
#     (never the access token: SEC-25). The profile declared only username, email, firstName, lastName and
#     unmanaged attributes are off, so Keycloak drops undeclared attributes on write and never reads them
#     back: both claims come out empty. Nothing in the repo writes those attributes either: the SPA reads
#     avatar and preferences from the BACKEND (GET /api/users/me, columns users.avatar_url / users.preferences,
#     written by PATCH /api/users/me), the SPA reads only sub / email / name / preferred_username from the
#     token (frontend/src/auth/keycloak.ts getUserInfo), and backend extractUserInfo (which reads the two
#     claims from the ACCESS token, where they are never present) has no caller outside tests.
#   - So the empty claims break nothing today. Declaring the attributes makes the mappers truthful (an admin
#     can set the attribute and it reaches the id token and userinfo) and gives the account console labels.
#
# Why it is behind a variable that defaults to "off":
#   - A user-editable declared attribute is rendered by Keycloak's registration page and the account console.
#     The registration form asks only for the e-mail address (REG-01); adding free-text "avatar_url" and
#     "preferences" inputs to it would be a regression, and the login theme does not override register.ftl
#     (it inherits Keycloak's, which lists every attribute the user may edit). Whether Keycloak 26.8.1 hides
#     them is UNVERIFIED (no real server here).
#   - "admin_edit" (view: admin and user, edit: admin only) declares them without any new input in the
#     registration form or the account console; the user sees them read-only. "user_edit" is the requested
#     variant (view and edit: admin and user) and needs the owner's check of the registration page first.
#   - Neither value is consumed by the app, so the safe default is to change nothing.
#
# unmanaged_attribute_policy (variables.tf: null = disabled, the realm's value today) stays disabled on purpose:
# with ENABLED any signed-in user could write arbitrary attributes through the Account API, and the two
# mappers above would turn them into claims. ADMIN_EDIT / ADMIN_VIEW would keep them out of the user's hands,
# but nothing here needs unmanaged attributes, so there is no reason to widen the surface.
#
# locale: Keycloak adds its own `locale` attribute when internationalization is on (it is, en and es). The
# opt-in user_profile_declare_locale declares it explicitly so it has a validated value list and a label;
# whether an explicit declaration replaces the built-in one, and whether it then appears on the
# registration form, is UNVERIFIED. Leave it off unless you have looked at the registration page.
locals {
  profile_extras_on = var.user_profile_extra_attributes != "off"
  # "user_edit": the user can view and edit; "admin_edit": the user can only view. The admin can always edit.
  profile_extras_edit = var.user_profile_extra_attributes == "user_edit" ? ["admin", "user"] : ["admin"]

  extra_profile_attributes = concat(
    local.profile_extras_on ? [
      {
        name         = "avatar_url"
        display_name = "$${jpProfileAvatarUrl}"
        view         = ["admin", "user"]
        edit         = local.profile_extras_edit
        validators = [
          { name = "length", config = tomap({ max = "2048" }) },
          # https only (the backend accepts http too but the claim is never rendered from here).
          { name = "uri", config = tomap({ allowedSchemes = jsonencode(["https"]) }) },
        ]
      },
      {
        name         = "preferences"
        display_name = "$${jpProfilePreferences}"
        view         = ["admin", "user"]
        edit         = local.profile_extras_edit
        # A JSON string written by an admin tool: Keycloak has no JSON validator, so bound the size.
        validators = [
          { name = "length", config = tomap({ max = "2048" }) },
        ]
      },
    ] : [],
    var.user_profile_declare_locale ? [
      {
        name         = "locale"
        display_name = "$${jpProfileLocale}"
        view         = ["admin", "user"]
        edit         = ["admin", "user"]
        validators = [
          { name = "options", config = tomap({ options = jsonencode(["en", "es"]) }) },
        ]
      },
    ] : [],
  )

  # Message keys of the labels above. They are prefixed jpProfile so no built-in key is shadowed.
  profile_labels = {
    en = {
      jpProfileAvatarUrl   = "Profile picture address"
      jpProfilePreferences = "Preferences"
      jpProfileLocale      = "Language"
    }
    es = {
      jpProfileAvatarUrl   = "Dirección de la imagen de perfil"
      jpProfilePreferences = "Preferencias"
      jpProfileLocale      = "Idioma"
    }
  }
}

# Realm-level message overrides (they apply to the login and account themes, whatever their bundles hold),
# only for the locales the realm supports (main.tf: en and es). Created only together with the attributes.
resource "keycloak_realm_localization" "user_profile_labels" {
  for_each = length(local.extra_profile_attributes) > 0 ? local.profile_labels : {}

  realm_id = keycloak_realm.japan_trip.id
  locale   = each.key
  texts    = each.value
}
