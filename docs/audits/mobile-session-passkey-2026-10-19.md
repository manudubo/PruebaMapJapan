# Incidente móvil: sesión aparentemente perdida y registro redundante de passkey

Fecha: 2026-10-19, UTC. Destinatario: Claude, para analizar y mitigar. Investigación ampliada tras el pedido de profundizar: logs de proxy, backend, Keycloak y PostgreSQL; código y assets publicados; reproducción local del frontend compilado con controles causales. Se agregan pruebas diagnósticas opt-in y evidencia; sin cambios de aplicación, configuración productiva, credenciales ni despliegues.

## Resultado

El usuario reportó un bucle al intentar ver sus viajes después de autenticarse desde el celular, primero «ayer por la noche» y nuevamente durante esta investigación. En la reproducción del 19 de octubre, Safari en iPhone completa autenticación y recibe `/api/users/me` y `/api/trips` con **200**. En cargas siguientes, el `check-sso` silencioso responde **`login_required`**, mientras las autorizaciones de página completa todavía consiguen códigos y tokens válidos. **No se observó un fallo de introspección ni un rechazo JWT del backend en esas solicitudes.**

**Causa funcional reproducida:** la app multipágina conserva tokens solo en la memoria de cada documento, pero su flujo de retorno de login navega del callback a otro documento protegido. Allí el iframe no ve la cookie SSO y el frontend vuelve a considerarse anónimo. El detalle de viaje queda pidiendo login; el editor dispara otro login automáticamente y genera un bucle real. Separadamente, incluso en dashboard/perfil, el marcador de recuperación permanente por pestaña bloquea recuperaciones legítimas posteriores. Ambos defectos se reprodujeron; borrar solo el marcador recupera dashboard, pero no resuelve el diseño del retorno a viaje/editor.

**Passkey redundante:** la campaña para usuarios existentes redirige a registrar una passkey si falta una cookie local, sin consultar credenciales existentes ni reconocer el login previo con passkey. La prueba local reproduce la redirección y cero consultas de credenciales; además, los logs históricos del iPhone muestran la acción `webauthn-register-passwordless` y un retorno con `kc_action_status=success`. No se inspeccionaron las credenciales reales ni se recreó iCloud Keychain: el método del primer login procede del relato del usuario.

La condición de producción que activa estos defectos está observada: requests `Sec-Fetch-Dest: iframe`, `Sec-Fetch-Site: cross-site` **sin Cookie**, frente a navegación `document` **con Cookie** que recupera SSO. No hace falta suponer una sesión vencida. La reconstrucción exacta de cada click del teléfono sigue limitada por no disponer de su consola ni almacenamiento, pero los fallos funcionales del código dejaron de ser solo hipótesis.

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
4. Si una API da 401, `frontend/src/api/client.ts:147` intenta revalidación/refresh y un reintento, luego muestra aviso de sesión terminada, sin redirigir automáticamente a login. Ese camino no aparece en la reproducción observada. **Esto no significa que ninguna página redirija sola:** `trip-edit.ts:56–64` sí llama a login automáticamente cuando la inicialización responde anónimo.
5. Hay revalidación al restaurar desde bfcache (`pageshow.persisted`, forzada), volver visible y recuperar conexión (`keycloak.ts:540`), además de renovación al vencer el token. Esto comprueba la sesión mediante refresh cuando corresponde, no mediante introspección backend.

La documentación oficial confirma las limitaciones de `silent check-sso` y cookies de terceros, además del almacenamiento en memoria de tokens: [Keycloak JavaScript adapter](https://www.keycloak.org/securing-apps/javascript-adapter). La evidencia es compatible con restricciones de contexto/cookies de Safari; no demuestra por sí sola qué política concreta del dispositivo produjo la diferencia iframe/página superior.

## Hallazgo 1: recuperación que deja de funcionar entre páginas

Referencias: `keycloak.ts:146`, `:354`, `:394–419`, `:434`, `:663`; `docs/design/SESSION-MANAGEMENT.md`, estado B y G7.

- `travelmap.auth.recoveryAttempt` se guarda en sessionStorage antes del salto y se interpreta como «ya intentó» por su mera existencia. No vence ni se limpia al recuperar autenticación; permanece hasta cerrar la sesión de pestaña.
- `canRecoverSession()` bloquea nuevas recuperaciones si existe ese marcador. Es una defensa contra bucles pero también bloquea recuperaciones legítimas de documentos posteriores.
- En una aplicación multipágina, navegar dashboard → perfil → dashboard descarta tokens en memoria del documento anterior. Si el iframe continúa dando `login_required`, el documento siguiente necesita volver a recuperar el SSO superior.
- El propio diseño reconoce que, después del primer intento por pestaña, el visitante puede verse anónimo aunque exista sesión SSO. Por tanto, hay una limitación conocida en el diseño; no está demostrado que exista ya una corrección desplegada. El título histórico del commit #48 menciona recovery epoch, pero el código publicado sigue teniendo el marcador permanente: evaluar comportamiento real, no títulos de commits.
- Otra ruta para revisar: `finishLoginRedirect()` recibe `inPlace=true` solo para recuperación, y un login ordinario que conserva query/hash puede hacer una navegación completa de vuelta al mismo documento y perder otra vez los tokens. Ya existe una prueba que espera esa navegación. No se demostró que esta variante haya ocurrido en la reproducción.

### Defecto adicional confirmado: retorno de login a documentos protegidos

Referencias: `keycloak.ts:232`, `:295–315`, `:354–366`, `:412–419`, `:673–676`; `frontend/src/pages/tripDetail.ts:1020–1036`; `frontend/src/pages/trip-edit.ts:43–64`.

`LOGIN_REDIRECT_PAGES` solo contiene dashboard, perfil e index. Por ello, login desde `trip.html?tripId=1` o `trip-edit.html?tripId=1` obtiene un callback en dashboard. `finishLoginRedirect()` consume el retorno y hace navegación completa al viaje/editor. El callback sí tuvo tokens válidos; el nuevo documento ya no los tiene. Como viaje/editor no están en la lista de páginas registradas, `canRecoverSession()` tampoco permite su recuperación superior, **aunque no haya marcador de intento previo**. Es un fallo distinto del límite por pestaña.

Secuencia local confirmada, sin SW, sin errores JavaScript y con SSO siempre vivo:

```text
trip-edit.html?tripId=1
  → iframe: login_required
  → anonymous() llama login()
  → Keycloak devuelve código al dashboard
  → intercambio de código: token 200
  → finishLoginRedirect navega a trip-edit.html?tripId=1
  → se pierde el estado en memoria del documento anterior
  → iframe: login_required
  → anonymous() llama login() otra vez
```

La prueba deja completar tres vueltas y corta la cuarta autorización para no mantener un bucle de pruebas. Nunca aparece `#te-workspace` y nunca se pide `/trips/1`. Para detalle de viaje no hay login automático: tras un intercambio de tokens 200, vuelve `#trip-login-btn`, generando un bucle de intentos manuales. Con iframe que sí ve SSO, ambos documentos cargan el viaje y editor normalmente: el control valida fixtures y selectores.

Esto también explica por qué a veces los logs muestran token 200 y luego otra inicialización/iframe, sin lectura de viaje: el backend nunca recibe la solicitud protegida que el usuario pretendía realizar. No atribuir toda la secuencia histórica al editor sin conocer la URL del teléfono; tanto el detalle como el editor reproducen variantes.

### Mitigación propuesta para Claude

Resolver **dos contratos separados**: (1) el documento protegido final debe poseer la sesión tras el retorno, sin depender de cookies de terceros; (2) una recuperación exitosa no debe prohibir futuras recuperaciones legítimas. Una opción a evaluar es registrar callbacks exactos para los documentos protegidos y restaurar query/hash mediante history en el mismo documento, junto con recuperación superior acotada por intento y resultado. Registrar las páginas por sí solo no basta si después se recarga para restituir el query; limpiar solo el marcador tampoco habilita viaje/editor no registrados. Otra arquitectura (navegación SPA o sesión BFF) requiere una decisión explícita, no un parche incidental.

No quitar simplemente el marcador: preservar la protección contra loops y conservar el comportamiento offline, logout explícito, storage bloqueado y callbacks OAuth fallidos. No agregar wildcards de redirect URI ni guardar tokens en localStorage/sessionStorage. El editor debe además acotar y representar un fallo de restauración en vez de iniciar logins sin límite. Actualizar la afirmación de diseño «Nothing redirects by itself», que hoy no describe el editor.

Confirmar en dispositivo, sin extraer secretos: ruta y estado de auth antes/después de cada click, presencia/antigüedad del hint y del marcador, navegación completa frente a bfcache, versión de assets y control del service worker. No pedir al usuario cookies, códigos ni bearer tokens. No usar «desactivar protección de Safari» como resolución del producto.

## Hallazgo 2: oferta redundante de passkey tras usar iCloud

Referencias: `frontend/src/pages/dashboard.ts:499–504`; `frontend/src/modules/passkeyCampaign.ts:23–38`, `:155–164`; `frontend/src/auth/clientState.ts`.

Para una cuenta existente, el dashboard llama a `checkPasskeyCampaign()`. Solo verifica `PublicKeyCredential` y ausencia de `pnk_<userId>`; escribe esa cookie y llama a `keycloak.login({ action: 'webauthn-register-passwordless' })`. No consulta credenciales de la cuenta ni el método de login. La cookie indica que se intentó mostrar la campaña, no que el usuario carezca de passkey. Una passkey sincronizada en iCloud no implica que esa cookie exista en el navegador/origen actual.

El onboarding de cuentas nuevas tiene otro camino, con preferencias y consulta de credenciales; no asumir que esas protecciones cubren la campaña de cuentas existentes. Que no se repita la segunda vez es compatible con la cookie escrita antes de redirigir; falta verificar el estado del dispositivo para confirmarlo. Los logs del 18 de octubre muestran perfil 200 a las 03:31:55.100, la solicitud de alta a las 03:31:55.488, pantalla required-action 200 a las 03:31:55.906 y retorno `success` a las 03:32:00.755. No es solo un posible redirect inferido del código. Esta campaña agrega navegación y puede agravar el primer problema, aunque no se demuestra que cause cada vuelta del bucle.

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

## Reproducción local y evidencia causal

Se reutilizaron `mockSessionIdp` y `mockApi`, los fixtures contractuales existentes del repo, sin agregar dependencias. Se compiló el frontend de main remoto `a0d0e2f` con API/IdP locales, y se navegó con Chromium de Playwright 1.60.0 y descriptor iPhone 13. Los mocks reproducen **la condición observada** (SSO vivo visible en página completa, invisible al iframe); no prueban por sí solos la implementación de Safari ni ejecutan Keycloak/PostgreSQL locales. Esas capas se contrastan con logs productivos.

Resultados finales: **3 controles PASS y 4 aserciones de comportamiento FAIL**, sin skips. El exit code 1 es esperado y conserva las regresiones reproducibles; no se presenta como una suite aprobada.

| Caso | Evidencia |
| --- | --- |
| Control dashboard con iframe que ve SSO | Recarga conserva viajes, CTA login oculto, cero autorizaciones superiores. |
| Dashboard con iframe ciego | Primera recuperación muestra viajes; recarga muestra login. Hint y marcador siguen presentes; SSO sigue vivo. Las lecturas de viajes permanecen en 1: no hay un rechazo backend, falta la nueva solicitud. |
| Intervención causal | Borrar **solo** `travelmap.auth.recoveryAttempt` en el navegador de pruebas y recargar vuelve a mostrar viajes con la misma sesión. No se modifica código ni se propone como fix sin protección. |
| Passkey en cuenta existente sin cookie | Se emite `kc_action=webauthn-register-passwordless`; se registran **0** consultas al endpoint de credenciales, preparado para responder con una passkey existente. No usa una passkey real de iCloud. |
| Editor con iframe ciego | Tres vueltas completas; cuarta autorización cortada por el probe. SSO vivo, workspace nunca visible, sin lectura de `/trips/1`. |
| Detalle privado con iframe ciego | Un intercambio token 200; regreso al mismo viaje **con botón login visible**, sin lectura de `/trips/1`. |
| Control detalle/editor con iframe que ve SSO | Ambos cargan, dos lecturas `/trips/1`, ninguna autorización superior. |

En los siete casos: **0 excepciones JS no capturadas y 0 errores de consola**. Los cuatro fallos se reproducen con service workers bloqueados, por lo que un SW viejo **no es necesario** para causarlos. El SW usa network-first en HTML, no almacena respuestas cross-origin como `basic`, y omite requests con Authorization. Esto no verifica qué versión tenía almacenada el teléfono ni garantiza ausencia de otros bugs de caché.

Se intentó instalar WebKit para repetir en el motor de Safari; el runner respondió `Playwright does not support webkit on ubuntu26.04-x64`. **WebKit local no ejecutado.** No se alteraron la versión del SO ni las librerías del host para forzarlo. La reproducción de Safari observada sigue siendo la del usuario, correlacionada con sus requests; el navegador automatizado local fue Chromium.

Artefactos:

- [Datos sanitizados de servidor y resultados locales](mobile-session-2026-10-19-evidence.json).
- [Captura del dashboard pidiendo login tras recuperación y recarga](mobile-session-2026-10-19-dashboard.png), solo datos sintéticos.
- [Pruebas opt-in](../../tests/probes/mobile-session-2026-10-19.spec.ts) y [configuración](../../tests/incident.playwright.config.ts), fuera de `testDir: e2e` de la suite habitual. Cuatro pruebas deben fallar hasta que se corrija el producto; no ocultarlas con `test.fail` ni skips.

Para reproducir en un checkout con dependencias raíz y `tests` instaladas:

```sh
VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 VITE_KEYCLOAK_REALM=japan-trip VITE_KEYCLOAK_CLIENT_ID=japan-trip-frontend npm run build:frontend
npm run preview --workspace=frontend -- --host 127.0.0.1 --port 5173
# En otra terminal, desde la raíz:
cd tests
./node_modules/.bin/playwright test --config=incident.playwright.config.ts
```

Requiere Chromium instalado para esa versión de Playwright. No iniciar servicios ni usar cuentas productivas: API y OIDC son interceptados por fixtures. Los primeros intentos de prueba no llegaron al producto por doble resolución de Playwright y bloqueo de procesos del sandbox; se corrigió la ubicación del probe y se ejecutó con permiso. Esos fallos de entorno no se cuentan como RED. La evidencia RED es la ejecución final de siete casos con tres controles verdes.

## Revisión ampliada de logs y límites de observabilidad

Se consultaron hasta 72 horas y se delimitó además una ventana exacta desde el 18 de octubre a las 00:00 UTC hasta el 19 a las 00:48:30 UTC. Se ordenaron registros por timestamp: `docker logs` separa stdout/stderr y concatenarlos no conserva orden cronológico.

- **Backend:** en esa ventana exacta, 7 perfiles y 5 listas de viajes, todos 200; ningún warning/error, rechazo JWT ni 401/403. En la ventana mayor hay 422 por fechas superpuestas y rechazo de política al cambiar contraseña, del 16 de octubre: ajenos temporalmente a esta reproducción. Los logs de request permiten verificar ruta/status/duración, no inspeccionar la UI ni el contenido del viaje recibido.
- **Proxy:** confirma cookies ausentes en iframe y presentes, redactadas, en navegación superior. CORS de token/perfil/viajes permite el origen público del frontend. Los dos `cookie_not_found` correlacionados pertenecen a bots de previsualización, incluido el histórico de required-action. Otros 404 de raíz/scans no son errores de la ruta de viajes.
- **Keycloak:** advertencias de `Full scope allowed` deprecado y eventos de cookie anteriores; sin `invalid_grant`/error de refresh en los registros consultados. Los logs no son un registro de auditoría completo de todos los logins exitosos: para éxitos se usa la evidencia HTTP del proxy. No se consultó administración ni se extrajeron credenciales.
- **PostgreSQL:** sin ERROR/FATAL/PANIC/deadlock/timeout en la ventana exacta. Los errores de solapamiento del 16 corresponden a los 422 anteriores. No se volcaron tablas ni queries de usuarios.
- **Runtime:** los cuatro contenedores healthy, restart count 0 y OOMKilled false. Logging `json-file`, rotación 3 archivos de 10 MB. Esto limita cuánto historial puede existir; no se afirma cobertura histórica ilimitada.
- **Frontend:** no hay telemetría persistida disponible de la consola Safari del usuario. El HTML se sirve en GitHub Pages, fuera del proxy selfhost, y las políticas de referrer ocultan la ruta completa del documento origen. La consola local fue instrumentada y los assets públicos se contrastaron con el código. Por eso no se puede reconstruir el click exacto original solo a partir del servidor.

## Integración estándar con Keycloak y alternativas de arquitectura

TravelMap **ya usa el adaptador oficial `keycloak-js`**: import directo en `frontend/src/auth/keycloak.ts:1`, dependencia `^26.0.0` en `frontend/package.json` y versión resuelta **26.2.4** en el lockfile inspeccionado. El módulo propio tiene 968 líneas; esa cifra incluye configuración, utilidades y comentarios, no solo código que deba eliminarse. La implementación estándar realiza el intercambio OIDC/PKCE; los defectos reproducidos están en cómo la aplicación organiza recuperación, navegación y campañas alrededor del adaptador.

Keycloak documenta tanto su adaptador JavaScript como la posibilidad de usar bibliotecas OIDC del ecosistema. No es necesario implementar OAuth/OIDC a mano ni migrar a un framework específico para integrarlo.

| Modelo | Integración disponible | Continuidad de sesión y limitaciones |
| --- | --- | --- |
| SPA con navegación interna | `keycloak-js`; alternativamente `oidc-client-ts`, con integraciones como `react-oidc-context` si se usa React | Una instancia de autenticación permanece viva durante navegación interna. Recargas, nuevas pestañas y restricciones de cookies siguen requiriendo un diseño explícito. Cambiar de cliente OIDC no elimina las políticas del navegador. |
| Sesión administrada por backend / BFF | Biblioteca OIDC de servidor como `openid-client`, más almacenamiento y middleware de sesión; o integración de autenticación de un framework compatible | El servidor mantiene tokens y el navegador una cookie de sesión `HttpOnly` y `Secure`. La navegación entre documentos no destruye la sesión. Deben resolverse expiración, renovación, logout y protección CSRF; `openid-client` no implementa por sí solo todo el BFF. |
| Framework con integración de autenticación | Por ejemplo Auth.js, que incluye proveedor Keycloak y varias integraciones de framework | Reduce código de callbacks y sesión dentro del modelo del framework. No es un reemplazo directo, ya validado, para la actual combinación Vite multipágina + Hono. Elegir un framework por sí solo no corrige el contrato de navegación. |

**Recomendación de evaluación para TravelMap, no decisión aprobada:** priorizar un BFF que sirva frontend y endpoints de sesión bajo el mismo origen, reutilizando una biblioteca OIDC estándar. Así la sesión entre páginas no depende de restaurar tokens mediante un iframe de terceros. El frontend actual se aloja en GitHub Pages: unificar el origen exige mover su entrega o incorporar un proxy que sirva frontend y backend juntos. No basta con agregar una cookie en el backend cross-site actual, ni se presupone que sea necesario poner también Keycloak bajo ese origen: el login puede seguir usando redirecciones superiores al IdP.

Si conservar el alojamiento estático es un requisito, evaluar una SPA para la parte autenticada, con una instancia de `keycloak-js` y menos lógica propia. También se puede corregir el flujo multipágina actual, pero debe demostrar continuidad tras recargas y cambios de documento; no presentar otro wrapper de autenticación como solución automática.

Antes de elegir: comparar esfuerzo y operación de BFF, SPA y corrección multipágina; conservar requisitos de PWA/offline, logout entre pestañas, callbacks exactos y pruebas móviles. Separar la mitigación de los defectos comprobados de una migración mayor. Registrar una decisión de arquitectura cuando se elija una opción; este reporte **no autoriza ni implementa esa migración**. La campaña redundante de passkeys necesita corregir su elegibilidad con cualquiera de las arquitecturas.

Fuentes primarias consultadas durante la investigación:

- [Keycloak: adaptador JavaScript y restricciones de navegadores](https://www.keycloak.org/securing-apps/javascript-adapter).
- [Keycloak: integración mediante soporte OIDC del ecosistema y adaptadores](https://www.keycloak.org/securing-apps/overview).
- [oidc-client-ts: API y gestión de usuario](https://authts.github.io/oidc-client-ts/modules.html) y [react-oidc-context](https://github.com/authts/react-oidc-context).
- [openid-client: cliente OAuth/OIDC](https://github.com/panva/openid-client).
- [Auth.js: integraciones de framework](https://authjs.dev/getting-started) y [proveedores, incluido Keycloak](https://authjs.dev/getting-started/authentication/oauth).
- [OAuth: aplicaciones de navegador y patrón BFF](https://oauth.net/2/browser-based-apps/).

## Verificación de esta entrega

- **PASS:** `npm run typecheck --workspace=frontend` en el checkout inicial `00c13a1`.
- **PASS:** `npm run test:run --workspace=frontend` en ese checkout: **103 archivos, 2363 tests**, todos aprobados. Las rutas de autenticación/campaña citadas coinciden con main remoto. No se ejecutó la suite sobre dependencias reinstaladas del nuevo main; no atribuir esos resultados al árbol completo `a0d0e2f`.
- **No medido:** cobertura. Que estos tests pasen no demuestra continuidad de sesión en Safari: las brechas anteriores son parte del hallazgo.
- **PASS nuevo:** build del frontend de main remoto para la reproducción local, con dependencias existentes reutilizadas (sin afirmar una instalación limpia).
- **PASS nuevo:** typecheck estricto de los dos archivos nuevos de pruebas/configuración y sus fixtures importados (`tsc --noEmit --strict --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --resolveJsonModule --skipLibCheck tests/incident.playwright.config.ts tests/probes/mobile-session-2026-10-19.spec.ts`).
- **RED confirmado:** cuatro pruebas de comportamiento sobre el frontend compilado; tres controles PASS, cero skips y cero errores JS/consola. No hay GREEN de una mitigación: debe realizarlo Claude.
- **No ejecutado:** E2E con credenciales productivas, WebKit local o cobertura. No se accedió a credenciales del usuario.
- **No aplicable sin cambios de aplicación:** backend build/typecheck y lint de código de producción.
- **PASS:** revisión propia del diff documental y pruebas, existencia de archivos/links citados y `git diff --cached --check`; sin JWT ni asignaciones de tokens/secrets. La única IPv4 en el documento es el loopback de las instrucciones locales; no hay IP de usuarios o producción. Sin revisión independiente por otro agente.

La reproducción del usuario está observada en servidor; adicionalmente hay reproducción automatizada propia y captura visual de los defectos locales. La atribución de cada click concreto de Safari sigue limitada, pero el contrato de retorno, el marcador y la campaña defectuosos están comprobados. La mitigación debe hacer pasar las cuatro aserciones RED y preservar controles de logout/offline/loop; esta entrega no declara el bug corregido.
