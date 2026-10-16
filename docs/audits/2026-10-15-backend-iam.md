# Auditoría IAM backend — 2026-10-15

Evidencia posterior: [pruebas con Postgres real](2026-10-15-concurrency-fault-validation.md) reprodujeron cambio de correo/OTP y reversión por token antiguo. [Recuperación con IdP real](2026-10-16-real-identity-validation.md) comprobó autorización residual en la rama no verificada. No sustituye la prueba pendiente de la rama de cuenta ya verificada descrita en IAM-B02.

Alcance: revisión de autenticación JWT, aprovisionamiento, autorización por propietario, OTP, recuperación y cambio de contraseña. Aplicada la guía instalada `ecc:security-review`. No se modificó código de producto ni se escribieron datos de producción. La suite completa se centraliza en el agente principal; los resultados de esa ejecución deben consultarse en el informe general.

## Hallazgos

### IAM-B01 — Alta: la verificación del correo se conserva al cambiar la dirección

Evidencia: `backend/src/db/queries/users.ts:196` actualiza `email` sin borrar `email_verified_at`; `backend/src/middleware/verified-email.ts:19` acepta cualquier timestamp previo aunque el token indique `email_verified=false`. `backend/src/middleware/user.ts:28` transmite la dirección nueva sin versión de verificación.

Escenario: una cuenta verificó A, cambia en Keycloak a B todavía no verificada y presenta el token nuevo. El backend actualiza el correo a B y sigue aceptando la prueba de A. Esto permite eludir la verificación de B y enviar OTP de login/cambio de contraseña a B como dirección supuestamente verificada. No implica por sí solo toma de cuenta de otro usuario.

Reproducción ejecutada: `/tmp/travelmap-iam-audit-probe.ts`, usando las funciones reales `upsertUser` e `isEmailVerified` y DB simulada. Resultado: correo actualizado a B, timestamp antiguo conservado y `isEmailVerified(false, timestamp)=true`. **REPRODUCIDO**.

Recomendación: asociar la prueba a una dirección normalizada concreta; invalidar timestamp y OTP pendientes cuando cambia la dirección. Resolver una única autoridad para este atributo y no combinar estados discordantes de IdP y aplicación con un OR permanente.

### IAM-B02 — Alta: recuperación de cuenta verificada no solicita terminar sesiones

Evidencia: `backend/src/routes/recovery.ts:192` pasa `purgeOtherCredentials` según timestamp local; `backend/src/auth/keycloak-admin.ts:316` solo llama a logout dentro de `purgeOtherCredentials && user.emailVerified !== true`. Para usuarios previamente verificados se resetea la contraseña y no se solicita cerrar sesiones.

Escenario: el propietario recupera una cuenta comprometida, pero una sesión anterior del atacante puede seguir operativa. El comportamiento exacto adicional que pueda aplicar Keycloak al resetear contraseña debe comprobarse en integración; el código de aplicación no garantiza el cierre ni lo comprueba. Incluso cuando se termina una sesión en Keycloak, el verificador JWT local no consulta ese estado y puede aceptar access tokens vigentes hasta `exp`.

Reproducción ejecutada con `resetKeycloakPassword` real y `fetch` simulado: se observaron exactamente token de servicio, búsqueda de usuario y reset-password; ninguna llamada a logout/sessions. **REPRODUCIDO el comportamiento de aplicación; pendiente validar el efecto de Keycloak real**.

Recomendación: en recuperación, revocar explícitamente sesiones y refresh tokens de todas las sesiones; registrar y gestionar fallos. Documentar ventana residual de access tokens y reducirla con TTL corto, introspección selectiva o control de revocación por sujeto/sesión cuando el riesgo lo requiera. No presentar éxito de remediación de compromiso si la revocación quedó fallida.

### IAM-B03 — Media: OTP ligado al usuario y propósito, sin dirección ni sesión ni transacción

Evidencia: `backend/src/auth/otp-core.ts:84` busca por `userId/purpose`; `backend/src/db/queries/otp.ts:21` no vincula el código al correo al que se envió. `backend/src/routes/auth.ts:149` marca el usuario como verificado tras validar un código del usuario. Cambio de contraseña conserva la misma dependencia (`backend/src/routes/password-change.ts:114`).

Escenario: solicitar verificación con correo A, cambiar el correo a B y confirmar con el código recibido en A antes de caducar. El código puede marcar como verificada B. Requiere que el flujo del IdP permita el cambio en esa ventana; no se ejecutó contra producción. Un OTP obtenido en una sesión también sirve en otra sesión del mismo sujeto.

Recomendación: challenge con identificador aleatorio, propósito, sujeto, dirección normalizada, expiración y vínculo de transacción/sesión cuando corresponda. Invalidarlo tras cambios de identidad. Añadir pruebas de dirección cambiada, sesiones cruzadas y cambio de propósito.

### IAM-B04 — Media: el «login OTP» no constituye step-up del servidor

Evidencia: `backend/src/routes/auth.ts:74` consume el código y devuelve éxito sin crear contexto de autenticación adicional; `backend/src/routes/trips.ts:54` únicamente exige JWT y correo verificado. No hay comprobación backend de `acr`, `amr`, `auth_time` ni prueba de OTP para acceder a los viajes.

Consecuencia: el cliente puede llamar directamente a la API con un access token sin completar ese OTP. Puede ser funcionalidad deliberada, pero no debe contarse como segundo factor, nivel de garantía ni step-up de autorización. Confirmar el objetivo de producto antes de convertirlo en requisito obligatorio.

Recomendación: aplicar step-up en Keycloak con flujos/ACR y requisitos por operación, y exigir en backend el contexto y frescura necesarios. Si el OTP es una demostración o notificación, explicitarlo en UI y documentación.

### IAM-B05 — Baja: detalles de validación JWT y mantenimiento

`backend/src/auth/keycloak.ts:289` usa `exp < now`; RFC 7519 exige que la hora actual sea anterior a `exp`, por lo que en igualdad acepta un token durante el segundo límite. Además, el parser accede a `payload.exp` antes de comprobar objeto/null; se rechaza por el catch del middleware pero con error interno menos específico. No se observó bypass criptográfico.

Recomendación: usar `now >= exp`, validar estructura antes de leer claims y valorar una librería JOSE mantenida para reducir superficie de implementación propia. Conservar todas las restricciones actuales de tipo, emisor, audiencia y parte autorizada. Prueba futura: reloj congelado en igualdad exacta, JSON null/primitivos y JOSE malformado.

## Controles bien planteados

- Verificación RS256 con Web Crypto y restricciones `iss`, `aud`, `azp`, `typ=Bearer`, `sub`, `exp/nbf`; rechazo explícito de ID tokens. Evidencia: `backend/src/auth/keycloak.ts:285` y `:312`.
- Caché JWKS con cooldown de refresco forzado y peticiones concurrentes agrupadas, que reduce amplificación DoS. Evidencia: `backend/src/auth/keycloak.ts:42`.
- Sujeto de Keycloak como vínculo de cuenta; no se fusionan automáticamente usuarios por correo. Evidencia: `backend/src/db/queries/users.ts:129`.
- Autorización de recursos anidados mediante cadena padre/hijo y propietario en la consulta, devolviendo 404 uniforme a recursos ajenos. Evidencia: `backend/src/db/queries/ownership.ts:39`.
- OTP con CSPRNG, HMAC, intentos limitados y reserva/consumo atómico; emisión serializada por usuario. Evidencia: `backend/src/auth/otp-core.ts:24`, `:77`, `backend/src/db/queries/otp.ts:63` y `:100`.
- Recuperación con respuesta genérica y trabajo señuelo para cuentas inexistentes; controles por IP, correo y bucket global. Evidencia: `backend/src/routes/recovery.ts:99` y `:166`.
- Cambio de contraseña por `sub` y OTP; termina otras sesiones como mejor esfuerzo cuando hay `sid`. Riesgo residual: fallos de revocación no cambian el éxito de la operación (`backend/src/auth/keycloak-admin.ts:251`).
- Rate limit global antes de JWT/DB y límite de body de 1 MiB. Evidencia: `backend/src/index.ts:27` y `:34`.

## Verificación y límites

Se ejecutaron dos reproducciones aisladas del código real con DB/fetch simulados mediante `./node_modules/.bin/tsx /tmp/travelmap-iam-audit-probe.ts`; ambas confirmaron los comportamientos descritos. El primer intento quedó bloqueado por socket IPC del sandbox (`EPERM`); la repetición con permiso fue exitosa. No hubo tráfico de red ni creación de cuentas en estas reproducciones.

Se solicitaron al agente principal las suites adversariales `auth-jwt`, `idor`, `email-verification`, `recovery`, `password-change` y `otp`, que utilizan Postgres efímero por ejecución. Este documento no atribuye resultados que no haya ejecutado este agente. Cobertura no medida por este agente. No se afirma certificación OWASP/NIST ni ausencia completa de vulnerabilidades.

Pruebas de integración prioritarias pendientes: A→B durante OTP; recuperación con sesión atacante activa y refresh token; recuperación y posterior reutilización del JWT anterior; revocación fallida; bloqueo/deshabilitación de usuario y JWT todavía vigente; conflicto de correos entre sujetos; MFA/ACR exigido por servidor; enlace público revocado y exposición mínima de datos.
