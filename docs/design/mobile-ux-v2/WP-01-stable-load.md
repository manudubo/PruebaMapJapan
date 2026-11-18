# WP-01: carga util y estable

Paquete WP-01 de `PLAN.md`. Evidencia de origen: `research/04`, D-01, D-02, D-11 (y P17). Filas de `COVERAGE.md`: U89, U90, U95.

## Que cambia

- `frontend/dashboard.html` trae su esqueleto: dos tarjetas de viaje en `#trips-grid` (ya no `hidden`, `aria-busy`) y, dentro de `#today-widget`, un bloque con el lugar de la tarjeta Upcoming / In progress. Se pintan sin script. Son estaticos (sin animacion ni brillo), cuadrados y sin glifos; `aria-hidden`. Alto de la primera tarjeta: 284 px en telefono (324 px mas ancho), tarjeta Upcoming 191 px.
- `dashboard.ts` toma esos marcadores al arrancar (`beginLoading()` en `init`, antes de saber si hay sesion): lector de pantalla y temporizador "tarda mas de lo normal" (3 s) empiezan con la pagina, tambien mientras se espera la sesion (D-11). Antes de que haya sesion, Try again recarga la pagina. Sin sesion (`showLoginPrompt`) o con error se sueltan marcadores y aviso.
- Pista de renderizado: `travelmap.dash.today` (`src/modules/todayRoom.ts`) guarda si la ultima lista tuvo tarjeta Upcoming/In progress. Con "0" el script en linea de `dashboard.html` (el mismo de tema, un solo script por pagina por la CSP) pone `html[data-no-today]` y el lugar no se reserva. Sin dato, se reserva. No guarda datos de cuenta.
- La linea "Checking sign-in" (`.auth-pending`) y el aviso "taking longer" (`.trips-notice`) salen del flujo: chips fijos sobre la barra inferior (`--jp-bottomnav-h`). Antes la primera empujaba toda la pagina 53 px y la devolvia (la causa del CLS del trip y de la mitad del dashboard). Si salen los dos, la linea de sesion cede (una sola cosa a la vez).
- `.dashboard-actions { min-height: 44px }`: la cabecera no cambia de alto cuando aparece New Trip.
- `trip.html`: mientras carga, el resumen (`.trip-stats`) y la fila de acciones reservan su alto.
- Se quita el pulso animado de `.skeleton` y del hueco del mapa. Regla agregada a `docs/practices/ui-standards.md`.

## Medido (Chromium 1243, build CI, `perf-cls-signed-in.spec.ts`, API simulada a 350 ms, CPU 4x)

| pantalla | perfil | antes (main) | despues |
|---|---|---|---|
| dashboard, 2 viajes | 3G | 0.336 | **0** |
| dashboard, 2 viajes | 4G lenta | 0.227 | **0** |
| trip view | 3G | 0.113 | **0.003** |
| trip view | 4G lenta | 0.003 | **0.003** |
| dashboard, 1 viaje (caso nuevo) | 3G y 4G | no medido | 0.030 |
| dashboard, solo viajes pasados, visita siguiente (caso nuevo) | 3G y 4G | no medido | 0.003 |

Las cifras de la investigacion (0.319 y 0.185) eran de otra corrida; estas son de `main` en este entorno. Esqueleto en pantalla: con 3G + CPU 4x el marcador se pinta a 1.74 s con FCP en 1.77 s (dashboard) y 1.96 s / 1.97 s (trip); antes del paquete el esqueleto del dashboard llegaba a 5.70 s (research/04).

Limite honesto: un usuario cuya lista no tiene tarjeta Upcoming/In progress ve el lugar reservado colapsar en la primera visita (medido 0.179 con la pista ausente); desde la segunda visita no. Con un solo viaje el pie de pagina sube a la vista: 0.030.

## Pruebas

- `frontend/tests/dashboard-skeleton.test.ts` (marcadores en el HTML, mismo marcado que el de JS, estaticos y cuadrados, un solo script en linea, la pista, chips fuera del flujo); `dashboard-auth-pending.test.ts` (aviso mientras se espera la sesion, signed out sin aviso tardio); `dashboard-trips-states.test.ts`.
- `tests/e2e/mobile-stable-load.spec.ts` (mobile y mobile-android): con todos los scripts bloqueados el esqueleto esta en pantalla al FCP; chips sobre la barra inferior y sin mover la pagina. `perf-cls-signed-in.spec.ts`: se quitaron las anotaciones `test.fail` de D-01 y D-02; casos nuevos de 1 viaje y de solo pasados.

## Presupuesto de bundle

Techo de CSS de `dashboard.html` 13400 a 13700 (medido 13475, mas 1 %); nota fechada en `bundle-budget.json`. Las reglas de `.auth-pending` y `.dashboard-actions` se movieron fuera de `core.css` para no tocar perfil ni recuperar.

## Revertir

`git revert` del merge. Para solo soltar el lugar reservado: borrar el bloque `skeleton-today` de `dashboard.html`.

## No verificado

Dispositivos reales (iOS Safari, Android gama baja); WebKit no se corrio. CLS con CDP no incluye el estrangulamiento de las respuestas simuladas de la API.
