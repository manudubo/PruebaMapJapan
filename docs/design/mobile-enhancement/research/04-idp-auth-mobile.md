# 04 - Identidad (Keycloak/OIDC/passkeys) y login mobile: estado, hallazgos y paquetes de trabajo

Fecha: 2026-11-07. Alcance: tema de login/account/email de Keycloak (`keycloak/themes/japan-trip/**`), cliente OIDC (`frontend/src/auth/**`), coherencia con la web. Solo investigación: no se modificó código.

Etiquetas: **MEASURED** = medido por mí en esta sesión; **SOURCED** = fuente con enlace y fecha de consulta (2026-11-07); **ASSUMED** = inferencia o conocimiento previo no verificado aquí (requiere prueba, casi siempre en dispositivo real). Todo cambio que toque seguridad lleva la marca **[REQUIERE REVISIÓN DEL DUEÑO]**.

## 0. Resumen ejecutivo

1. El tema de login ya es sólido en mobile: extiende `base` (sin PatternFly), 1 card, 44px de objetivo táctil, inputs de 16px, `100dvh`, dark por `prefers-color-scheme`, `--jp-radius:0`, sin emojis, y está cubierto por tests contra HTML real de Keycloak. MEASURED en 3 anchos x 2 esquemas x 8 pantallas: sin scroll horizontal, sin objetivos <44px salvo etiquetas (§2).
2. **P0 de seguridad**: Keycloak 26.8.2 (2026-11-05) corrige un XSS almacenado en la página de login por bypass de `kcSanitize` (CVE-2026-107889, issue #53813) y el repo está en 26.8.1; el tema usa `kcSanitize(...)?no_esc` en 12 puntos. Actualizar ya (WP-01). SOURCED.
3. La brecha de coherencia más visible: la web permite tema claro/oscuro manual (`data-theme`, `frontend/src/modules/theme.ts`), el login solo sigue el SO. Un usuario con la web en oscuro manual y el SO en claro ve un destello blanco al ir a login (WP-02).
4. Falta cobertura y manejo explícito de navegadores in-app (Instagram/Facebook/etc.), donde WebAuthn/autofill de passkeys es poco fiable (WP-04). Y falta prueba en dispositivo de la PWA standalone iOS (WP-05).
5. **Recomendación de framework: no migrar a Keycloakify; mantener FTL sobre `parent=base`** (§6). El cambio a PatternFly 6 / `keycloak.v3` previsto para Keycloak 27.0 no nos afecta salvo la cuenta (que ya usa `keycloak.v3`).

## 1. Estado actual

### 1.1 Versiones
- Repo: Keycloak 26.8.1 (`keycloak/Dockerfile:1,8`; `docs/design/KEYCLOAK-UPGRADE.md`). MEASURED (lectura).
- Última publicada: **26.8.2, 2026-11-05**, etiquetada "Latest"; no hay 27.0 publicado (solo nightly). SOURCED: https://github.com/keycloak/keycloak/releases (2026-11-07).
- `keycloak.v3` (login sobre PatternFly 6) es el PR #52371, **abierto, `status/hold`, hito 27.0**; elimina `keycloak.v2`; los temas que extienden `base` se mantuvieron compatibles. SOURCED: https://github.com/keycloak/keycloak/pull/52371 (2026-11-07). Hoy el login por defecto de 26.x es `keycloak.v2` (PF5). SOURCED: https://www.authgear.com/post/keycloak-custom-login-page/ (2026-11-07).
- Organizations: irrelevantes (app de un solo tenant). `KEYCLOAK-UPGRADE.md` ya lo marca "Not relevant".

### 1.2 Tema
- Login: `parent=base` (`theme.properties:6`), estilos solo de `resources/css/login.css` (582 líneas), JS propio: `jp-login.js`, `passkey-first.js`, `passkey-last.js`, `passkey-signal.js`, `passkey-device.js`, `passkey-label.js`, `passkey-webauthn.js`. Plantillas propias: `template, login, login-username, login-password, login-reset-password, passkeys, webauthn-register, webauthn-error, error, info, footer, app-url`. El resto (register, login-update-password, select-authenticator, webauthn-authenticate, login-verify-email, ...) viene de `base` con nuestras clases (`theme.properties:36-120`).
- Account: `parent=keycloak.v3` (`account/theme.properties:1`) + `account.css` propio (otra copia de fuentes/tokens).
- Email: `parent=keycloak`, layout en tabla, tokens inline desde `config/email-theme.json`, mirror en `backend/src/email/layout.ts`, light inline + `@media (prefers-color-scheme:dark)` (`email/html/template.ftl:26-65`).
- Idiomas: `locales=es,en`, default `es` en el tema (`theme.properties:25-26`) pero la realm default es `en` (`THEME-ERROR-PAGES.md`); la app pasa `ui_locales` (`keycloak.ts:806-811`). Sin selector de idioma (decisión KC-I18N-01). 86 claves en `messages_en`, 103 en `messages_es` (la diferencia no se revisó clave a clave: ASSUMED que `es` incluye claves de email/otras).

### 1.3 Cliente OIDC (`frontend/src/auth/keycloak.ts`)
- Flujo **redirect** (no popup) con PKCE S256, `responseMode: 'fragment'` (`:596-609`), `check-sso` por iframe con `silentCheckSsoFallback:false` (`:600-603`) y `checkLoginIframe:false` (`:609`); recuperación top-level `prompt=none` una vez por pestaña para navegadores que bloquean cookies de terceros (`:375-442`, `:842-849`). Tokens solo en memoria. Re-validación en `pageshow` persistido, `visibilitychange` y `online` (`:547-562`). `returnTo` en sessionStorage con validación (`:227-280`).
- Alojamiento: `FRONTEND_MODE=selfhost` (mismo origen que `/api` y `/auth`) ya activo desde 2026-10-23 (`FRONTEND-SAME-ORIGIN.md`, `SESSION-ARCHITECTURE-DECISION.md:3`); GitHub Pages queda de fallback (cross-site).
- PWA: `manifest.json:5-7` `start_url ./index.html`, `scope ./`, `display standalone`. No hay detección de `standalone` ni de navegador in-app en `frontend/src/auth` (grep, MEASURED: 0 resultados).

## 2. Medición (MEASURED)

Método: los 8 snapshots reales de Keycloak 26.6.1 del repo (`tests/e2e/fixtures/idp-theme/*.html`: username, password, password-error, register, webauthn-register, webauthn-authenticate, error-expired-no-client, info-already-logged-in) servidos con el CSS actual, Chromium 1243 emulando móvil (touch, DPR 2), anchos 320/375/430, claro y oscuro. Script: `/tmp/claude-0/-home-user-PruebaMapJapan/1ff9e1ee-4f5e-5bf0-b4e8-fa7107aa7a88/scratchpad/shots.mjs`; resultados: `.../scratchpad/audit.json`; capturas: `.../scratchpad/shots/*.png` (p. ej. `username-320-light.png`, `register-375-dark.png`).

| Comprobación | Resultado |
|---|---|
| Scroll horizontal (`scrollWidth` vs ancho) | 0 fallos en 48 combinaciones |
| Inputs de texto <16px (zoom iOS) | 0 (los avisos del script en `registerWebAuthn`/`authenticateWebAuthnButton` son botones, falsos positivos) |
| Botones/enlaces/inputs <44px de alto | 0, salvo `label.jp-label` (texto asociado a un input, no es objetivo propio; el input de 44px es el objetivo) y el checkbox nativo de 20px (su `label` mide 44px) |
| Tamaño mínimo de fuente | 13px (hints), 14px (estado), 15px (cuerpo) |
| Altura de página a 320px | username 932px con panel passkey + formulario forzados visibles (en producción el JS muestra uno u otro; ver H-09) |

Límites de la medición: sin JS (los snapshots llevan scripts eliminados), sin teclado virtual real, sin WebKit (el runner no soporta Playwright WebKit en ubuntu26.04, ver `docs/audits/mobile-session-passkey-2026-10-19.md:144`), sin Safari/in-app reales. Docker no disponible (`docker ps`: sin daemon) así que no se levantó Keycloak.

## 3. Coherencia de tokens tema Keycloak <-> web

- Mecanismo: **copia + test de deriva**, no compartición. `login.css:96-150` copia `--jp-*` de `frontend/src/styles/main.css:94-200`; `tests/e2e/idp-theme-static.spec.ts:566-595` verifica 18 tokens compartidos (claro y oscuro) y que cada color claro tenga par oscuro. Desvíos deliberados documentados: `--jp-field-border`, `--jp-success`, `--jp-warning`, `--jp-radius`, `--jp-font` (contraste).
- Copias adicionales sin test conocido (MEASURED por lectura): `account/resources/css/account.css`, `config/email-theme.json` + `backend/src/email/layout.ts` (con test propio `email-theme.test.ts`), y el CSS crítico inline de `frontend/index.html:75-82` (ahí `--jp-text-tertiary:#86868b` frente a `#6e6e73` de `main.css:131`; `#86868b` sobre blanco da ~3.5:1, no cumple AA 4.5:1 para texto; contraste calculado de memoria: ASSUMED, verificar). Cuatro/cinco copias del mismo vocabulario.
- Mecánica de dark distinta: web = `[data-theme="dark"]` con toggle manual; login = `@media (prefers-color-scheme: dark)` (`login.css:125`). Consecuencia en H-02.
- `--jp-radius:0` y sin emoji: `frontend/tests/ui-square-corners.test.ts` y `keycloak-theme-input-size.test.ts` cubren el tema (MEASURED por lectura de `grep`). Verifiqué `border-radius` en `login.css`: todas las ocurrencias usan `var(--jp-radius)`.
- Recomendación: no compartir un fichero físico (la build de Vite y el tema de Keycloak son artefactos distintos, y una importación cruzada rompería el hash de assets `jpAssetVersion`); sí **generar** `login.css`/`account.css`/email tokens desde un único JSON (`config/design-tokens.json`) con un script como el ya existente `app-url.mjs --write` (WP-06). Dependencia: `main.css` es de otro equipo; el JSON solo sería la fuente de los consumidores del IdP en la primera fase.

## 4. Hallazgos

Severidad: P0 = seguridad/bloqueo de login; P1 = degrada seguridad percibida, conversión o coherencia en mobile con alta probabilidad; P2 = mejora.

| ID | Sev | Hallazgo | Evidencia | Etiqueta |
|---|---|---|---|---|
| H-01 | P0 | Keycloak 26.8.1 sin el fix 26.8.2 (XSS almacenado en login vía bypass de `kcSanitize`, CVE-2026-107889). Nuestro tema renderiza con `kcSanitize(...)?no_esc` en `template.ftl:64,138`, `login.ftl:37`, `login-username.ftl:27`, `login-password.ftl:30`, `login-reset-password.ftl:20`, `webauthn-error.ftl:33,62`, `error.ftl:79`, `info.ftl:27` | `keycloak/Dockerfile:1,8`; releases (SOURCED) | SOURCED + MEASURED |
| H-02 | P1 | El tema del login no hereda la elección manual claro/oscuro de la web. Web: `theme.ts:20-55`; login: solo `prefers-color-scheme` (`login.css:125`) y `<meta name="color-scheme" content="light dark">` (`template.ftl:24`). Tampoco hay `<meta name="theme-color">` en el login (sí en `frontend/index.html:6`) | MEASURED (lectura) |
| H-03 | P1 | Navegadores in-app (Instagram, Facebook, TikTok, etc.): WebAuthn depende de la app anfitriona, el conditional UI no funciona y a veces ni aparece; el login mostrará botón de passkey que no sirve. No existe detección ni aviso ("abrir en el navegador"). `passkey-first.js:250-253` ya cae al formulario si no hay conditional mediation (bien), pero `jp-login.js:53` solo trata la ausencia total de `PublicKeyCredential` | SOURCED https://www.corbado.com/blog/passkeys-in-app-browsers (2026-11-07), vendor blog; ASSUMED para builds actuales de cada app |
| H-04 | P1 | PWA standalone iOS: sin comprobación. Cookies de la PWA separadas de Safari; con selfhost el login es mismo origen y dentro de `scope`, con Pages sería cross-origin (los reportes comunitarios dicen que sale a un navegador y vuelve a Safari, no a la PWA). No hay API para usar `ASWebAuthenticationSession` desde una PWA (solo apps nativas) | SOURCED (reportes, no oficiales): https://groups.google.com/g/django-allauth/c/kR29ycHGyNQ , https://github.com/Naijei1/FlashCardApp/pull/19 (2026-11-07); `MOBILE-COVERAGE.md` ya lo lista como "R" (solo dispositivo real) |
| H-05 | P1 | La fila "Keycloak login / register screens" de `MOBILE-COVERAGE.md` está en `gap` para 320-430, landscape, tablet, dark, motion, texto 150%. Hay tests estáticos (`idp-theme-*`), pero no en WebKit móvil ni con zoom de texto | `MOBILE-COVERAGE.md` tabla "Journeys x checks" |
| H-06 | P1 | Dark mode de los emails: Gmail ignora `prefers-color-scheme`; la app de Gmail aplica inversión propia (parcial/total según fuente). El diseño es "claro inline + overrides", razonable, pero el bloque de código (`codeBg #f5f5f7`) y el acento superior pueden invertirse mal. Apple Mail respeta `color-scheme`/`supported-color-schemes` (ya declarados, `template.ftl:41-42,46`) | SOURCED: https://www.litmus.com/blog/the-ultimate-guide-to-dark-mode-for-email-marketers , resumen de https://dev.to/mailpeek/the-complete-guide-to-email-client-rendering-differences-in-2026-243f (2026-11-07); inversión exacta de Gmail "disputada": ASSUMED, probar con Litmus/Email on Acid o cuentas reales |
| H-07 | P2 | `autofocus` en el campo de e-mail (`login-username.ftl:20`, `login.ftl:16`) y en la contraseña (`login-password.ftl:18`): en Android abre el teclado al cargar y tapa el botón "Continuar con passkey"/el contexto; iOS Safari ignora `autofocus` sin gesto. Combinado con el prompt automático de passkey (`passkey-first.js`) puede haber dos superficies compitiendo (hoja de passkey + teclado) | ASSUMED (comportamiento de teclado), probar en dispositivo |
| H-08 | P2 | Falta `enterkeyhint="go"` en e-mail/contraseña (en la app existe para el OTP: `OTP-ERGONOMICS.md:§4`). En login: sin `enterkeyhint` | MEASURED (grep en `login*.ftl`) |
| H-09 | P2 | Orden en `login-username`: el enlace "Recuperar acceso por email" (`login-username.ftl:49-53`) queda entre el botón principal y el botón secundario "Iniciar sesión con passkey" (`passkeys.ftl:16`), como se ve en `.../shots/username-320-light.png`. Para un usuario con passkey la acción secundaria queda enterrada bajo un enlace de rescate. Medición con ambos paneles forzados visibles; en producción depende del JS | MEASURED (captura) |
| H-10 | P2 | `info.ftl:46` imprime `${message.summary}` sin `kcSanitize` ni `no_esc`; seguro solo si el autoescape de FreeMarker está activo para esa plantilla. Los 26.7+ usan `VERSION_2_3_32` (`KEYCLOAK-UPGRADE.md`) y `template.ftl`/`webauthn-error.ftl` usan aún `${execution}` sin `?c` | ASSUMED (no ejecutado); verificar con un mensaje con `<` en un test de render |
| H-11 | P2 | `silentCheckSsoFallback:false` + `checkLoginIframe:false` es correcto; el coste restante es una ida `prompt=none` top-level por pestaña en Safari/ITP cuando el frontend está en Pages (cross-site). Con selfhost el iframe es first-party y el problema desaparece, pero no hay telemetría que lo confirme en dispositivos reales | `FRONTEND-SAME-ORIGIN.md:"Not done here"`; `SESSION-MEASURE.md` |
| H-12 | P2 | Cookies SameSite: Keycloak 26 emite sus cookies de sesión con `SameSite=None; Secure` por HTTPS para permitir el iframe, y el check-sso depende de ello en cross-site; en selfhost podrían endurecerse a `Lax` si se eliminara el iframe cross-site, pero hoy no se puede sin cambiar `check-sso`. ASSUMED (conocimiento de Keycloak, no verificado aquí); **[REQUIERE REVISIÓN DEL DUEÑO]** |
| H-13 | P2 | WCAG 2.2: 3.3.8 Accessible Authentication: passkeys + paste + autofill de gestor de contraseñas cumplen; el login no pide transcribir códigos (el OTP del e-mail está en la app, con paste/autofill, `OTP-ERGONOMICS.md:§5`). 2.5.8 target size: cumple (44px, test `idp-theme-static.spec.ts:~598`). Pendiente de verificar: 3.2.6 Consistent Help (el enlace de recuperación solo aparece en pasos de passkey y username, no en password/error), 2.4.11 Focus Not Obscured con teclado virtual | SOURCED WCAG (ya citado en `OTP-ERGONOMICS.md`); resto ASSUMED |
| H-14 | P2 | `viewport` sin `viewport-fit=cover` ni `interactive-widget`; correcto para no-standalone, pero en PWA standalone iOS el contenido del login (si carga dentro del contexto standalone) no usará safe areas; verificar en dispositivo | `theme.properties:7`; `MOBILE-COVERAGE.md` ("pages do not set viewport-fit=cover") |
| H-15 | P2 | bfcache: login ya trata `pageshow` persistido en `jp-login.js:43` y `passkey-first.js:285`; el cliente re-valida en `keycloak.ts:547-551`. Sin hallazgo, solo falta test en WebKit real | MEASURED (lectura) |

### Sobre los puntos pedidos y sin hallazgo
- **Input zoom iOS**: cubierto (16px, `login.css:353` + test). **Autofill**: `autocomplete="username webauthn"`, `current-password`, `email` presentes (`login-username.ftl:265`, `login-password.ftl:18`, snapshot `register.html:58`), con test `idp-autofill-static.spec.ts`.
- **OTP / WebOTP**: el login de Keycloak no tiene paso OTP en el flujo (passkey o contraseña; `otp` solo en un usuario de test). El OTP de e-mail vive en la app. WebOTP es solo SMS (SOURCED, MDN, citado en `OTP-ERGONOMICS.md`); no aplica. Si algún día se activara TOTP en Keycloak, la plantilla `base` `login-otp.ftl` debe revisarse (autocomplete/inputmode); no pude leerla (sin distribución local de Keycloak): ASSUMED.
- **Passkeys**: conditional UI (autofill) y selector de credencial recordada ya implementados (`PASSKEY-CHOOSER.md`, `PASSKEY-FIRST-LOGIN.md`), señal de credencial desconocida (`PASSKEY-SIGNAL.md`).
- **Popup vs redirect**: redirect es la elección correcta para iOS/in-app (los popups no se pueden cerrar por script en PWA según reportes: SOURCED https://www.patreondevelopers.com/t/oauth-inside-pwa-in-ios-takes-you-out-of-pwa-and-in-to-safari/6603). No cambiar.
- **Refresh con pestaña en background**: `visibilitychange` re-valida (`keycloak.ts:553`); los timers de pestañas en background se estrangulan en móvil, por eso la re-validación al volver es la defensa correcta. Sin hallazgo.
- **Idioma**: ver 1.2; riesgo: `defaultLocale=es` en el tema vs realm `en` (ASSUMED que `ui_locales` lo resuelve); sin cambios.

## 5. Estado de WebAuthn y novedades (SOURCED salvo nota)

- WebAuthn Level 3: W3C Recommendation del 2026-08-25 (https://www.w3.org/TR/webauthn-3/, 2026-11-07).
- **Related Origin Requests**: Chrome 128/129+, Safari 18 (el segundo, de blog de proveedor). No necesario: un único RP ID (`rpId` en `passkeys.ftl`). No tocar. https://developer.chrome.com/blog/passkeys-updates-chrome-129
- **Signal API**: Chrome 132 (escritorio y Android); en Safari 26 hay soporte con un bug WebKit reportado (#298951, estado actual no verificado). Ya implementado en `passkey-signal.js`; los fallos deben ser silenciosos. https://developer.chrome.com/docs/identity/webauthn-signal-api , https://www.corbado.com/blog/webauthn-signal-api
- **Conditional create** (crear passkey tras un login con contraseña, sin diálogo previo): cobertura estimada Chrome ~97 % / Safari ~95 % de sesiones (Corbado Q1 2026, vendor) https://www.corbado.com/passkey-benchmark-2026/webauthn-client-capabilities . Keycloak no lo implementa en su plantilla de registro (ASSUMED); se haría con un acción propia en la app (ya existe el diálogo de invitación). Es un experimento (WP-10), no una prioridad.
- Híbrido/cross-device (QR/Bluetooth): lo gestiona el navegador/SO; el tema solo debe no impedirlo (no fijar `authenticatorAttachment`/`hints` de forma restrictiva). No auditado en dispositivo.

## 6. Recomendación sobre framework/tema

**Mantener FTL propio sobre `parent=base`. No adoptar Keycloakify ni migrar a PatternFly.**

| Opción | Costo | Riesgo | Veredicto |
|---|---|---|---|
| A. Seguir con FTL+CSS propio (hoy) | Cero de migración; mantenimiento de 12 plantillas y 7 módulos JS | Cambios en macros de `base` por versión (mitigado: ensayo de upgrade ya documentado en `KEYCLOAK-UPGRADE.md`; el `webauthnRegister.js` roto en 26.7 se detectó y arregló) | **Recomendada** |
| B. Keycloakify v11 (React/TS, Storybook, build a JAR) | L: reescribir 17 pantallas y 7 módulos JS, sustituir `tests/e2e/fixtures/idp-theme/*` (snapshots de HTML real de Keycloak y 17 specs `idp-*`), nueva cadena de build (Node + empaquetado JAR/Maven en el `Dockerfile`), dependencia nueva con su ciclo de releases | Alto: el tema actual ya pinta sobre `base` sin dependencias; Keycloakify v11 sigue pensado en torno a `parent=keycloak` y a sus `kcContext` tipados (discusión https://github.com/keycloakify/keycloakify/discussions/729); regresión en el flujo de passkey que hoy está probado de forma exhaustiva; el nuevo bundle JS aumenta superficie CSP | No: el beneficio (tipado, Storybook) no compensa. SOURCED: https://github.com/keycloakify/keycloakify , https://www.npmjs.com/package/keycloakify (2026-11-07). Releases: v11.16.4 según npm; fecha exacta no confirmada |
| C. Temas oficiales `keycloak.v2`/`keycloak.v3` con CSS encima | M | PF5→PF6 en 27.0 rompe selectores; incompatible con la regla "cuadrado/sin emoji" sin sobrescribir mucho CSS de PatternFly | No |
| D. Login propio en la app + ROPC/direct grant | L | Debilita seguridad (fuera de OAuth 2.1/RFC 9700, ver `docs/security/rfc9700-checklist.md`), pierde passkeys del IdP, phishing | **No (rechazado)** |

Condición para reconsiderar B: si se necesitaran más de ~6 pantallas nuevas (organizations, consentimiento, MFA configurable) o hubiera 2+ desarrolladores que prefieran React. Riesgo de 27.0: bajo para el login (extiende `base`), medio para la cuenta (`keycloak.v3` con CSS propio; revisar en cuanto 27.0.0 salga). Preparación: WP-09 (CI contra nightly).

## 7. Riesgos de seguridad por cambio propuesto

| Cambio | Riesgo | Mitigación | Marca |
|---|---|---|---|
| Subir a 26.8.2 (WP-01) | Migración de modelo posible (aunque es parche); reinicio de sesiones | Ensayo con el runbook de `docs/SELF-HOSTING.md` y dump de BD; es parche, mismo modelo | **[REQUIERE REVISIÓN DEL DUEÑO]** (despliegue) |
| Quitar `?no_esc`/`kcSanitize` donde el mensaje es texto plano (WP-03) | Mensajes con enlaces/HTML de Keycloak (p. ej. `info`, requiredActions) dejarían de mostrar formato | Inventario de claves con HTML en `messages_*`; test de render con `<` y `&` | **[REQUIERE REVISIÓN DEL DUEÑO]** |
| Sincronizar tema claro/oscuro (WP-02) | Leer `localStorage` de la app desde el origen del IdP solo es posible en selfhost (mismo origen); un valor manipulado solo cambia el tema (solo se aceptan `light`/`dark`); no se transmite nada al servidor | Whitelist estricta; JS externo (sin inline), sin tocar cookies de sesión. Escritura en la app: fuera de mi alcance (`modules/theme.ts`) | **[REQUIERE REVISIÓN DEL DUEÑO]** (CSP del IdP y same-origin shared fate, `FRONTEND-SAME-ORIGIN.md:"Security delta"`) |
| Detección de in-app browser (WP-04) | Sniffing de User-Agent frágil; no debe bloquear (solo avisar); no debe cambiar el flujo de redirect | Solo banner informativo con botón "copiar enlace"; nunca deshabilitar el login | Bajo; marcar igualmente porque toca `frontend/src/auth` |
| Cambios de PWA standalone (WP-05) | Intercambio de credenciales entre Safari y PWA (handoff tokens de los hilos comunitarios) **no se recomienda** | Solo medir; no implementar handoff sin diseño de seguridad | **[REQUIERE REVISIÓN DEL DUEÑO]** |
| Quitar `autofocus`/orden/`enterkeyhint` (WP-07) | Ninguno de seguridad; riesgo de romper `passkey-first.js` (usa foco y selectores) | Tests `idp-passkey-first-*` | No requiere |
| Endurecer SameSite de cookies del IdP (H-12) | Rompe `check-sso` iframe y Pages | No proponer ahora | **[REQUIERE REVISIÓN DEL DUEÑO]** |
| Generar tokens desde JSON (WP-06) | Cambia valores visibles; cambia `jpAssetVersion` (caché de 30 días del tema) | Usar el script de versión existente (`asset-version.mjs`) | No requiere |
| Email: ajustes de dark mode (WP-08) | Ninguno de seguridad; no poner el código en el asunto/preheader sin decisión (`OTP-ERGONOMICS.md:§3`) | — | No requiere |
| Conditional create (WP-10) | Crea credenciales sin diálogo explícito: política de consentimiento y `PASSKEY-LAST-DELETE.md` | Experimento detrás de flag | **[REQUIERE REVISIÓN DEL DUEÑO]** |

## 8. Paquetes de trabajo

Reglas de colisión: los paquetes solo tocan `keycloak/**`, `frontend/src/auth/**`, `tests/e2e/idp-*`/`fixtures/idp-theme/**`, `frontend/tests/` de auth y `docs/design/` (nuevo fichero). Ninguno toca `frontend/src/styles/*` ni `frontend/src/components/*`. Dependencias externas se indican como "coordinar". Esfuerzo: S <0,5 d, M 0,5-2 d, L >2 d.

### WP-01 Parche Keycloak 26.8.2 (S, riesgo medio) **[REQUIERE REVISIÓN DEL DUEÑO]**
- Archivos: `keycloak/Dockerfile` (líneas 1 y 8), `keycloak/docker-compose.yml`, `docs/design/KEYCLOAK-UPGRADE.md` (nota de fecha), y los lugares que fijan la versión (`grep -rn "26.8.1"`: terraform/CI/scripts; no verificados aquí).
- Criterios: `kc.sh --version` = 26.8.2; specs `idp-flow, idp-config, idp-hardening, idp-reauth, idp-passkey-last, idp-passkey-first` verdes (74 tests, como en `KEYCLOAK-UPGRADE.md`); plan de Terraform sin deriva.
- Tests: suite IdP real; añadir caso de render con `<img onerror>` en `messages`/`message.summary` (ver WP-03).

### WP-02 Tema claro/oscuro coherente + `theme-color` en el login (M, riesgo medio) **[REQUIERE REVISIÓN DEL DUEÑO]**
- Archivos: `keycloak/themes/japan-trip/login/template.ftl` (head), nuevo `login/resources/js/jp-theme.js` (listado en `theme.properties` `scripts=`), `login/resources/css/login.css` (añadir bloques `:root[data-theme="dark"]` y `[data-theme="light"]` además del `@media`), `account/resources/css/account.css` igual, `tests/e2e/idp-theme-static.spec.ts` (extender el test de tokens: bloque `[data-theme=dark]` debe igualar el de la app). Coordinar: la clave `THEME_KEY` de `frontend/src/modules/theme.ts` es de otro equipo; solo se lee.
- Comportamiento: en selfhost (mismo origen) leer `localStorage` con try/catch y aceptar solo `light|dark`; si falla, seguir `prefers-color-scheme`. En Pages (cross-origin) no hay forma de saberlo: queda el comportamiento actual. Añadir `<meta name="theme-color">` con media queries claro/oscuro (`#f5f5f7`/`#000000`).
- Aceptación: web en oscuro manual + SO claro => login oscuro sin destello (en selfhost); sin `localStorage` => sin error; sin JS => igual que hoy.
- Tests: Playwright con `colorScheme:'light'` y `localStorage` pre-sembrado; test estático de whitelist.

### WP-03 Auditoría de `no_esc`/`kcSanitize` y escape (S-M, riesgo medio) **[REQUIERE REVISIÓN DEL DUEÑO]**
- Archivos: `login/template.ftl:64,138`, `login.ftl:37`, `login-username.ftl:27`, `login-password.ftl:30`, `login-reset-password.ftl:20`, `webauthn-error.ftl:33,62`, `error.ftl:79`, `info.ftl:27,46`, `login/messages/*.properties` (solo lectura), test nuevo `tests/e2e/idp-theme-escape-static.spec.ts`.
- Cambios: sustituir `?no_esc` por escape por defecto donde el mensaje no deba tener HTML (el `?no_esc` de `url.ssoLoginInOtherTabsUrl` dentro de JS debe pasar a `?js_string` o `?c`); escapar `info.ftl:46`; adoptar `?c` en `${execution}`/`${challenge}` (pendiente anotado en `KEYCLOAK-UPGRADE.md`).
- Aceptación: ninguna plantilla del tema con `?no_esc` salvo lista blanca justificada; test que falla si aparece uno nuevo (patrón como el que ya prohíbe URLs en el tema).

### WP-04 Aviso en navegadores in-app (M, riesgo bajo-medio)
- Archivos: nuevo `frontend/src/auth/inAppBrowser.ts` (detección pura + test), integración mínima en `frontend/src/auth/keycloak.ts:login()` (solo mostrar aviso previo si no se ha descartado; nunca bloquear) y `frontend/src/auth/authStatusUI.ts` si ya renderiza avisos; en el IdP: bloque `data-` + `login/resources/js/jp-login.js:51-56` (mostrar nota "Abre este enlace en Safari/Chrome para usar tu passkey" y botón copiar enlace sin emoji). Textos nuevos en `messages_en/es.properties` y `frontend/src/auth/authMessages.ts`. Estilos: solo `login.css` (el equipo de `styles/*` no se toca; si el aviso en la app necesita CSS, coordinar).
- Aceptación: UA de Instagram/Facebook/TikTok/Line en tests unitarios => aviso; Safari/Chrome normales => ninguno; el login sigue funcionando en ambos casos.
- Tests: `frontend/tests/in-app-browser.test.ts` (tabla de UAs, ASSUMED: lista de tokens `FBAN|FBAV|Instagram|Line|TikTok|musical_ly` habría que validar), spec estático del IdP.

### WP-05 Medición en dispositivo: PWA standalone iOS y Safari/ITP (M, riesgo bajo; sin código de producto salvo telemetría opt-in) **[REQUIERE REVISIÓN DEL DUEÑO] si deriva en cambios de flujo**
- Archivos: `docs/design/mobile-enhancement/research/` (resultados en un fichero nuevo), opcional `frontend/src/auth/sessionTiming.ts` (contadores ya existentes).
- Matriz: iPhone Safari, iPhone PWA instalada (selfhost) y PWA instalada (Pages), Android Chrome, Android PWA, in-app de Instagram. Casos: login con passkey, con contraseña, vuelta a deep link `trip-edit.html?tripId=...`, bfcache (atrás), app en background 10 min, logout en otra pestaña.
- Aceptación: tabla pasa/falla por celda, con versión de SO; decisión escrita de si Pages cross-origin se declara no soportado en iOS PWA.
- No hacer: handoff de tokens entre Safari y PWA.

### WP-06 Tokens del IdP generados desde una única fuente (M, riesgo bajo)
- Archivos: nuevo `config/design-tokens.json`, nuevo `scripts/gen-idp-tokens.mjs` (patrón de `tests/e2e/fixtures/idp-theme/app-url.mjs`), regiones marcadas en `login.css`, `account.css`, `email/html/template.ftl:26-28`, `config/email-theme.json` (hoy fuente del email; coordinar con quien posea `backend/src/email/layout.ts`), `tests/e2e/idp-theme-static.spec.ts`. Opcional: test que compare `frontend/index.html:75-82` con `main.css` (lectura; no editar el HTML).
- Aceptación: un cambio en el JSON regenera las tres salidas; el test de deriva falla si alguien edita a mano; `jpAssetVersion` se actualiza por el script existente.

### WP-07 Ergonomía del paso username/password (S-M, riesgo bajo)
- Archivos: `login-username.ftl:20,49-53`, `login-password.ftl:18`, `passkeys.ftl:16`, `login.css`, `passkey-first.js` (solo si el foco cambia).
- Cambios: `enterkeyhint="go"`; no `autofocus` en pantallas táctiles con panel de passkey (decisión: `autofocus` solo si `pointer:fine` por JS; el HTML sigue sin atributo); mover el enlace de recuperación debajo del botón de passkey alterno; revisar que la hoja de passkey no compita con el teclado.
- Aceptación: en 320x568 con teclado simulado (viewport reducido) el botón de acción principal es visible; `idp-passkey-first-*` y `idp-autofill-static` siguen verdes.
- Tests: ampliar `idp-theme-mobile`/`mobile-checks.ts` con viewport 320x480 (teclado) y texto 150 %.

### WP-08 Email: dark mode y clientes móviles (M, riesgo bajo)
- Archivos: `email/html/template.ftl`, `email/text/*.ftl` (sin cambios de contenido), `scripts/email-preview.mjs`, `docs/design/EMAIL-TEMPLATES.md` (resultados).
- Cambios: probar Gmail iOS/Android, Apple Mail, Outlook móvil (en Litmus/Email on Acid o cuentas reales); si la inversión de Gmail daña el bloque de código, usar colores intermedios que sobrevivan a la inversión (`#fffffe`-tipo trucos de Apple Mail, SOURCED en el resumen de la búsqueda; ASSUMED que aplica a nuestro layout).
- Aceptación: capturas en 4 clientes, contraste >= 4.5:1 en claro y oscuro; test `email-theme.test.ts` en verde.

### WP-09 Preparación para Keycloak 27 / PatternFly 6 (S, riesgo bajo)
- Archivos: nuevo job CI (por ejemplo `.github/workflows/idp-theme-nightly.yml`, o añadir a la existente) que corre las specs `idp-theme-*` contra `quay.io/keycloak/keycloak:nightly`; `account/theme.properties`.
- Aceptación: aviso (no bloqueo) cuando cambien macros de `base`; lista de claves de `messages` nuevas.
- Nota: no migrar el login; el PR #52371 sigue en `hold`.

### WP-10 (experimento) Conditional create de passkey y señales (M, riesgo medio) **[REQUIERE REVISIÓN DEL DUEÑO]**
- Archivos: `frontend/src/auth/**` (nuevo módulo tras login con contraseña, detrás de flag), `docs/design/PASSKEY-FIRST-LOGIN.md` (actualización).
- Aceptación: solo en navegadores con soporte; nunca crea más de una por dispositivo; respeta "nunca borrar la última" (`PASSKEY-LAST-DELETE.md`).
- Dependencia: verificar en dispositivo (soporte iOS 26); Keycloak registra la credencial vía su flujo de acción requerida (`webauthn-register-passwordless`), no vía creación silenciosa: puede exigir diseño propio.

### WP-11 Cobertura WebKit/móvil del login (M, riesgo bajo)
- Archivos: `tests/e2e/idp-theme-mobile.spec.ts` (nuevo o ampliado), `tests/playwright.config.ts` (solo añadir los specs `idp-*` a `mobile-webkit`; coordinar con dueño de CI), `docs/design/MOBILE-COVERAGE.md` (fila "Keycloak login / register screens").
- Aceptación: 8 pantallas x 320/375/430 x claro/oscuro; overflow, 44px, 16px, texto 150 %, dark, `prefers-reduced-motion` (hoy `login.css:579`).

Orden sugerido: WP-01 (inmediato) -> WP-03 -> WP-02/WP-07/WP-04 en paralelo -> WP-06/WP-08/WP-11 -> WP-05 (cuando haya dispositivo) -> WP-09/WP-10.

## 9. No verificado

- Keycloak real y plantillas `base` de la distribución (login-otp, login-update-password, register, select-authenticator): no hay distribución local ni Docker; se auditaron las plantillas propias y los snapshots reales de 26.6.1.
- Comportamiento en Safari iOS, PWA standalone iOS, Android WebView e in-app de apps sociales: sin dispositivos ni WebKit local.
- Fecha de publicación de Keycloakify 11.16.4 y estado actual del bug WebKit #298951.
- Contraste exacto de `#86868b` sobre blanco (calculado mentalmente) y del bloque de código del email bajo inversión de Gmail.
- Texto exacto de `CVE-2026-107889` y su explotabilidad contra este tema (solo el título del aviso, https://github.com/keycloak/keycloak/releases, 2026-11-07).
