# WP-05: accesibilidad movil y pulido

Paquete WP-05 de `PLAN.md`. Hecho el 2026-11-18 sobre `main` en `7fbb8d2b` (ya traia WP-00, WP-02, WP-04, WP-09 y WP-18). Evidencia: D-10, D-12, D-13, F13, F14, F15 (`research/04`, `research/01`). Filas de `COVERAGE.md` que toca: U09, U80, U101, U102, U104, U130, U131. U75 (area de toque de los enlaces de texto de gastos) **no** se toco: no se midio en este paquete y sigue marcada WP-05 en la tabla.

## Que cambio, por pantalla

| pantalla | que desbordaba a 195 px (medido en `main` `7fbb8d2b`) | cambio |
|---|---|---|
| todas con pie (landing, ciudades, dashboard, trip, editor, perfil) | `span.language-switch` y `select#language-select` terminaban en x = 199 (4 px de mas) | `.language-switch` pasa a `flex-wrap: wrap` con `min-width: 0` y `max-width: 100%`; el `select` tambien `min-width: 0; max-width: 100%` (`core.css`) |
| ciudad (`tokyo.html` y las otras 7) | `div.legend-actions` hasta x = 272: la fila del hotel (`nowrap`) no cabia con sus dos botones | `.legend-actions` con `flex-wrap: wrap; min-width: 0`; por debajo de 260 px `.city-page .hotel-info` pasa a `wrap` y los botones bajan a una segunda linea (`city.css`, `core.css`) |
| perfil | `button#btn-change-password` hasta x = 268; "Delete my account..." y la nota hasta 205 | regla global de `.btn` a <= 260 px: `max-width: 100%; white-space: normal; overflow-wrap: anywhere; line-height: 1.25` (`core.css`); la rejilla etiqueta/valor (`.profile-dl`) pasa a una columna por debajo de 260 px (`account.css`) |
| editor, ruta | `div.te-transit-zone` hasta x = 244 por el boton "Add transport to ..." | la misma regla global de `.btn` deja que la etiqueta parta en lineas |
| editor, ciudad | `input.te-act-name`, "Details/More" y `.te-tags` hasta x = 201 | con el contenedor `te-acts` <= 239 px la fila de lugar quita el relleno lateral y los botones Details y More usan `padding-inline: 4px` (siguen midiendo 44 px de alto) (`trip-edit-activity.css`) |
| editor, ciudad (Drop a pin) | `button#pick-pin` hasta x = 215 | la regla global de `.btn` |

Todo lo anterior esta en una consulta `max-width: 260px` o `@container (max-width: 239px)`: por encima de 260 px el diseno es el de antes (los 7 anchos de `mobile-layout.spec.ts`, 320 a 1024, no cambian de regla).

Otros cambios del paquete:

- **D-12, `aria-live` solo en una region de estado aparte.** `#trips-grid` ya no es `aria-live`. Hay un `<p id="trips-status" class="sr-only" role="status">` fuera de la lista que dice "Loading your trips", "Still loading your trips...", "3 trips loaded" (plural, `cards.loaded` en en y es) o el titulo del estado vacio. El texto del esqueleto y el aviso de lento (`#trips-slow`) perdieron su propio `role="status"` para que nada se anuncie dos veces; los errores siguen con `role="alert"` y dejan la region vacia. Es el unico `aria-live` del HTML del dashboard (lo fija `dashboard-live-region.test.ts`).
- **D-13, contraste.** Skip link: relleno `--jp-accent-solid` en lugar de `--jp-accent`. Portada: el texto se desvanecia al 70 % al hacer scroll (`landingHero.ts`, `--landing-copy-opacity`), que es lo que producia los 3.51 / 4.30 / 3.06 del informe (el "artefacto de animacion" que el informe sospechaba); el texto conserva la opacidad y solo se mueve.
- **F14, casillas.** Con puntero grueso ya eran de 22 px con `.checkbox-label` de 44 px de alto (`core.css`); se comprobo y ahora lo fija una prueba que toca en las palabras, lejos del cuadro. Sin cambio de codigo.
- **F15, Close map.** En telefono (<= 640 px) el mapa a pantalla completa pone el boton abajo a la izquierda, en la fila del boton de hotel (abajo a la derecha), con `max-width: calc(100% - 96px)` para no pisarlo a 195 px. Desde 641 px sigue arriba a la derecha.
- **F13, idioma.** `mountLanguageSwitch` monta ademas un selector en cualquier `[data-language-slot]` (el perfil, con `id="language-select-account"`, mismo comportamiento: guarda y recarga). El del pie se queda. La cabecera no se toca (WP-18) y no se agrego ningun control que repita la barra inferior (principio 9).

## Medicion a 195 x 422 (DPR 2), proyecto `mobile`

Ancho que la pagina impone al viewport (el mayor de `scrollWidth` e `innerWidth`), con la compilacion de CI.

| pantalla | antes (`main` `7fbb8d2b`) | despues |
|---|---|---|
| landing | 199 px | 195 |
| city-tokyo | 199 px (elementos hasta 272) | 195 |
| dashboard | 199 px | 195 |
| trip-overview | 199 px | 195 |
| trip-city | 199 px | 195 |
| profile | 268 px | 195 |
| editor-trip | 199 px | 195 |
| editor-route | 245 px | 195 |
| editor-city | 215 px | 195 |
| editor-share | 199 px | 195 |

10 de 10 pantallas que fallaban pasan a 0 de 10 (la cifra "11 de 11" del plan incluia `landing-demo`; en `main` actual se midieron 10 de 10). La prueba `mobile-reflow-195.spec.ts` ahora recorre las **27** pantallas de `fixtures/mobileScreens.ts` (landing, demo, 8 ciudades, recover, dashboard y sus variantes, trip, perfil, verify-email, passkey-dialog y los 5 editores); las 17 que no estaban antes no se midieron en `main`, solo se sabe que despues pasan. La linea `test.fail(true, 'known defect D-10 ...')` se quito (pasaba y habria roto CI) y con ella el mapa `OVERFLOWS_TODAY`.

## Contraste (calculado con los tokens reales de `core.css`)

| par | antes | despues |
|---|---|---|
| skip link, blanco sobre `--jp-accent` oscuro `#0a84ff` | 3.65:1 | 4.70:1 (`#0071e3`) |
| skip link, claro (`#0071e3`) | 4.70:1 | 4.70:1 |
| tagline de la portada, claro `#515154` sobre `#f5f5f7` | 3.51:1 (opacidad 0.7) | 7.26:1 |
| tagline de la portada, oscuro `#a1a1a6` sobre `#000` | 4.30:1 (opacidad 0.7) | 8.16:1 |
| Sign up de la portada, blanco sobre `#0071e3` | 2.93:1 claro / 3.80:1 oscuro (opacidad 0.7) | 4.70:1 |

Lo fijan `ui-contrast-tokens.test.ts` (par del token y que `.skip-link` lo use) y `mobile-a11y-polish.spec.ts` (el skip link con foco y el texto de la portada con la demo a la vista, en claro y oscuro, medidos en el navegador). Una pasada de axe `color-contrast` (movimiento reducido, codigo anterior al cambio) sobre las 27 pantallas, claro y oscuro, no dio violaciones: axe no evalua el skip link fuera de pantalla ni el texto sobre la imagen de la portada, y con movimiento reducido el desvanecido no ocurre; por eso el calculo manual y las pruebas que miden en el navegador.

## Pruebas

- `tests/e2e/mobile-reflow-195.spec.ts` (27 pantallas, sin marca de fallo esperado).
- `tests/e2e/mobile-a11y-polish.spec.ts` (nuevo, `mobile`): contraste, casilla y etiqueta, Close map en el tercio inferior a 390x844, selector de idioma del perfil. Se comprobo que las pruebas de contraste y de Close map **fallan** sin el cambio (skip link oscuro, texto de la portada, boton arriba) y pasan con el.
- `frontend/tests/dashboard-live-region.test.ts` (nuevo), `dashboard-trips-states.test.ts`, `trip-cards.test.ts`, `language-switch.test.ts`, `ui-contrast-tokens.test.ts`.
- Presupuesto de bundle: `dashboard.html` CSS 13400 a 13600, `profile.html` 11300 a 11500, `recover.html` 10400 a 10600 (medido +~1 %, nota fechada en `bundle-budget.json`); ningun tope de JS cambio.

## Como revertir

Es un PR de commits independientes; `git revert -m 1 <merge>` los quita todos, o `git revert` de uno:

1. reflujo + selector de idioma en el perfil (CSS y `languageSwitch.ts`; tambien devuelve la linea `test.fail` si se revierte solo el CSS: en ese caso hay que ponerla de nuevo o la prueba falla);
2. region de estado del dashboard;
3. contraste (`landingHero.ts`, `.skip-link`) y Close map (`map.css`).

No hay interruptor de build: son cambios de CSS y de un par de lineas de TS sin riesgo de datos.

## No verificado

Dispositivo real (zoom 200 % de iOS y Android, "tamano de pantalla" del sistema, lectores TalkBack y VoiceOver sobre la region de estado, que el selector de idioma del perfil se use bien con una mano), WebKit y Firefox para estas pantallas, el dialogo de cambio de contrasena y el de borrar cuenta a 195 px por separado, y U75. Los anchos entre 261 y 320 px no cambian de regla, pero no se midieron de nuevo con los 27 screens fuera de `mobile-layout.spec.ts`.
