# Auditoría IAM del frontend y GitHub Actions/Pages — 2026-10-15

Actualización al integrar `3997901`: **FE-03 está corregido en el código para peticiones con Authorization** mediante exclusión explícita del SW; la regresión nueva pasó 2/2. La descripción y reproducción siguientes corresponden al snapshot anterior `eb312e5`. No se comprobó aquí el despliegue efectivo de esa corrección, el retiro de cachés privadas heredadas ni futuras sesiones con cookie. Ver [estado final](2026-10-15-COVERAGE-AND-STATUS.md).

Alcance: código frontend, cliente OIDC, superficie navegador/PWA, workflows y respuesta HTTP pública. Se aplicó ECC security-review. No se modificó producto ni configuración desplegada. Severidades son riesgo contextual, no afirmaciones de explotación.

## Hallazgos

| ID | Severidad | Evidencia | Riesgo y recomendación |
| --- | --- | --- | --- |
| FE-01 | Media | `frontend/build/cspPlugin.ts:123` | `script-src 'self' 'unsafe-inline'` permite scripts inline y manejadores inyectados. Se observó idéntica política en la web pública. Una falla de escape puede ejecutar JavaScript en el origen que posee tokens en memoria. Extraer scripts inline o generar hashes durante build; eliminar `unsafe-inline` de script-src y probar payloads adversariales. No se encontró XSS explotable en esta revisión. |
| FE-02 | Media | `frontend/build/cspPlugin.ts:195`, `.github/workflows/deploy-frontend.yml:53` | Pages sirve CSP en meta, sin protección anti-framing. GET público respondió 200 sin `Content-Security-Policy` HTTP ni `X-Frame-Options`; HSTS sí presente. `frame-ancestors` no funciona en meta. Adoptar hosting/proxy con cabeceras y `frame-ancestors 'none'`; conservar controles específicos de iframe SSO, que son otra dirección de relación. |
| FE-03 | Media, condicional | `frontend/public/sw.js:79`, `frontend/public/sw.js:103` | El SW cachea cualquier GET exitoso tipo basic, incluso autenticado: no excluye Authorization, `/api`, `/auth`, ni cuenta; cache-first omite red. Probe VM con GET `/api/users/me`, Authorization sintético y respuesta basic confirmó escritura en CacheStorage. Hoy Pages y API tienen distintos orígenes y las respuestas cors no pasan esa condición. Migrar a mismo origen sin corregirlo introduce persistencia y cruce de cuentas después de logout. Restringir cache a recursos estáticos explícitos, excluir API/autenticación/Authorization y limpiar cualquier caché privada heredada. |
| CI-01 | Media | `.github/workflows/deploy-frontend.yml:9`, `.github/workflows/deploy-frontend.yml:43` | Instalar dependencias y compilar sucede en el mismo job con `pages:write` e `id-token:write`. Una dependencia de build comprometida obtiene capacidad del contexto de despliegue. Separar build con contents:read y deploy privilegiado que consume únicamente artefacto validado. |
| CI-02 | Media | `.github/workflows/deploy-frontend.yml:4`, `.github/workflows/security.yml:1` | Deploy espera solo CI, mientras gitleaks corre en otro workflow. No existe dependencia YAML que impida publicar si el scan de secretos falla. Unir controles en CI o verificar éxito del scan para el mismo SHA antes de publicar. No se inspeccionaron reglas de rama/remoto, que pueden aportar controles adicionales. |
| CI-03 | Baja | `.github/workflows/ci.yml:61`, `.github/workflows/security.yml:12` | No se encontraron tareas de análisis de dependencias, umbrales de cobertura, CodeQL ni configuración `.github/dependabot.yml`. Activar actualizaciones npm/Actions y un control de vulnerabilidades con excepciones justificadas. La ausencia del archivo no demuestra que las alertas de seguridad del servicio GitHub estén desactivadas. |

## Controles positivos

- Authorization Code con PKCE S256 configurado en `frontend/src/auth/keycloak.ts:591`; responseMode fragment transporta la respuesta de código y no implica implicit grant. El adaptador gestiona state/nonce, y las pruebas existentes incluyen callback falsificado.
- Tokens access/refresh viven en memoria del adaptador. Local/sessionStorage transportan hints, destinos y señales, no una sesión autorizada. `frontend/src/auth/crossTab.ts:60` transmite solo señal y entropía no secreta.
- Return-to comprueba origen, prefijo de ruta, barras invertidas y expiración; destino consumido una vez (`frontend/src/auth/keycloak.ts:254`). Redirect OIDC se limita a páginas registradas.
- Logout usa RP-Initiated Logout (`frontend/src/auth/keycloak.ts:865`), señal entre pestañas y revalidación de sesión. No confundir fin de SSO con revocación inmediata de un access token JWT existente: el lifespan configurado es 5 min (`terraform/keycloak/main.tf:111`).
- DOMPurify y escape/textContent para contenido de viajes y feeds, con suites XSS. No se identificó un bypass concreto; esto no constituye prueba exhaustiva de ausencia de XSS.
- Workflows usan SHAs completos, npm ci, permisos read en CI, validación checksum de gitleaks y guardas `workflow_run` contra fork/PR y checkout del SHA validado. Estos controles reducen pwn requests y cambios entre test y deploy.

## Dirección arquitectónica

La SPA actual puede mantenerse como cliente público correctamente configurado; almacenar tokens en memoria reduce persistencia pero no los protege del JavaScript que ejecuta en su origen. Para una referencia IAM, evaluar BFF que mantenga tokens servidor y use cookie de sesión HttpOnly/Secure, protección CSRF, límites de sesión y proxy API estrecho. Preferir frontend y BFF bajo origen dedicado. No convertir tokens bearer en cookies legibles por JS ni desplegar BFF same-origin antes de resolver FE-03.

RFC 10017, publicado agosto 2026 y marcado Best Current Practice, analiza BFF, backend mediador y cliente browser, amenazas JavaScript y almacenamiento. RFC 9700 sigue siendo base de seguridad OAuth. No es necesario agregar cada protocolo: elegir según modelo de amenazas y medir complejidad operativa. DPoP no elimina ejecución maliciosa dentro del cliente; WebAuthn debe coexistir con recuperación resistente a toma de cuenta.

## Verificación

- PASS: `npm run test:run --workspace=frontend`: 95 archivos, 2271 tests; duración reportada 23.08 s. Incluye init/timeout/offline/retry, recuperación, señales entre pestañas, pérdida de sesión, validación, XSS, SW y CSP. Evidencia local: `/tmp/travelmap-audit-frontend-tests.log`.
- PASS: `npm run typecheck --workspace=frontend`.
- PASS: build de producción con API/IdP locales explícitos; recompilado usando `VITE_API_URL=http://localhost:8787/api`. Evidencia `/tmp/travelmap-audit-frontend-build.log`.
- PASS: probe VM aislada de FE-03 usando únicamente respuesta y credencial sintéticas.
- PASS: inspección HTTP GET público Pages: 200, HSTS presente, CSP solo meta con inline permitido, sin X-Frame-Options. Tampoco se observaron Referrer-Policy ni Permissions-Policy HTTP en esa respuesta.
- PASS: E2E Chromium: **54 passed, 2 skipped**, 33.3 s. Cinco suites (`auth`, `auth-return-to`, `session-lifecycle`, `session-recovery`, `csp`) con API/IdP simulados: invitado, código falsificado, PKCE, logout, expiración, sesión en otra pestaña, retorno a URL, recuperación escritorio/teléfono y CSP real. Los dos casos omitidos requieren sesión real; `SKIP_REAL_AUTH=1` los excluye. Config temporal evita globalSetup real y usa Chromium cacheado mediante executablePath. No crea usuarios reales. Config estándar bloqueó inicialmente por admin-client no instalado y navegador esperado distinto. Evidencia `/tmp/travelmap-audit-auth-e2e-isolated.log`; configuración `/tmp/travelmap-audit-playwright.config.cjs`.
- Cobertura no medida en este subalcance. No se inspeccionaron secretos, contenidos de credenciales ni registros de Actions remotos. No se modificaron usuarios ni producción. CI/CD de backend Cloudflare sigue en repo y puede ser legado frente al backend local; conciliar con operación real.

## Fuentes primarias consultadas

- [RFC 10017: OAuth 2.0 for Browser-Based Applications](https://www.rfc-editor.org/rfc/rfc10017.html), arquitectura y amenazas browser.
- [RFC 9700: OAuth 2.0 Security BCP](https://www.rfc-editor.org/rfc/rfc9700.html), protección de flujos y tokens.
- [Keycloak JavaScript adapter](https://www.keycloak.org/securing-apps/javascript-adapter), memoria tokens, PKCE y navegadores con bloqueo de cookies.
- [MDN frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), limitación de meta CSP.
- [GitHub Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use), mínimos privilegios, workflow_run y cadena suministro.
