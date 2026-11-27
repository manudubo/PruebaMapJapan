# Fallos intermitentes del job `idp-flow` (stack real)

Nota de análisis, 2026-11-26. El job `idp-flow` (Keycloak + backend + Postgres + frontend compilado, un solo runner
self-hosted, `--workers=1`) falló una vez en cada uno de tres PR distintos y pasó en el único reintento permitido, con
un costo de 1,5 h por ciclo. Esta nota deja el análisis, qué se cambió, qué sigue siendo riesgo y cómo diagnosticar el
próximo fallo. **Nada de esto se pudo reproducir ni probar aquí** (no hay docker ni Keycloak en el entorno de trabajo):
las causas 1 y 2 son la lectura más probable de la evidencia, no una prueba; la causa 3 tiene una medición local.

## Los tres fallos

| # | PR / run / job | Prueba | Síntoma |
|---|---|---|---|
| 1 | #191, run 44647569942, job 135994221093 | `registration-verify-edge.spec.ts:144` (double submit) | `expect(health?.ok(), 'backend at ...').toBe(true)` recibió `undefined` |
| 2 | #196, run 45873266233, job 140103764322 | `real-stack-sessions.spec.ts:254` (test 4, SSO idle) | en `signUpVerified`, `#dashboard-greeting` siguió en `My Trips` los 20 s |
| 3 | #197, run 45898408222, job 140178066875 | `real-stack-journeys.spec.ts:592` (test 4b) | `apiCalls.length <= 8` recibió 10 |

## 1. Sonda de salud: `undefined`

**Evidencia.** La precondición (`beforeEach`) de este spec hacía un `request.get(..., { timeout: 5000 }).catch(() => null)`
suelto. `undefined` quiere decir que el `get` lanzó (timeout o conexión) y el error se tiró. El log del backend (cola del
job) no tiene ninguna petición `/api/health` entre las 02:32:52 y las 02:33:36, es decir, la sonda de esta prueba nunca
llegó al backend; las 152 pruebas restantes pasaron y el backend contestó `/api/health` 200 con `duration_ms` 0 a 1 antes
y después. Esa ventana silenciosa es compatible con un atasco transitorio del bucle local del runner (el host Docker lo
comparten varios runners), no con una caída del backend.

**Causa.** Infraestructura (atasco de unos segundos) más una sonda sin tolerancia: el repositorio ya tenía
`tests/e2e/fixtures/probe.ts` (3 intentos de 5 s) creada para el mismo síntoma, pero la usaban solo tres specs; este y
otros ocho seguían con la sonda de un solo tiro.

**Cambio.** Todas las precondiciones del job usan `probe()`; el mensaje del `expect` ahora lleva `probeReport(url)`: por
intento, el estado HTTP o el error, y cuánto tardó (`#1 timeout 5000ms exceeded after 5003 ms; #2 ...`). Una conexión
rechazada (`ECONNREFUSED`, no hay stack) no se reintenta, para no sumar 2 s por prueba en los jobs sin Keycloak donde
estas pruebas quedan en `fixme`.

**Riesgo restante.** Si el atasco dura más de unos 17 s la sonda sigue fallando; entonces el mensaje lo dirá.

## 2. `signUpVerified`: `My Trips` durante 20 s

**Evidencia.** El adjunto `error-context.md` del run trae `heading "My Trips"` como único nodo, y la captura
(`test-failed-1.png`) muestra solo el bloque "This is taking longer than usual / The page has not finished loading" sobre
el esqueleto, **sin barra de navegación**. Ese bloque lo dibuja el guardia de arranque
(`frontend/build/bootGuardPlugin.ts`, a los 8 s) y desaparece solo cuando el módulo de la página pone `body.ready`.
Es decir: en esos 20+ s el JavaScript de la página nunca llegó a arrancar. Descartado: sesión muerta (Keycloak no
registró ningún `REFRESH_TOKEN_ERROR` ni `LOGIN_ERROR` entre las 19:05:39 y las 19:05:59; una sesión caída habría
mostrado el aviso de sesión terminada y la barra) y falla de auth (a los 4 s `AUTH_INIT_TIMEOUT_MS` habría sustituido
el esqueleto por el estado "no disponible"). El setup del test 4 además cambia el realm (`accessTokenLifespan: 8`,
`ssoSessionIdleTimeout: 20`) justo antes de registrar al usuario, de modo que un arranque lento también acorta su margen.

**Causa más probable (no probada).** Un módulo o chunk de la página que no cargó a tiempo desde `vite preview` en un
host cargado (mismo tipo de atasco que el fallo 1). No hay evidencia para decir si fue una petición fallida o lenta: el
log del backend solo guarda las últimas 200 líneas y la ventana del fallo ya no estaba en él (empieza a las 19:06:51).

**Cambio (solo diagnóstico, a propósito).** No se agregó un reintento ni se subió el timeout: una recarga automática
podría esconder un fallo real del producto (el módulo no arranca tras el alta) y, en el test 4, la sesión de 20 s de
inactividad no admite esperas largas. En su lugar, `signUpVerified` ahora falla con: ruta, `readyState`, si `body` tiene
`ready`, si `travel-nav` está definido, si hay pantalla de verificación o aviso de sesión, cuántos scripts terminaron,
texto de `main`, y la lista (con tiempos, solo ruta, sin query ni token) de peticiones fallidas, errores no capturados y
`console.error`. También se adjunta como `sign-up-diagnostics`.

**Riesgo restante.** La causa sigue sin confirmar; el próximo fallo traerá el dato que falta.

## 3. Test 4b: 10 llamadas, cota 8

**Evidencia.** La página del dashboard hace, ante un 401 persistente, **7** llamadas, medido en el build local con el
IdP simulado (`session-401`): `GET /users/me` x2 (la primera y el único reintento tras revalidar), `/trips` x1 y las
cuatro de "Shared with me" (`settings`, `transfers`, `invitations`, `shared`) x1 cada una, porque tras el primer
reintento rechazado `rejectionPersists` evita nuevos reintentos (`frontend/src/api/client.ts`). Eso deja 1 de holgura
frente a la cota 8. Las cuatro de "Shared with me" salen unos 140 ms después de `/trips` y solo cuando el marcador entra
en la ventana (`whenNearViewport`). El test instalaba el cambio de token (`page.route`) sobre el documento viejo, el
del alta, y solo después recargaba: si el documento viejo todavía estaba enviando alguna de esas peticiones, se le
cambiaba el token, devolvía 401 y se sumaba a la cuenta (la aserción `every(401)`, que va antes de la cota, sí pasó
en el run fallado: no hubo ningún 200). Es coherente con 10 (7 propias más 3 sueltas del documento viejo), no
demostrado: el listado de llamadas no se imprimía.

**Causa.** Cota fija "mágica" y ventana de conteo que incluía el documento anterior.

**Cambio.**
- Antes de cambiar el token se espera `networkidle`: el documento del alta termina sus peticiones.
- Solo cuentan las peticiones desde que arranca la navegación de la recarga.
- La cota se deriva de la regla del cliente (primera petición + un solo reintento): ninguna petición se intenta más
  de 2 veces (`max <= 2`) y el total no pasa de `2 x peticiones distintas`. Una tormenta de reintentos (3 o más
  intentos de la misma petición) sigue fallando; añadir un endpoint a la página no rompe la guarda.
- El mensaje lista cada llamada con su desfase en ms desde la recarga.

**Riesgo restante.** Si la causa real fuera otra (por ejemplo una carrera dentro del documento recargado), la cota
nueva es más ancha en absoluto (12 en vez de 8) pero conserva el límite por petición; el listado con tiempos mostrará
qué endpoint se repitió.

## Cómo diagnosticar el próximo fallo

1. Mensaje del `expect`: las sondas dicen cuántos intentos, qué error y cuántos ms; `signUpVerified` trae el bloque
   `page: {...}` y `trouble:`; el 4b trae `Calls: +123ms GET /api/users/me 401 | ...`.
2. Artefacto `keycloak-flow-playwright-report`: ahora incluye `server-logs/keycloak.log`, `backend.log` y `preview.log`
   completos (antes solo las últimas 200 líneas en el log del job). El backend registra `ts` por petición: cruzarlo
   con la hora del fallo (el log de Playwright marca la hora de la línea `F`).
3. Si aparece `ECONNREFUSED` o `timeout` en dos pruebas seguidas, sospechar del host (otro job en el mismo Docker host,
   `scripts/ci/port-lock.sh` solo serializa los puertos, no la CPU) antes que del producto.

## Qué queda sin probar hasta el CI

Todo lo que corre contra el stack real: la sonda con reintentos y su mensaje, el diagnóstico de `signUpVerified`, la
nueva ventana y cota del 4b, y la copia de logs al artefacto. Localmente solo se verificó: tipos, la suite de
vitest (incluida la guardia de higiene e2e y la de workflows), y en Playwright con IdP simulado el mecanismo de conteo
(recarga, ruta de cambio de token, inicio de ventana en la petición de navegación).
