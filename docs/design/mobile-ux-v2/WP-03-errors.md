# WP-03: errores unificados

Estado: hecho. Evidencia de origen: `research/04`, D-03, D-06, D-07, D-09. Filas de `COVERAGE.md`: U10, U26, U40 (parte D-03) y U62 (parte de sesion).

## Que cambia

Una sola pieza de fallo, `frontend/src/modules/failure.ts`, con cuatro tipos y el mismo texto en todas las pantallas (area de textos `failure`, en/es; es en voseo):

| tipo | cuando (`classifyFailure`) | texto (en) | accion |
|---|---|---|---|
| `network` | sin respuesta HTTP: `TypeError` de fetch, `TimeoutError`, `AbortError`, o `navigator.onLine === false` | Couldn't reach the server. Check your connection and try again. | Try again |
| `server` | cualquier otro estado (5xx, 4xx que nadie manejo) o una respuesta ilegible | The server had a problem. Try again in a moment. | Try again |
| `rate` | 429. Lee `Retry-After` (segundos o fecha HTTP; tope 120 s) | Too many requests. Wait N seconds and try again. (sin cabecera: "Wait a moment") | Try again, deshabilitado con cuenta atras "Try again in N s" hasta que pasa la espera |
| `session` | 401 que ni el refresco arregla | Your session ended. Sign in to continue. | Sign in dentro de la pieza donde no hay barra inferior; en telefono el item "Sign in" de la barra es el unico (ver Principio 9) |

Cada pantalla pone solo lo suyo: el titulo ("We couldn't load your trips"), una nota opcional ("Your trips are safe.") y la accion.

| pantalla | donde | detalle |
|---|---|---|
| Dashboard, lista | `tripCards.renderLoadError` (`#trips-error`) | pieza `page`: en telefono ocupa ~55 % de la pantalla y los botones bajan al pie, zona del pulgar. 401: no se dibuja error de lista (el aviso unico lo dice). Tras "Try again" que vuelve a fallar el foco queda en el boton nuevo |
| Crear viaje | `#create-trip-error`, encima de Create | todo fallo que no es 422 dice la frase del tipo + "What you typed is kept." (ya no hay toast de 4 s, D-03). El foco vuelve a Create. 401: el aviso de sesion se aloja dentro de la hoja y recibe el foco |
| Noticias y eventos | `widgets.ts` (paginas de ciudad) y `cityFeed.ts` (vista del viaje) | `widgets.ts` distingue "ningun proxy respondio" (fallo) de "respondio sin items" (vacio, D-09). Reintentar recarga solo esa tarjeta |
| Vista del viaje | `tripDetail.showFailure` (`#trip-problem`) | 401: la pieza reemplaza al aviso global (no hay dos); lleva Sign in donde no hay barra, y en telefono solo la frase (el item de la barra es el Sign in). Los demas tipos con Try again y Back |
| Editor (parte de sesion, U62) | `trip-edit.ts` + `app.ts` + `status.ts` | un guardado rechazado por 401 no dibuja banner propio: el aviso unico (`#session-ended-notice`) vive dentro de `#te-banners` y lleva ademas el mensaje del editor ("Your latest changes are not saved yet" + "Your session expired. Sign in again to keep saving.", F2). Sin banner y aviso a la vez; el texto escrito se conserva y Sign in vuelve al editor |

Piezas compartidas que cambian:

- **Toast de error** (`toast.ts`, `core.css`): fondo opaco (`color-mix` del rojo al 10 % sobre `--jp-surface-raised`, antes 8 % de alfa), 10 s los errores y 6 s el resto (antes 4 s), pausa mientras haya puntero, dedo o foco dentro y reinicio completo al salir (WCAG 2.2.1). En <= 479 px el contenedor baja al pulgar, sobre la barra inferior / teclado.
- **Sesion caducada** (`api/client.ts`, `auth/keycloak.ts`, `authStatusUI.ts`): un 401 persistente ahora llama `expireSession()`, asi la cabecera y la barra inferior pasan a invitado (antes seguian en "Test / Sign out", D-06). `watchAuth` pasa a los handlers `{ sessionEnded }`: el dashboard no pinta el bloque "please sign in" ademas del aviso. El aviso (`#session-ended-notice`) se acopla sobre la barra inferior en telefono, se aloja dentro de una hoja modal abierta, y no reaparece si la pantalla ya dibujo una pieza `session`.
- `ApiError.retryAfterSec` y `FetchStatusError.retryAfterSec` (`modules/retryAfter.ts`).

## Principio 9 (cada accion una vez)

- Pieza de fallo y fila de la barra: "Try again" no esta en ninguna barra. Sin repeticion.
- Sesion caducada: decision del dueno (2026-11-18), el requisito de no duplicados pesa mas que el texto del paquete. Donde se ve la barra inferior (la misma condicion de media que `<bottom-nav>`: hasta 640 px, salvo horizontal corto) el aviso y la pieza de sesion NO llevan boton Sign in propio: el cuarto item de la barra ya es "Sign in" (pasa a serlo al ejecutarse `expireSession()`) y la frase "Your session ended. Sign in to continue." dice que hacer, sin control nuevo. Donde no hay barra (desde 641 px y horizontal corto) el boton va dentro del aviso o de la pieza. Se oculta con `display:none` dentro de esa media query en `core.css` (`.auth-notice--session .auth-notice-retry`) y `failure.css` (`.failure--session .failure-signin`); el foco, sin boton visible, va al propio aviso o pieza (`tabindex=-1`), con boton va al boton.
- La cabecera no repite nada de la barra: no se toco.

## Lupa mobile (resumen; el detalle va en el PR)

Pulgar: Try again de las piezas de pantalla completa en la mitad inferior, sobre la barra (la sesion caducada usa el item Sign in de la barra); aviso y toast acoplados sobre la barra; Create ya estaba al pie de la hoja. Objetivos de 44 px. Reflujo: `overflow-wrap:anywhere`, `flex-wrap`, sin scroll horizontal en las pruebas a 390 px.

Prueba del principio 9 con sesion caducada: `mobile-unified-errors.spec.ts` (telefono: un solo Sign in en pantalla, el de la barra; ancho: boton dentro del aviso y de la pieza) y `mobile-no-duplicate-controls.spec.ts` (5 anchos de telefono y horizontal corto).

## Pruebas

- Unitarias: `failure.test.ts` (clasificacion, textos en/es, pieza, cuenta atras, foco), `dashboard-failures.test.ts` (lista por tipo y foco), `dashboard-create-trip-validation.test.ts` (crear viaje por tipo), `widgets-failure.test.ts` y `city-feed.test.ts` (noticias y eventos por tipo), `toast.test.ts`, `client.test.ts` (Retry-After, `expireSession`), `trip-view-es.test.ts`.
- e2e `tests/e2e/mobile-unified-errors.spec.ts` (proyectos `mobile` y `mobile-android`): pantallas x tipos, pulgar, foco, un solo aviso de sesion, cabecera invitado, toast opaco / duracion / pausa (con `page.clock`).
- Ajustados por el cambio de texto: `trips.spec.ts`, `trip-city-feed.spec.ts`, `qa-frontend.spec.ts`.

## Como revertir

`git revert -m 1` del merge de este paquete. Sin interruptor de build: no hay migracion ni datos; el cambio es de presentacion y de un `expireSession()` en el 401 persistente. Si solo molesta el aspecto del toast o su duracion: `TOAST_MS` y la regla `.toast--error` de `core.css`.

## No verificado

Telefonos reales (toque, teclado de iOS con la hoja y el aviso acoplados, barra del navegador); WebKit; que el aviso acoplado no tape contenido importante en paginas muy cortas; lectores de pantalla reales (se comprueban roles, no el anuncio). No se implemento el reintento automatico con `Retry-After` que menciona D-07: el boton se habilita solo al terminar la espera, el reintento sigue siendo del usuario.
