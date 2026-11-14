# 03 - Reevaluacion de framework con un spike medido

Estado: investigacion para decision del dueno. Ningun cambio de codigo de producto, dependencia o build. Fecha: 2026-11-14. Rama: `docs/mobile-ux-v2-plan`.
Fuentes del spike y datos crudos: `docs/design/mobile-ux-v2/spike/` (ver su README para reejecutar).

Etiquetas: MEASURED (lo produjo un comando de este entorno), SOURCED (pagina enlazada, accedida 2026-11-14), ASSUMED (inferencia mia).

## 1. Conclusion en 5 lineas

1. **Se confirma la conclusion de `mobile-enhancement/01-frameworks.md`: seguir con TypeScript vanilla + Web Components + Leaflet.** Pero ahora con datos, no solo con lectura.
2. En una lista de 200 filas ningun framework fue mas rapido que vanilla en ninguna metrica fuera del ruido. Con CPU 6x, vanilla monta 200 filas en 787 ms y Preact, Lit y Svelte tardan 1118-1366 ms (+42 % a +74 %). MEASURED.
3. Cuestan 6-15 KB gzip extra de JS (Solid 6.1, Lit 6.3, Preact 7.9, Svelte 14.6 sobre un vanilla de 2.0 KB). `trip-edit` ya esta en 145 KB de 146.9 KB de techo. MEASURED.
4. El cuello de botella del editor real no es el framework: con 200 filas en un dia, reordenar tarda 130 ms a 1x y 594 ms a 4x; el spike vanilla tarda 22 y 77 ms. La diferencia es trabajo de aplicacion (store, vista previa, validacion), no de DOM. Con 20 filas (ya 3-5 veces un dia real) reordenar cuesta 25 ms a 1x y 188 ms a 6x. MEASURED.
5. Lo que si conviene: un pequeno store reactivo y un helper de plantillas (ambos ya existen a medias en `store.ts` y `ui/h.ts`), `startViewTransition` same-document para reordenar/borrar, `<dialog>`/Popover para el menu More y las hojas, y `content-visibility: auto` en listas largas. Detalle en la seccion 7.

## 2. Candidatos y hechos verificados

Versiones (MEASURED, `npm view`, 2026-11-14) y fuentes:

| Opcion | Version | Hecho relevante |
|---|---|---|
| Vanilla (linea base) | Vite 8.3.8 (publicada 2026-11-11), Vitest 5.1.0 | El repo ya esta en Vite 8 + Vitest 5. |
| Preact + signals | preact 11.2.0 (2026-11-06), @preact/signals 2.11.4 (2026-10-27) | 11 estable en npm; empezo como beta en 2025-09 ([InfoQ](https://www.infoq.com/news/2025/09/preact-11-beta)). Signals no son parte del core, se anaden aparte ([OpenReplay](https://blog.openreplay.com/whats-new-preact-2026/), secundaria). |
| Lit | 3.3.3 (2026-05-14) | Ritmo de releases lento (ultima publicacion hace 6 meses). Es Web Components, alineado con Navbar/SearchBar. |
| Svelte 5 | 5.57.3 (2026-10-26), plugin-svelte 7.3.1 | Runes; acepta Vite 8. Compilador propio. |
| Solid | solid-js 1.9.19 (2026-11-10), vite-plugin-solid 2.11.16 | La 2.0 sigue en beta desde 2026-03 (`2.0.0-beta.26`, API todavia moviendose): [release v2.0.0-beta.0](https://github.com/solidjs/solid/releases/tag/v2.0.0-beta.0), [InfoQ 2026-05](https://www.infoq.com/news/2026/05/solidjs-2-async/). Adoptar hoy 1.x implica una migracion mayor despues. |
| Astro (islas) | 7.4.12 (2026-11-13) | Astro 7 sube a Vite 8 y compilador en Rust ([astro.build/blog/astro-7](https://astro.build/blog/astro-7/)); su `engines` exige Node >= 22.23.4 (MEASURED en npm), mas estricto que el `^20.19 || >=22.12` actual. No se hizo spike: ver 2.1. |
| htmx / Alpine (solo sanity) | htmx 2.0.11, Alpine 3.17.5 | Alpine estandar usa `new Function` y choca con CSP sin `unsafe-eval`; existe build CSP con sintaxis reducida ([docs Alpine](https://alpinejs.dev/advanced/csp)). htmx presupone HTML del servidor; aqui hay API JSON. Pesos 16.8 / 19.9 KB gzip medidos en `01-frameworks.md` (no remedidos hoy). Descartados. |

### 2.1 Por que no hay spike de Astro

El modelo ya es multi-pagina estatico con un entry por pagina. Astro aportaria plantillas e islas, pero la pantalla dificil (el editor) seria una isla de otro framework dentro de Astro, es decir el coste de Preact/Solid/Svelte mas el de reescribir `cspPlugin`, `swVersionPlugin`, `signupGatePlugin`, `basePath` y la inyeccion de hashes. No hay nada que medir que no este en las filas de esos frameworks. ASSUMED, coherente con `01-frameworks.md` 3.1.

## 3. Metodo

Spike: la misma pantalla en 5 implementaciones (`spike/<candidato>/`), mismo CSS (`shared/style.css`, esquinas cuadradas, sin emojis), mismos datos (`shared/data.js`), mismo arnes de medida (`shared/harness.js`). Todas construidas con Vite 8.3.8 (Oxc/Rolldown) y los plugins oficiales.

Pantalla: 200 filas de actividad en un dia: boton con numero, input de nombre, input de hora, 2 etiquetas, boton Details (abre un textarea de notas), menu More (Move up, Move down, Delete), borrar con snackbar y Undo, indicador "Saving/Saved" con autoguardado simulado (600 ms). Cada pulsacion en el nombre cambia el estado del indicador, como el editor real.

Decisiones de fidelidad (importan para leer los numeros):
* Reordenar es por botones (alternativa WCAG 2.5.7 que el editor ya ofrece). El arrastre por puntero NO se implemento en los spikes: en el editor real es `ui/sortable.ts` (139 lineas, sin framework) y ningun framework lo da hecho; se reutilizaria igual.
* Cada candidato usa su patron idiomatico de grano fino cuando existe: vanilla con reconciliacion con clave a mano (como `ui/reconcile.ts`), Preact con un signal por campo (el nombre no re-renderiza la lista), Solid con store + `For`, Svelte con runes y `{#each (key)}`, Lit con un `te-row` por fila en DOM de luz. `preact-naive` (`?naive=1`) usa estado plano y re-renderiza las 200 filas al teclear, que es lo que escribe un desarrollador sin experiencia en signals.
* Lit cuenta 200 elementos extra (5814 nodos frente a 5613).

Medida (Playwright con el Chromium del sistema, 153.0.8010.12; `measure.mjs`):
* Contexto movil nuevo por repeticion: 390x844, DPR 2, `isMobile`. `Emulation.setCPUThrottlingRate` a 1x, 4x y 6x. **7 repeticiones por celda**, se informa mediana y (min-max).
* Bytes: gzip -9 y brotli q11 de todo el JS y CSS de `dist/<candidato>/`.
* Montar 200 filas: desde justo antes de montar hasta dos `requestAnimationFrame` despues (pintura). El JS ya esta cargado (en la tabla "ready" se mide desde el inicio de la navegacion en `results.json`).
* Latencia de interaccion (parecida a INP): desde `event.timeStamp` del click hasta una pintura despues (rAF + `setTimeout 0`). Se mide More, Move down, Delete y Undo en filas 100 y 120.
* Tareas largas (> 50 ms) con `PerformanceObserver`.
* Tecleo: 20 caracteres, 60 ms entre teclas, en un input de la fila 50 con la lista montada. **Aviso:** con 4x/6x el manejador por tecla puede pasar de 60 ms y las teclas se encolan; la latencia por tecla incluye esa cola. Es igual para todos pero no es "coste por tecla" puro.
* Memoria: `HeapProfiler.collectGarbage` y `JSHeapUsedSize` tras montar y despues de 20 interacciones (10 Move down + 10 Move up).
* Editor real: `tests/e2e/zz-a3-editor-perf.spec.ts` (temporal, ya borrado; copia en `spike/real-editor/`) contra el build de preview ya levantado, con los fixtures `mockKeycloakLoggedIn`, `mockTripStore`, `apiRows`. Un dia con N actividades en `#city/11`, mismas acciones. **5 repeticiones** por celda, N = 200 y N = 20. Incluye mapa Leaflet de vista previa (con tiles bloqueados por `stubMapThirdParty`), navbar, bottom nav y el resto de la pagina; las filas del editor real tienen unos 65 nodos frente a 28 del spike (13 103 nodos con 200 filas).

Limites: una sola maquina de 4 nucleos compartida con otras tareas (carga media 5, ver rangos); Chromium de escritorio con throttling de CPU, no un telefono ni Safari/Firefox; los spikes son pequenos (una pantalla) y el tamano de un framework crece con las features; no se midio arrastre por puntero ni animaciones.

## 4. Resultados

### 4.1 Bytes enviados (MEASURED)

| Candidato | JS gzip | JS brotli | JS bruto | CSS gzip | Delta JS gzip vs vanilla |
|---|---|---|---|---|---|
| vanilla | 2 028 | 1 786 | 4 640 | 706 | 0 |
| solid 1.9 | 8 146 | 7 427 | 20 925 | 706 | +6 118 |
| lit 3.3 | 8 311 | 7 533 | 21 718 | 706 | +6 283 |
| preact 11 + signals | 9 880 | 9 050 | 25 032 | 706 | +7 852 |
| svelte 5 | 16 578 | 15 051 | 42 537 | 706 | +14 550 |

Contra el presupuesto: `trip-edit.html` tiene 145 413 B medidos de 146 900 de techo; cualquiera de estos deltas lo rompe y obliga a subir el techo en 4.2 % (Solid) a 9.9 % (Svelte) de esa pagina. En una pagina que no use el framework el coste es 0 si la isla se carga en un chunk lazy (como ya hacen aiPlanner y budgetView). Nota: la delta incluye el codigo de la app del spike, que difiere algo entre candidatos; el suelo de runtime de `01-frameworks.md` (Solid 4.3, Preact+signals 8.1 con hello world) es coherente.

### 4.2 Montar 200 filas (ms hasta pintar; mediana y min-max, n = 7)

| Candidato | 1x | 4x | 6x |
|---|---|---|---|
| vanilla | 136 (96-178) | 606 (449-721) | **787 (664-896)** |
| preact (signals) | 204 (149-266) | 612 (549-837) | 1118 (899-1174) |
| preact-naive | 179 (156-386) | 611 (598-688) | 1144 (962-1344) |
| lit | 139 (131-237) | 672 (573-822) | 1366 (1049-1567) |
| svelte | 148 (131-170) | 677 (613-819) | 1312 (1040-1367) |
| solid | 171 (127-188) | 650 (623-693) | 1116 (872-1272) |
| **editor real (200 filas, pagina entera)** | 539 (472-556) | 1907 (1901-2019) | 2876 (2788-3158) |
| editor real (20 filas) | 300 (294-378) | 942 (908-1022) | 1502 (1439-1507) |

Lectura: a 1x todos estan dentro de ~70 ms y los rangos se solapan; a 6x vanilla es el mas rapido y su maximo (896) apenas toca el minimo de Preact (899); Lit y Svelte quedan claramente por encima. El editor real "ready" incluye carga de la pagina y de Leaflet, no es comparable 1:1.

### 4.3 Latencia de interaccion evento -> pintura (ms, mediana y min-max, n = 7; editor real n = 5)

Reordenar (Move down):

| Candidato | 1x | 4x | 6x |
|---|---|---|---|
| vanilla | 22 (21-24) | 77 (65-99) | 121 (94-194) |
| preact | 23 (19-39) | 78 (59-119) | 118 (103-180) |
| preact-naive | 25 (20-30) | 71 (56-78) | 135 (33-215) |
| lit | 23 (21-41) | 112 (80-189) | 211 (144-254) |
| svelte | 22 (22-27) | 95 (67-118) | 165 (111-188) |
| solid | 25 (23-30) | 93 (67-117) | 138 (124-171) |
| editor real, 200 filas | 130 (125-147) | 594 (529-796) | 914 (830-1158) |
| editor real, 20 filas | 25 (22-29) | 106 (92-175) | 188 (162-249) |

Borrar (Delete, con snackbar):

| Candidato | 1x | 4x | 6x |
|---|---|---|---|
| vanilla | 25 (18-36) | 132 (89-137) | 140 (103-173) |
| preact | 37 (35-46) | 163 (135-199) | 256 (139-477) |
| preact-naive | 47 (34-131) | 153 (120-195) | 247 (179-293) |
| lit | 31 (22-40) | 115 (94-165) | 225 (170-253) |
| svelte | 26 (23-35) | 127 (102-154) | 202 (164-271) |
| solid | 27 (23-28) | 96 (83-181) | 164 (142-282) |
| editor real, 200 filas | 129 (111-167) | 600 (592-628) | 917 (837-1170) |
| editor real, 20 filas | 23 (22-34) | 106 (98-110) | 171 (159-183) |

Lectura: con 200 filas los frameworks quedan en el rango de vanilla o por encima; ninguno gana. Lit paga ~2x en reordenar a 6x (mover 200 custom elements y re-render de `repeat`). Preact baja en borrar a 6x (256 vs 140, rangos solapados parcialmente). El umbral "bueno" de INP es 200 ms: vanilla spike y los demas cumplen a 4x en reordenar; a 6x pasan de 200 ms Lit (reordenar 211, borrar 225), Preact (borrar 256) y Svelte (borrar 202), y vanilla no (121 y 140).

### 4.4 Tareas largas, tecleo y memoria (n = 7; editor real n = 5)

Tareas largas durante las 5 acciones (More, Move down, More, Delete, Undo), cuenta y ms totales a 4x / 6x:

| Candidato | 4x cuenta (ms) | 6x cuenta (ms) |
|---|---|---|
| vanilla | 3 (197) | 8 (602) |
| preact | 6 (390) | 8 (873) |
| preact-naive | 5 (337) | 9 (979) |
| lit | 6 (374) | 10 (982) |
| svelte | 5 (318) | 9 (790) |
| solid | 4 (247) | 8 (759) |
| editor real 200 filas | 8 (1876) | 7 (2866) |
| editor real 20 filas | 3 (169) | 6 (518) |

(A 1x ninguno produce tareas largas salvo el editor real con 200 filas: 5 tareas, 345 ms.) Cada candidato tiene 2-3 tareas largas solo al cargar a 4x/6x.

Latencia por tecla al escribir en el nombre con la lista montada (ms, mediana de las 20 teclas; ojo a la cola descrita en el metodo):

| Candidato | 1x | 4x | 6x |
|---|---|---|---|
| vanilla | 16 (15-19) | 127 (66-154) | 254 (192-528) |
| preact (signals) | 18 (14-26) | 76 (62-133) | 357 (212-564) |
| preact-naive | 22 (15-28) | 69 (63-136) | 410 (228-620) |
| lit | 16 (15-28) | 145 (67-187) | 424 (308-846) |
| svelte | 21 (16-28) | 127 (62-149) | 437 (298-706) |
| solid | 16 (14-23) | 149 (72-220) | 360 (251-968) |
| editor real, 200 filas | 120 (118-131) | 6244 (3979-6556) | 8531 (6357-8988) |
| editor real, 20 filas | 20 (20-21) | 90 (88-100) | 1210 (1181-1448) |

Lectura: a 1x todos escriben en ~16-22 ms, sin diferencia. Con throttling las diferencias estan dentro del rango y se mezclan con la cola. La sorpresa NO es de los frameworks: el editor real con 200 filas necesita 120 ms por tecla a 1x, es decir cada pulsacion hace trabajo proporcional al numero de filas (guardado/validacion/vista previa). Con 20 filas a 6x el manejador ya supera el intervalo de 60 ms y se encola (1.2 s). Un dia real tiene 3-8 actividades. ASSUMED que la causa esta en la cadena store -> vista previa; no se perfilo.

Memoria (heap JS tras GC, MB; identica en las 7 repeticiones): vanilla 1.5 -> 2.5 tras 20 interacciones; lit 2.5 -> 3.6; solid 3.1 -> 4.2; preact 3.6 -> 4.8 (naive 3.3 -> 4.5); svelte 3.6 -> 4.8; editor real 4.7 -> 5.5 (200 filas) y 3.6 -> 4.4 (20 filas). Todos crecen ~1.0-1.2 MB en 20 interacciones, sin fuga distinguible entre ellos; los frameworks parten 1-2 MB por encima de vanilla.

### 4.5 Testabilidad en jsdom (MEASURED)

El mismo test (`spike/tests/smoke.test.js`: montar 200 filas, abrir More, mover, borrar, Undo, editar nombre) en Vitest 5.1.0 + jsdom 31 con el plugin de cada candidato: **pasa en los cinco** (1 test cada uno). Svelte necesita `resolve.conditions: ['browser']`; Preact y Solid necesitan su plugin Vite; Lit y vanilla no necesitan nada. Los ~6 500 tests existentes que importan modulos de pagina directamente quedan intactos mientras la pagina siga siendo vanilla.

## 5. Puntuacion cualitativa

Pesos (suman 100) y notas 1-5 (5 = mejor para ESTE repo). SSR/hidratacion: peso 0, es irrelevante (sin servidor de render; todas las paginas son estaticas y la sesion es Keycloak en cliente).

| Criterio | Peso | vanilla (+store+helper) | Preact+signals | Lit | Svelte 5 | Solid | Astro |
|---|---|---|---|---|---|---|---|
| Migracion y coexistencia con tests y Web Components | 20 | 5 | 3 | 4 | 2 | 2 | 1 |
| Testabilidad jsdom/Vitest 5 | 10 | 5 | 4 | 4 | 3 | 3 | 3 |
| Primitivas de accesibilidad | 10 | 3 | 3 | 3 | 4 | 3 | 3 |
| Compatibilidad CSP (sin `unsafe-inline`) | 8 | 5 | 5 | 4 | 4 | 5 | 3 |
| Ecosistema y longevidad | 10 | 5 | 4 | 4 | 4 | 3 | 4 |
| Bus factor de un solo desarrollador | 10 | 5 | 4 | 4 | 3 | 3 | 3 |
| Curva de aprendizaje | 7 | 5 | 4 | 4 | 3 | 3 | 3 |
| Efecto en el presupuesto de bundle | 10 | 5 | 3 | 3 | 2 | 3 | 2 |
| Mejora mobile que desbloquea (frente a plataforma) | 15 | 3 | 4 | 3 | 4 | 4 | 3 |
| **Total ponderado (sobre 5)** | 100 | **4.50** | 3.68 | 3.65 | 3.13 | 3.11 | 2.60 |

Justificacion de las notas no obvias (ASSUMED salvo que se indique):
* **Migracion.** Preact se puede montar dentro de un Web Component o de la vista del editor y migrar pantalla a pantalla; Lit convive de forma natural con `Navbar`/`SearchBar`. Svelte y Solid anaden un compilador y archivos fuera del TypeScript puro (las guardas `ui-square-corners`/`ui-no-emoji` escanean fuentes y CSS; `.svelte` con estilos con scope requiere revisar sus globs). Astro reemplaza el build.
* **Accesibilidad.** Ninguno trae primitivas de dialogo, menu o arrastre accesible; el equivalente real son `<dialog>` y Popover (nativos). Svelte puntua mas por sus avisos a11y en compilacion. Lit en shadow DOM complica el ligado label-input y los formularios; el spike usa DOM de luz.
* **CSP.** El spike no uso eval ni estilos inline: los cinco compilan a JS estatico apto para `script-src 'self'`. Lit asigna `style=` por atributo en sus bindings (lo bloquearia `style-src` sin `unsafe-inline`) y usa hojas adoptadas, que si valen. Preact aplica estilos objeto por CSSOM, que la CSP permite. SvelteKit tiene su propia gestion de nonces/hashes, pero aqui no se usa SvelteKit ([docs de report-uri](https://docs.report-uri.com/frameworks/sveltekit/), secundaria).
* **Longevidad.** Solid 2.0 lleva 8 meses en beta con API cambiante: comprar 1.x es comprar una migracion. Preact 11 es estable pero de equipo pequeno. Lit cae en el nicho de Google con releases poco frecuentes.
* **Mobile que desbloquea.** Lo que un framework "da": estado compartido y actualizaciones optimistas (el editor ya tiene `store.ts`, `saveQueue.ts`, `draft.ts`), animacion de listas (Svelte `animate:flip`, Solid transiciones; en la plataforma: View Transitions same-document, Baseline "newly available" segun [web.dev Interop 2026](https://web.dev/blog/interop-2026)), hojas inferiores y menus (en la plataforma: `<dialog>` y Popover, Baseline desde enero 2025 segun [MDN](https://developer.mozilla.org/docs/Web/API/Popover_API); el repo ya tiene el modulo `Sheet`), gestos (ningun framework los resuelve: arrastre y deslizar son Pointer Events a mano en todos). Neto: poco que la plataforma no de, por eso vanilla no puntua 1 aqui.

## 6. Sensibilidad de la puntuacion

Con migracion y bundle a 5 puntos de peso y "mobile que desbloquea" a 30, vanilla sigue primero (4.16 contra 3.87 de Preact, 3.53 Lit, 3.51 Svelte, 3.43 Solid). Preact solo pasa a vanilla cuando ese criterio pesa ~60 % y los demas 5 % cada uno (3.90 contra 3.70), y eso asume que las animaciones de lista y las hojas no se resuelven con View Transitions y Popover; ese supuesto es falsable con un prototipo de 1 dia (6.1).

### 6.1 Que seria necesario ver para cambiar de opinion

* El editor real a 20 filas, 6x, tiene reordenar en 188 ms (borde de los 200 ms de INP) y borrar en 171 ms; el tecleo a 6x se encola. Si tras optimizar en vanilla (7.1) esas cifras siguen >= 200 ms, el problema es de arquitectura reactiva y se justifica un prototipo de Preact+signals del bloque de actividades del editor.

## 7. Recomendacion

**Quedarse en vanilla y endurecerlo. No adoptar ningun framework ahora.**

Razones con numeros: (a) mejor puntuacion ponderada (4.50 frente a 3.68 del segundo); (b) ningun candidato mejora una metrica de interaccion fuera del ruido y varios empeoran el montaje un 42-74 % a 6x; (c) +6.1 a +14.6 KB gzip frente a un techo de `trip-edit` con 1.5 KB de holgura; (d) el cuello de botella medido en el editor real esta en el trabajo por tecla/por accion proporcional al numero de filas, no en el modelo de renderizado; (e) los tests (~6 500) y los Web Components siguen intactos; (f) un solo mantenedor.

### 7.1 Que mejorar en vanilla (en orden)

1. **Perfilar y acotar el trabajo por tecla del editor** (120 ms/tecla a 200 filas, 1x). Probable causa: el guardado/validacion/vista previa recorre todas las filas. Objetivo: tiempo por tecla independiente de N. Medible con `spike/real-editor/` con N = 20 y 200.
2. **Pequeno store reactivo** (~1 KB, estilo signals: `signal`, `computed`, `effect`) sobre el `store.ts` existente, para que una actividad notifique solo a su fila y a la vista previa. Sin dependencia nueva; cabe en el presupuesto.
3. **Helper de plantillas**: `ui/h.ts` (121 lineas) y `ui/reconcile.ts` (53) ya existen; ampliar a listas con clave en vez de adoptar JSX.
4. **View Transitions same-document** (`startViewTransition`, ya usado en `modules/motion.ts`) para reordenar, borrar y deshacer; con `prefers-reduced-motion` respetado. Coste ~0 B de JS.
5. **`<dialog>`/Popover** para el menu More y las hojas (el modulo `Sheet` ya existe), sustituyendo el cierre manual por `pointerdown` de `activityRow.ts`.
6. **`content-visibility: auto` + `contain-intrinsic-size`** para dias largos; barato de probar con el spec de `spike/real-editor/`.
7. Arrastre por puntero: mantener `ui/sortable.ts`; ningun framework lo resuelve.

### 7.2 Puerta go / no-go para una isla Preact + signals (reserva)

Solo se abre si, tras 7.1.1 a 7.1.6, en el editor real con **N = 20 filas, CPU 6x, mediana de 5 repeticiones**: reordenar >= 200 ms, o borrar >= 200 ms, o el tecleo se encola (> 3x el intervalo entre teclas). Entonces un prototipo de la lista de actividades en Preact debe cumplir TODO:

* Reordenar y borrar al menos 30 % mas rapidos que el vanilla mejorado, a 4x y 6x, en las mismas condiciones.
* Coste de `trip-edit` <= +8 KB gzip (<= 5.5 % de su techo) y 0 en el resto de paginas (isla en chunk lazy).
* Cero cambios en tests de otras pantallas; los de la pantalla migrada pasan reescritos con el mismo `smoke.test.js` como patron (ya demostrado en jsdom).
* `npm run typecheck && npm run test:run` y las guardas `ui-*` verdes sin cambiar globs.
* Una sola pantalla a la vez: primero la lista del dia del editor (`views/cityView.ts` + `views/activityRow.ts`).

Plan de coexistencia: Preact se monta en el contenedor que hoy llena `buildActivityRow`, detras del mismo contrato que usa `cityView.ts` (`store` en, DOM fuera); `store.ts` sigue siendo la fuente de verdad y la isla solo se suscribe. Navbar, SearchBar, Sheet y los modulos de mapa no se tocan. **Rollback:** una variable de build (`VITE_EDITOR_LIST=vanilla|preact`) elige el modulo; volver atras es cambiar esa linea y borrar el chunk. Mientras dure la prueba, el modulo vanilla se conserva y sus tests siguen verdes.

Lit queda como reserva solo si los Web Components con estado pasan de ~6 (hoy 2): su coste de reordenado fue el peor de los medidos (211 ms a 6x).

## 8. Riesgos

| # | Riesgo | Prob. | Impacto | Mitigacion |
|---|---|---|---|---|
| R1 | Los spikes son una sola pantalla y no incluyen arrastre; el coste real de un framework crece con la app | Media | Medio | La conclusion favorece vanilla, asi que el sesgo es conservador; la puerta 7.2 exige medir en el editor real antes de adoptar |
| R2 | Medidas en 4 nucleos compartidos y Chromium de escritorio con throttling, no en un telefono; el tecleo a 4x/6x mezcla cola y coste por tecla | Alta | Medio | Mediana de 7 y 5 repeticiones con rangos; repetir en un telefono Android de gama baja antes de cualquier decision de adopcion |
| R3 | El spike vanilla tiene reconciliacion con clave a mano y favorece a vanilla frente a un vanilla "descuidado" | Media | Bajo | El editor real ya tiene `reconcile.ts`; `preact-naive` muestra el caso descuidado del lado de los frameworks (sin ventaja) |
| R4 | 200 filas en un dia no es un caso real (3-8 normal) | Cierta | Bajo | Se midio tambien con N = 20; la tabla 4.2-4.4 lo etiqueta |
| R5 | Safari/iOS y Firefox no medidos (WebKit local no se uso) | Alta | Medio | Ejecutar `measure.mjs` con el proyecto webkit solo si se abre la puerta 7.2 |
| R6 | Las fuentes sobre Preact 11 y Solid 2 son secundarias en parte | Media | Bajo | Las versiones salen de `npm view`; el estado beta de Solid se contrasto con la pagina de releases |
| R7 | Un spec temporal toco `tests/e2e/`; riesgo de dejarlo | Baja | Bajo | Borrado; la copia vive en `spike/real-editor/*.txt` para no ser recogida por Playwright |

## 9. Que no pude verificar

* Rendimiento en telefono real, Safari, Firefox; interaccion con teclado virtual.
* Causa exacta de los 120 ms/tecla del editor real a 200 filas (sin perfil de CPU).
* Arrastre por puntero en cada framework (no implementado).
* Peso de una app real completa con cada framework (solo una pantalla).
* Compatibilidad exacta de las guardas `ui-*` con plantillas `.svelte`/`.tsx` (no ejecutadas).

## 10. Fuentes (acceso 2026-11-14)

* npm registry (`npm view`): vite 8.3.8, preact 11.2.0, @preact/signals 2.11.4, lit 3.3.3, svelte 5.57.3, solid-js 1.9.19, astro 7.4.12, vitest 5.1.0, jsdom 31.0.1.
* [InfoQ: Preact 11 beta, 2025-09](https://www.infoq.com/news/2025/09/preact-11-beta)
* [Solid v2.0.0-beta.0](https://github.com/solidjs/solid/releases/tag/v2.0.0-beta.0) y [InfoQ: Solid 2 async, 2026-05](https://www.infoq.com/news/2026/05/solidjs-2-async/)
* [Astro 7](https://astro.build/blog/astro-7/)
* [Alpine CSP build](https://alpinejs.dev/advanced/csp)
* [MDN Popover API](https://developer.mozilla.org/docs/Web/API/Popover_API), [web.dev Interop 2026](https://web.dev/blog/interop-2026)
* [report-uri: SvelteKit CSP](https://docs.report-uri.com/frameworks/sveltekit/)
* Interno: `docs/design/mobile-enhancement/research/01-frameworks.md`, `frontend/build/bundle-budget.json`, `frontend/src/pages/trip-edit/`.
