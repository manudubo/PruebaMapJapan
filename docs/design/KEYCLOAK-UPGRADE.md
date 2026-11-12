# Keycloak upgrade 26.6.1 -> 26.8.1 (INFRA-KC-UPGRADE-01)

Researched and rehearsed 2026-10-15/16. Runbook for the server: `docs/SELF-HOSTING.md`, section
"Upgrading Keycloak (runbook)". Independent audit cross-checked: `docs/audits/2026-10-15-keycloak-research.md`.

## Recommendation

**Target 26.8.1** (13 Oct 2026, latest patch of the newest stable minor), upgraded in one step from 26.6.1.
Reasons: (1) 26.8.1 carries 22 security fixes and 15 hardening items, among them 2FA-enforcement and
admin-permission bypasses, a refresh-versus-revoke race and password-timing username enumeration
(https://www.keycloak.org/2026/10/keycloak-2681-released); staying on 26.6.x means none of them; (2) the
rehearsal below was clean after one theme fix; (3) the passkey setting the provider wants
(`discoverable_credential`) needs >= 26.7.0 and 26.7 is only a stepping stone. Fallback if the owner prefers
a longer soak: 26.7.5 (30 Sep 2026) is the same one-line change (not rehearsed here; 26.8.1 migrates through
26.7.0 anyway, so the schema steps are the same). 26.8.1 is 3 days old at the time of writing; waiting for a
26.8.2 is reasonable, not required.

A 26.6.x patch first is **not** a zero-risk intermediate step: every release up to 26.8.1 ships a model
migration step (the log shows `Migrating older model to 26.6.2`, `26.7.0`, `26.8.0`), so it adds one more
irreversible step and no extra rollback point. The only rollback is restoring the DB dump (rehearsed).

## Releases after 26.6.1 (Maven Central `maven-metadata.xml` lists them; dates = jar Last-Modified)

26.6.2 (19 May), 26.6.3, 26.6.4 (26 Jun) · 26.7.0 (9 Jul per audit), 26.7.1 (5 Aug), 26.7.2 (19 Aug),
26.7.3 (31 Aug), 26.7.4, 26.7.5 (30 Sep) · 26.8.0 (1 Oct per third-party source, no official post found by
me), 26.8.1 (13 Oct). Nothing newer exists (latest = 26.8.1, `https://www.keycloak.org/downloads`; 27.0 is a
milestone only). Dates marked "per" are not verified by me. Sources:
https://repo1.maven.org/maven2/org/keycloak/keycloak-server-spi/maven-metadata.xml and
https://www.keycloak.org/docs/latest/upgrading/index.html (the page served 26.8.1 content to me; the audit
saw 26.7.3 content, so that audit caveat is stale).

## Risk table (upgrade guide, 26.6.2 .. 26.8.1) and what it means here

| Change | Release | Affects this app | Status |
|---|---|---|---|
| Login theme: `webauthnRegister.js` needs hidden `authenticatorAttachment` field and reads `residentKey` | 26.7/26.8 | **Yes: enrolment ended on "Failed to register your Passkey"** (17 live specs failed) | Fixed in `webauthn-register.ftl`, compatible with 26.6.1 |
| FreeMarker `VERSION_2_3_32` defaults | 26.7.0 | Custom `.ftl` | Our pages render; `webauthn-error.ftl` / `template.ftl` still use the old unescaped `${execution}` pattern, works, adopt `?c` when convenient |
| `passkeys.ftl` base gets `mediation`, `authenticatorAttachment` | 26.8 | Ours is a fork | Works (passkey-first specs pass); optional to adopt |
| Required actions Configure OTP / Update password reordered after Verify Email | 26.7.0 | Realm required actions | Plan after upgrade shows no action drift |
| Required actions one-time by default | 26.6.2 | kc_action flows | Specs pass |
| WebAuthn AAGUID needs trusted-CA attestation | 26.6.2 | Not configured here | n/a |
| `requireResidentKey` -> `residentKey` ("Discoverable credential") | 26.7.0 | Realm WebAuthn passwordless policy | Server migrates `Yes` to `required` itself; see Terraform below |
| Login failures (brute force) in DB by default | 26.8.0 | Lockout survives restarts | Benefit |
| Offline-session index rebuild, auto index creation, `displayName` column | 26.7/26.8 | Tiny DB | Ran in seconds on H2 and PostgreSQL 16 |
| SMTP StartTLS required when enabled (CVE) | 26.8.1 | Realm `smtp_starttls` | **Check**: with `starttls=true` the server must support STARTTLS (Gmail 587 does); not testable here (no mail sink) |
| Redirect URI wildcard host, `state`/`code` params in redirect_uri rejected, token introspection `aud` check, UserInfo with lightweight tokens | 26.6.3/26.7.3/26.6.2 | Client has explicit redirects; backend uses JWKS | Contract specs pass (13/13) |
| Session cookies SHA-384 | 26.7.0 | Old `KEYCLOAK_SESSION` replaced on next request | Users may be asked to sign in once |
| Full-scope-allowed deprecation warning, sticky-session warning, `identity-brokering-api:v1`/`twitter-broker` deprecated | 26.7/26.8 | Log WARNs only | Seen in log, harmless |
| Quarkus 3.33 -> 3.40, Java 21 base image | 26.8 | Heap `-Xmx768m`, `mem_limit 1g` | Booted in dev mode (RAM headroom on the server not measured) |

Not relevant: organizations, X.509, Kerberos, LDAP, operator, FIPS, SCIM, DPoP changes, OID4VCI.
No SPI or admin REST changes touch what the Terraform provider calls (apply was clean, below).

## Terraform provider

Provider 5.10.0 (5 Oct 2026, already locked; constraint `>= 5.9.0`) is the latest and lists support for
Keycloak 26.7.x and 26.8.0 (https://github.com/keycloak/terraform-provider-keycloak/releases). **No provider change
needed.** 5.9.0 deprecated `require_resident_key`; the deprecation warning exists on any server. On 26.8.1:
fresh apply with `webauthn_discoverable_credential = true`: 42 created, second plan "No changes". Existing
realm migrated in place: the server has already turned `Yes` into `discoverable_credential = required`, so a plan
with the flag `false` shows one in-place diff (`required -> not specified`); applying it works and re-plans
clean; flipping to `true` afterwards is one more in-place update and keeps existing passkeys usable.

## New features that matter here

* **Discoverable credential** (26.7.0): supported, flag `WEBAUTHN_DISCOVERABLE_CREDENTIAL`; CI now sets it
  true. Owner server default stays `false` (identical meaning); flip after verification.
* **Login failures stored in the database** (26.8.0): brute-force counters survive restarts.
* Client secret rotation and SCIM supported in 26.8 (could serve the `travelmap-recovery` secret later; not enabled).
* Step-up / re-authentication for application-initiated actions: nothing new found beyond what the realm already
  uses (`max_auth_age` on UPDATE_PASSWORD, tested by `idp-reauth.spec.ts`); step-up for SAML only.
* The gap "UPDATE_PASSWORD kc_action cannot require the e-mail code": **no feature found** in 26.7 or 26.8 release notes
  or the upgrade guide (searched OTP, e-mail, required actions, AIA).

## Verified live (real Keycloak distributions, Chromium, throwaway realm from `terraform/keycloak`)

Specs: idp-flow, idp-config, idp-hardening, idp-reauth, idp-passkey-last, idp-passkey-first (74 tests).

| Server | Result |
|---|---|
| 26.6.1 baseline (fresh, old theme) | 65 passed, 7 failed, 1 skipped |
| 26.8.1 fresh, **old theme** | 48 passed, 24 failed: 17 passkey enrolments (theme bug above) |
| 26.8.1 fresh, fixed theme | 65 passed, 7 failed, 1 skipped: identical to baseline |
| 26.8.1 fresh, fixed theme + `main` (incl. passkey-last.js), final script | 69 passed, 3 failed, 1 skipped; the failing `passkey-last` test passed 2/2 alone (a navigation race in the test) |
| 26.6.1 H2 data -> 26.8.1 in place | login with password and with the pre-upgrade passkey OK; plan: only the passkey diff above; suite 63 passed (2 passkey-first flakes, 11/11 alone) |
| 26.6.1 PostgreSQL 16 -> 26.8.1 in place | `migration_model` 26.6.1 -> 26.8.1; password and pre-upgrade passkey sign-in OK |
| Rollback: `pg_dump -Fc` taken on 26.6.1 DB, restored into a fresh database, 26.6.1 started | password and passkey sign-in OK |
| contract-idp + contract-theme-snapshots on upgraded DB | 13 passed |

Standing failures, same on 26.6.1 and 26.8.1 (not caused by the upgrade): `idp-reauth` x2 (sandbox: the redirect to
`https://manudubo.github.io` ends on `chrome-error://`, cannot reach the stubbed origin here; passes in CI per
history). The unreproduced `passkey-last` flake is a test race.

## Not verified

* Docker image build and `start --optimized` (no Docker here; only `start-dev` on the tar.gz of the same version),
  so also the `kc.sh build` step with `KC_DB=postgres`, `/auth` relative path and the compose memory limit.
* E-mail (no Mailpit/SMTP here): registration, recovery, verification mails, STARTTLS behaviour,
  `idp-registration`, `registration-integration`, `real-stack-journeys` (need backend + Postgres + Mailpit), Firefox.
* Downgrade of the image on a migrated DB (documented upstream as unsupported; not attempted), the owner's real
  data volume, and the production Postgres version.
* Image digest: **the repo pins tags, not digests** (`keycloak/Dockerfile`, `keycloak/docker-compose.yml`,
  `deploy/selfhost/keycloak/Dockerfile`, `scripts/ci/keycloak-flow.sh`); no registry access here to resolve a digest.
  To pin one: `docker buildx imagetools inspect quay.io/keycloak/keycloak:26.8.1` and use `...:26.8.1@sha256:<digest>`.

## Follow-ups (suggested, not done)

Adopt the 26.8 `?c` escaping in `template.ftl`/`webauthn-error.ftl`; extend `keycloak-flow.yml` to run
`idp-passkey-first`/`idp-passkey-last`; the e-mail theme test lists the 17 templates of 26.6.1 (26.8 adds the unused
`verifiable-credential-offer`); keep `keycloak-flow.yml` edits in one block when touching it.

## Escape en el tema (2026-11-12)

Defensa en profundidad frente al bypass de `kcSanitize` de CVE-2026-107889 (Keycloak 26.8.2 lo corrige; la subida de
version se maneja aparte). Independiente de la version: reducir los `?no_esc` del tema de login. Evidencia: los
`messages_en/es.properties` del tema no contienen ni una etiqueta ni una entidad HTML (lo comprueba el test), los
mensajes de las capturas reales de Keycloak 26.6.1 no llevan marcado, y FreeMarker 2.3.32 con salida HTML escapa
`& < > " '` en un `${...}` normal (verificado con una ejecucion real de FreeMarker 2.3.32).

| Uso (antes) | Decision | Motivo |
|---|---|---|
| `login.ftl:37`, `login-username.ftl:27`, `login-password.ftl:30`, `login-reset-password.ftl:20` (`messagesPerField`) | escape por defecto | errores de campo: texto plano |
| `webauthn-error.ftl:33` (`webauthn-error-title`), `:47` (`doTryAgain`) | escape por defecto | etiquetas del tema/Keycloak, sin HTML |
| `webauthn-error.ftl:39,62`, `error.ftl:79` (`jpSummary`) | escape por defecto | frase de error de Keycloak o del navegador, texto plano (detalle de soporte) |
| `info.ftl:27` (`messageHeader`), `:46` (`requiredAction.*`) | escape por defecto | titulos y nombres de accion, texto plano |
| `info.ftl:46` (`message.summary`, ya escapado por defecto) | `?esc` explicito | no depende de una suposicion |
| `template.ftl:64` (`url.ssoLoginInOtherTabsUrl` dentro de `<script>`) | `?js_string?no_esc` (lista blanca) | el escape HTML rompe el `&` de la URL en JS; `?js_string` escapa comillas, `\` y `</script>`/`<!--` |
| `template.ftl:138` (`message.summary`) | se conserva `kcSanitize(...)?no_esc` (lista blanca) | Keycloak compone el mensaje (bundles propios, localizacion del realm) y puede llevar formato ligero |

No adoptado: `?c` en `${execution}` / `${challenge}`. Ambos se imprimen en atributos HTML; `?c` sobre un string da un
literal entre comillas (`"abc"`, y con salida HTML `&quot;abc&quot;`), lo que rompe el `value=`/`data-challenge=`. Ya
van escapados por defecto; `?c` solo es correcto dentro de JS (como `webauthn-register.ftl`, sin cambios).

Lista blanca (maximo 2 usos, `tests/e2e/idp-theme-escape-static.spec.ts` falla ante cualquier otro `?no_esc`,
`?noesc`, `<#noautoesc>` o formato de salida no HTML): `url.ssoLoginInOtherTabsUrl?js_string` y
`kcSanitize(message.summary)`, ambos en `login/template.ftl` con un comentario `?no_esc WHITELIST n/2`.
Decision pendiente del dueno: `message.summary` en `template.ftl` es el unico punto que sigue expuesto al bypass; si
ningun mensaje real necesita formato, se puede pasar a `${message.summary}` y reducir la lista blanca a 1.

Verificacion manual tras desplegar: login (error de usuario/clave), error (redirect_uri invalido), info (ya
conectado; cuenta actualizada), passkeys (registro y error), restablecer contrasena (usuario vacio), webauthn-error
(cancelar el aviso del navegador); mirar que no aparezcan etiquetas ni `&...;` como texto y que los apostrofes salgan bien.
