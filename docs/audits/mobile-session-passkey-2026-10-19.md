# Incidente móvil: sesión aparentemente perdida y registro redundante de passkey

Fecha: 2026-10-19, UTC. Destinatario: Claude, para analizar y mitigar. Alcance de esta entrega: investigación y reporte; sin cambios de aplicación, configuración, credenciales ni despliegues.

## Resultado

El usuario reportó un bucle al intentar ver sus viajes después de autenticarse desde el celular, primero «ayer por la noche» y nuevamente durante esta investigación. En la reproducción del 19 de octubre, Safari en iPhone completa autenticación y recibe `/api/users/me` y `/api/trips` con **200**. En cargas siguientes, el `check-sso` silencioso responde **`login_required`**, mientras las autorizaciones de página completa todavía consiguen códigos y tokens válidos. **No se observó un fallo de introspección ni un rechazo JWT del backend en esas solicitudes.**

La explicación principal, respaldada por código y secuencia de red, es la pérdida del estado de autenticación en memoria al navegar entre documentos, combinada con un iframe incapaz de recuperar SSO y una recuperación superior limitada a una vez por toda la sesión de pestaña. Falta inspeccionar el almacenamiento y navegación exactos del dispositivo para atribuir cada salto al marcador; no presentar esto como una causa raíz completamente demostrada en el navegador.

Segundo hallazgo: la campaña de passkeys para usuarios existentes redirige a registrar una passkey si falta una cookie local, sin consultar credenciales existentes ni reconocer que el usuario acaba de entrar con una passkey. El usuario reportó precisamente login con una passkey de iCloud seguido de una oferta de registrar otra en el iPhone. No se reprodujo ese segundo síntoma durante la ventana nueva; el código explica una ruta concreta compatible con el reporte.

## Evidencia y versiones

- Repositorio: `manudubo/PruebaMapJapan`. Checkout inicial `00c13a1`; tras `git fetch origin`, main remoto `a0d0e2f97d6508bf3ef926b581853abbd9783c05`. Los archivos de autenticación, campaña y pruebas citados no cambian entre ambos. El reporte se prepara sobre el main remoto.
- Contenedores backend, Keycloak, proxy y PostgreSQL: en ejecución y healthy al consultar. Se leyeron logs Docker de backend, Keycloak y proxy, inicialmente 36 horas y luego la ventana reciente de reproducción. No se reinició ningún servicio.
- El User-Agent de la reproducción identifica Safari en iPhone, iOS 18_7, Version/27.0.1. Esto identifica el agente que envió las solicitudes; no verifica por separado la versión real del sistema.
- HTML público de dashboard: `Last-Modified: Fri, 16 Oct 2026 21:35:07 GMT`. Se inspeccionaron los bundles publicados `assets/tripAdapter-C6aO7efp.js` y `assets/passkeyCampaign-D5FFgSRp.js`: contienen tanto el marcador permanente de recuperación como la campaña guiada solo por cookie. El bundle de autenticación lee y escribe el marcador, y no contiene `removeItem` para ese marcador. Esto vincula los hallazgos con la versión pública, aunque no prueba qué copia pudo servir el service worker del teléfono.
- La consulta de Actions mostró despliegue frontend exitoso con head SHA `a0d0e2f...`. El backend selfhost usa imagen local sin etiqueta de revisión: no se atribuye un SHA de aplicación a ese contenedor.
- Se excluyen tokens, códigos OAuth, state, cookies, identidades, IP y URLs de acciones con parámetros. Los cuerpos de las respuestas API no se capturaron: 200 confirma éxito HTTP/autorización, no contenido ni representación visual correcta.

### Reproducción observada en vivo

Todas las horas siguientes son UTC del 2026-10-19. `auth` y `token` son los endpoints OIDC del realm; `silent-check-sso.html` pertenece al frontend.

| Hora | Solicitud/resultado | Lectura |
| --- | --- | --- |
| 00:37:53.742 | `auth`, `prompt=none`, retorno a `silent-check-sso.html`: 302 con `error=login_required` | El iframe no recupera sesión. |
| 00:37:57.212–00:38:00.608 | Autorización interactiva a `dashboard.html`, authenticate 302, token 200 | Se completa login. |
| 00:38:00.961 / 00:38:01.316 | `/api/users/me` 200 / `/api/trips` 200 | Backend acepta el token y responde. |
| 00:38:03.036 | Iframe `prompt=none`: `login_required` | Vuelve a fallar la restauración silenciosa. |
| 00:38:07.165 / 00:38:07.905 | Autorización sin `prompt`, retorno a dashboard 302; token 200 | El contexto superior sigue pudiendo recuperar SSO. |
| 00:38:08.268 / 00:38:08.613 | Perfil 200 / viajes 200 | Sigue sin rechazo backend. |
| 00:38:10.803 | Iframe: `login_required` | Patrón repetido. |
| 00:38:27.454–00:38:28.832 | Autorización a dashboard 302, token 200, perfil 200, viajes 200 | Nuevo ciclo exitoso en servidor. |
| 00:38:30.213 | Iframe: `login_required` | El iframe vuelve a ver al usuario como anónimo. |
| 00:38:30.585–00:38:31.629 | **Página completa**, `prompt=none`, retorno a `profile.html` 302 sin error; token 200 y perfil 200 | Contraste directo: el SSO superior funciona inmediatamente después de fallar el iframe. |

En el resumen inicial, anterior a la reproducción, los logs estructurados registraron tres perfiles 200 y dos listas de viajes 200; no aparecieron 401/403 en las rutas API inspeccionadas. No hay evidencia suficiente para delimitar cuál fue el evento de «ayer por la noche» sin hora/zona local.

**Descartar pista falsa:** a las 00:38:00.776 Keycloak registró `LOGIN_ERROR cookie_not_found`; el proxy correlaciona el authenticate 400 de ese instante con un User-Agent de previsualización `facebookexternalhit/Facebot/Twitterbot`, no con Safari del iPhone. No atribuir ese error al usuario. Un `CUSTOM_REQUIRED_ACTION_ERROR cookie_not_found` histórico, del 18 de octubre a las 03:32:01, tampoco tiene atribución demostrada al incidente. Los avisos `Full scope allowed` deprecado no demuestran fallo de sesión.

## Qué valida cada parte

1. Cada documento inicializa `keycloak-js` con `check-sso` y `silentCheckSsoRedirectUri` (`frontend/src/auth/keycloak.ts:592`). Están deshabilitados `silentCheckSsoFallback` y `checkLoginIframe`. El frontend mantiene tokens en memoria, no en localStorage/sessionStorage.
2. Cada solicitud autenticada obtiene un bearer mediante `getToken()` (`keycloak.ts:879`), que renueva con `updateToken(30)` si el token está próximo a vencer. No implica introspección en cada visita.
3. El middleware backend (`backend/src/middleware/auth.ts:37`) llama a `verifyJwt()` (`backend/src/auth/keycloak.ts:247`). Verifica firma con claves públicas JWKS y claims de expiración, emisor, audiencia, tipo de token y authorized party. **No llama al endpoint de introspección.** Una consulta JWKS para obtener claves tampoco es introspección de la sesión.
4. Si una API da 401, `frontend/src/api/client.ts:147` intenta revalidación/refresh y un reintento, luego muestra aviso de sesión terminada, sin redirigir automáticamente a login. Ese camino no aparece en la reproducción observada.
5. Hay revalidación al restaurar desde bfcache (`pageshow.persisted`, forzada), volver visible y recuperar conexión (`keycloak.ts:540`), además de renovación al vencer el token. Esto comprueba la sesión mediante refresh cuando corresponde, no mediante introspección backend.

La documentación oficial confirma las limitaciones de `silent check-sso` y cookies de terceros, además del almacenamiento en memoria de tokens: [Keycloak JavaScript adapter](https://www.keycloak.org/securing-apps/javascript-adapter). La evidencia es compatible con restricciones de contexto/cookies de Safari; no demuestra por sí sola qué política concreta del dispositivo produjo la diferencia iframe/página superior.

## Hallazgo 1: recuperación que deja de funcionar entre páginas

Referencias: `keycloak.ts:146`, `:354`, `:394–419`, `:434`, `:663`; `docs/design/SESSION-MANAGEMENT.md`, estado B y G7.

- `travelmap.auth.recoveryAttempt` se guarda en sessionStorage antes del salto y se interpreta como «ya intentó» por su mera existencia. No vence ni se limpia al recuperar autenticación; permanece hasta cerrar la sesión de pestaña.
- `canRecoverSession()` bloquea nuevas recuperaciones si existe ese marcador. Es una defensa contra bucles pero también bloquea recuperaciones legítimas de documentos posteriores.
- En una aplicación multipágina, navegar dashboard → perfil → dashboard descarta tokens en memoria del documento anterior. Si el iframe continúa dando `login_required`, el documento siguiente necesita volver a recuperar el SSO superior.
- El propio diseño reconoce que, después del primer intento por pestaña, el visitante puede verse anónimo aunque exista sesión SSO. Por tanto, hay una limitación conocida en el diseño; no está demostrado que exista ya una corrección desplegada. El título histórico del commit #48 menciona recovery epoch, pero el código publicado sigue teniendo el marcador permanente: evaluar comportamiento real, no títulos de commits.
- Otra ruta para revisar: `finishLoginRedirect()` recibe `inPlace=true` solo para recuperación, y un login ordinario que conserva query/hash puede hacer una navegación completa de vuelta al mismo documento y perder otra vez los tokens. Ya existe una prueba que espera esa navegación. No se demostró que esta variante haya ocurrido en la reproducción.

### Mitigación propuesta para Claude

Diseñar el límite de recuperación alrededor de un intento pendiente y su resultado, distinguiendo callback repetido/fallido de una navegación legítima posterior a recuperación exitosa. No quitar simplemente el marcador: preservar la protección contra loops y conservar el comportamiento offline, logout explícito, storage bloqueado y callbacks OAuth fallidos. Evaluar restauración in-place de query/hash cuando el callback ya está en el documento correcto. Mantener tokens fuera del almacenamiento web.

Confirmar en dispositivo, sin extraer secretos: ruta y estado de auth antes/después de cada click, presencia/antigüedad del hint y del marcador, navegación completa frente a bfcache, versión de assets y control del service worker. No pedir al usuario cookies, códigos ni bearer tokens. No usar «desactivar protección de Safari» como resolución del producto.

## Hallazgo 2: oferta redundante de passkey tras usar iCloud

Referencias: `frontend/src/pages/dashboard.ts:499–504`; `frontend/src/modules/passkeyCampaign.ts:23–38`, `:155–164`; `frontend/src/auth/clientState.ts`.

Para una cuenta existente, el dashboard llama a `checkPasskeyCampaign()`. Solo verifica `PublicKeyCredential` y ausencia de `pnk_<userId>`; escribe esa cookie y llama a `keycloak.login({ action: 'webauthn-register-passwordless' })`. No consulta credenciales de la cuenta ni el método de login. La cookie indica que se intentó mostrar la campaña, no que el usuario carezca de passkey. Una passkey sincronizada en iCloud no implica que esa cookie exista en el navegador/origen actual.

El onboarding de cuentas nuevas tiene otro camino, con preferencias y consulta de credenciales; no asumir que esas protecciones cubren la campaña de cuentas existentes. Que no se repita la segunda vez es compatible con la cookie escrita antes de redirigir; falta verificar el estado del dispositivo para confirmarlo. Esta campaña también provoca navegación extra y podría interactuar con el primer hallazgo, aunque no se observó esa interacción en vivo.

Mitigación: reutilizar una elegibilidad común para ambas campañas; no ofrecer automáticamente otra credencial si ya existe una adecuada, y respetar preferencias/dismissal. Conservar la opción explícita de agregar otra passkey desde perfil. Si la consulta de credenciales falla o queda indeterminada, no tratar «desconocido» como «cero». Reconocer una cuenta con passkey no prueba que todos los dispositivos tengan esa credencial; definir la experiencia de manera explícita sin intentar identificar secretamente el proveedor iCloud.

## Por qué las pruebas actuales pueden quedar verdes

- `tests/e2e/auth.spec.ts:194–202` excluye el bloque de sesión real por `SKIP_REAL_AUTH` y también por `browserName === 'webkit'`. El comentario describe precisamente dashboard presentado como no autenticado al restaurar sesión.
- `tests/playwright.config.ts:13–20` ejecuta auth y recuperación en WebKit **desktop** con IdP/API simulados. El proyecto `mobile-webkit` (`:79–83`) incluye layout, touch, mapas y tres suites compartidas, sin este recorrido de sesión. Un viewport de 390px dentro de otro proyecto no equivale a Safari de iPhone real.
- `tests/e2e/real-stack-journeys.spec.ts:20` usa Chromium/CDP, aunque sí ejercita backend, Keycloak y PostgreSQL reales. No cubre la política de cookies de Safari.
- `tests/e2e/session-recovery.spec.ts:45–63` verifica una recuperación exitosa, recarga, y solo comprueba que no haya una segunda autorización. **No exige seguir autenticado ni conservar visibles los viajes después de la recarga.** La defensa contra loop puede pasar mientras se pierde la experiencia de sesión.
- `frontend/tests/auth-recovery.test.ts:154` organiza pruebas alrededor de «at most once per tab session, whatever happens». Esto protege la política actual; falta una aserción de continuidad autenticada entre documentos con SSO vivo e iframe ciego.
- `frontend/tests/dashboard-account-failure.test.ts:93` espera que una cuenta sana en dispositivo nuevo reciba la campaña. Falta distinguir cuenta sin passkey de cuenta que acaba de entrar con passkey y no tiene cookie local.
- `.github/workflows/keycloak-flow.yml:7–9` documenta que su resultado no bloquea despliegues; el deploy frontend en main sigue el workflow `CI`. Esto es una brecha adicional de gate; no demuestra que un fallo particular de ese workflow haya causado este incidente.

### Regresiones que deben fallar antes de corregir

1. SSO vivo + iframe siempre anónimo: login/recuperación → dashboard con viajes → perfil → dashboard → recarga. En cada paso exigir identidad autenticada, ausencia de CTA de login y respuesta/representación de viajes; no solo contar redirecciones.
2. Repetir tras una primera recuperación ya completada y tras login interactivo con marcador previo; con query/hash de retorno. Asegurar límite por intento para evitar loops sin bloquear posteriores documentos válidos.
3. Controles negativos: SSO realmente terminado, logout explícito, offline, storage bloqueado, error de callback y recuperación fallida. Exigir finalización acotada y sin redirecciones interminables.
4. Cuenta existente con passkey y cookie de campaña ausente: login con passkey → dashboard sin alta automática ni nuevo prompt WebAuthn. Cuenta sin passkeys: oferta explícita y preferencias respetadas; consulta fallida: no alta automática.
5. Ejecutar recorrido con contraseña en WebKit contra IdP/backend reales para no depender de CDP. Mantener pruebas de passkey real en dispositivo iOS como complemento, y aislar emulación de fallos de iframe en pruebas deterministas. No ocultar la ausencia de esta cobertura con skips genéricos de WebKit.
6. Definir qué checks deben bloquear despliegue y hacer que el flujo obligatorio realmente ejecute estas aserciones. Un check exitoso con casos excluidos no valida esos casos.

## Verificación de esta entrega

- **PASS:** `npm run typecheck --workspace=frontend` en el checkout inicial `00c13a1`.
- **PASS:** `npm run test:run --workspace=frontend` en ese checkout: **103 archivos, 2363 tests**, todos aprobados. Las rutas de autenticación/campaña citadas coinciden con main remoto. No se ejecutó la suite sobre dependencias reinstaladas del nuevo main; no atribuir esos resultados al árbol completo `a0d0e2f`.
- **No medido:** cobertura. Que estos tests pasen no demuestra continuidad de sesión en Safari: las brechas anteriores son parte del hallazgo.
- **No ejecutado:** E2E autenticado contra producción. No se accedió a credenciales del usuario.
- **No aplicable al cambio documental:** build, backend typecheck y lint de código de aplicación.
- **PASS:** revisión propia del diff documental, existencia de archivos citados y `git diff --cached --check`; búsqueda de JWT, asignaciones de tokens/secrets e IPv4 sin coincidencias. Sin revisión independiente por otro agente.

La reproducción del usuario es evidencia observada en servidor, no una reproducción automatizada propia ni una confirmación visual del DOM. La mitigación debe empezar por una prueba roja de continuidad y por verificar el marcador en el dispositivo; esta entrega no declara el bug corregido.
