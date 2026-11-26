# WP-08: rendimiento del editor

Paquete WP-08 de `PLAN.md`, hecho el 2026-11-18 sobre `main` en `38ee6609`. Orden de `research/03`, 7.1. Evidencia: el editor real del spike (120 ms por tecla con 200 filas, 188 / 171 ms al reordenar / borrar con 20 filas a 6x).

## Como se mide (reproducible)

`tests/e2e/perf-editor.spec.ts`, proyecto `perf` (solo bajo demanda, nunca en el PR; `docs/CI-COST.md`). Editor real con API simulada, N lugares en un dia, CDP `Emulation.setCPUThrottlingRate`, una pagina nueva por repeticion, mediana. Latencia = de `event.timeStamp` hasta una pintura despues, con el cambio de la lista ya hecho (mismo metodo que el spike). Cada espera es una senal causal, nunca un `waitForTimeout`.

```
cd tests && SKIP_REAL_AUTH=1 npx playwright test perf-editor --project=perf
N=20,200 RATES=1,6 RUNS=5 ... -g "custom grid"     # rejilla completa (WIDE=1: ventana de escritorio; CV_OFF=1: sin content-visibility)
PERF_STRICT=1 ...                                  # convierte los objetivos en aserciones
```

CI solo afirma lo estructural: las mutaciones de DOM por tecla y los ms por tecla no crecen con N (con 200 filas frente a 20), y teclear conserva foco, cursor y caracteres. Los milisegundos absolutos se imprimen y se adjuntan. Espejo en jsdom sin reloj: `frontend/tests/trip-edit-performance.test.ts` (mismas mutaciones por tecla con 5 y con 80 filas).

Aviso: el entorno era una maquina de 4 nucleos compartida con otros trabajos (carga 2 a 14). Las medidas "antes / despues" de abajo son A/B intercalado (antes = `main` con solo el arnes, despues = esta rama, 2 rondas, mediana), para que la carga afecte a las dos por igual; aun asi los absolutos suben con la carga (con la maquina en calma se midio 14.5 ms por tecla con 200 filas).

## Perfil (200 filas, 1x, muestreo CDP)

Cada tecla ejecutaba la vista de ciudad **dos veces** (el store emitia `field` en `patchActivity` y otra vez en `schedule`) y cada pasada rehacia todas las filas (unos 12 `t()`, 10 `setAttribute` y un `replaceChildren` por fila, y un `byKey` por fila: O(N al cuadrado), 478 ms de 4.3 s), y en el cuadro siguiente reconstruia todos los marcadores de Leaflet y todos los items de la leyenda. 7726 mutaciones de DOM por tecla con 200 filas, 886 con 20 (unas 40 por fila).

## Resultado por paso

Tabla A/B (mediana, ms; fila "6x" = 20 lugares, CPU 6x, vista de telefono; "1x" = CPU sin limitar):

| medida | antes | despues |
|---|---|---|
| tecla, 200 filas, 1x (telefono) | 206 | 26 (14.5 con la maquina en calma) |
| tecla, 20 filas, 1x | 28 | 25 |
| mutaciones de DOM por tecla, 200 / 20 filas | 11589 / 886 | 13 / 13 |
| tecla, 20 filas, 6x | 998 (se encola, 20 de 20 por encima de 60 ms) | 38 (no se encola) |
| reordenar, 20 filas, 6x (telefono) | 262 | 134 |
| borrar, 20 filas, 6x (telefono) | 227 | 141 |
| deshacer, 20 filas, 6x (telefono) | 211 | 184 |
| reordenar / borrar, 200 filas, 1x (telefono) | 157 / 174 | 33 / 51 |
| reordenar / borrar, 20 filas, 6x, escritorio (vista previa visible) | 386 / 343 | 183 / 319 |
| tecla, 20 filas, 6x, escritorio | 1967 | 48 |

1. **Acotar el trabajo por tecla** (hecho). `patchActivity` emite un solo evento, ya despues de `schedule` (el indicador sigue viendo "Saving..."), con `{ key, fields }` cuando solo cambian name, time, notes o maps_url. La vista de ciudad y la cabecera no hacen nada con ese evento; la vista previa espera una pausa de 250 ms al teclear y no se dibuja mientras es una pestana oculta en telefono (la pestana la dibuja al abrirse; "show on map" la dibuja antes). Sugerencias: se vuelven a elegir 400 ms despues de la pausa. `updateActivityRow` salta la fila cuyas entradas no cambiaron (mover dos filas repinta dos filas). `byKey` y `reconcile` pasan a un indice por contenedor.
2. **Store reactivo** (hecho, ~0.45 KB gzip, `trip-edit/signals.ts`): `signal`, `effect`, `computed`, `batch`. El store da una senal por lugar (`rowSignal`); la fila corre un `effect` sobre ella y repinta solo lo que depende de su lugar. API publica del store y sus tests intactos (`subscribe`, eventos, `hasUnsynced`). `computed` no tiene uso en produccion todavia (el bundler lo quita); queda probado por si lo usa WP-14. Los pasos 1 y 2 se midieron juntos: la ruta acotada de teclear es la senal de fila.
3. **Listas con clave** (hecho): `h({ key })` fija `data-key`; `reconcile` devuelve el indice clave a nodo y acepta `onRemove` (parar el efecto de la fila); `byKey` es una lectura de Map.
4. **Transiciones** (hecho con otra tecnica, ver abajo). `StoreEvent` de estructura lleva `cause` (`reorder`, `remove`, `restore`) solo cuando lo hizo la persona; `ui/slideRows.ts` desliza las filas que se quedan (FLIP con Web Animations, solo `transform`), respeta `prefers-reduced-motion`, no hace nada sin `Element.animate` y no anima dias de mas de 60 filas. El cambio se aplica a la vez y de forma sincrona.
5. **`<dialog>` / Popover para More** (descartado). El menu y la fila en linea son el mismo grupo: una consulta de contenedor (480 px del propio listado) decide si se ve en linea o como menu. Un `popover` oculta el grupo en la version ancha, saca el menu a la capa superior (hay que posicionarlo a mano o con anclaje, aun no Baseline) y obliga a sustituir el scroll de WP-04 (menu entero sobre la barra inferior, 8 px antes de Delete) por otro calculo; las pruebas de posicion de WP-04 pasan hoy. Riesgo alto, ganancia solo de ~25 lineas de cierre manual. No se toca.
6. **`content-visibility: auto`** (hecho): clase `is-long` desde 30 lugares; `contain-intrinsic-size: auto 96px`; el menu abierto vuelve a `visible` (la contencion de pintura lo recortaria). A/B con 200 filas a 1x: reordenar 28 contra 37-46 ms, borrar 67-91 contra 94-138 ms.

### Por que no View Transitions en el paso 4

Se construyo `startViewTransition` y se midio (A/B intercalado, 20 filas, 6x, telefono): reordenar 343-356 ms (contra 90-93 sin ella), borrar 239-286 (contra 127-187), deshacer 311-381 (contra 161-186). Aplica el cambio un cuadro despues del toque y captura la pagina; incluso sin ningun elemento con nombre la base cuesta mas de 100 ms. Rompe el criterio (<= 150 ms) y retrasa el primer cambio visible; ademas el codigo de foco tras mover (`requestAnimationFrame`) habria que moverlo a "despues del cambio". Se sustituyo por FLIP, que da el mismo efecto sin esperar. Limite: medido en Chromium sin GPU; en un telefono real los snapshots van en GPU y el coste puede ser menor. Si WP-14 (modo Reordenar) quiere View Transitions, el evento `cause` ya existe y el codigo es de unas 30 lineas.

## Criterio de aceptacion

| criterio | resultado |
|---|---|
| tecla <= 16 ms con 200 filas a 1x y no proporcional a N | independiente de N (13 mutaciones, 25-26 ms con 20 y con 200 filas bajo carga; 14.5 ms con la maquina en calma). Con la maquina cargada el suelo de un cuadro hace que el absoluto supere 16 ms |
| reordenar y borrar <= 150 ms, 20 filas, 6x | telefono: 134 y 141 ms (cumple, mediana de 10). Escritorio con la vista previa visible: 183 y 319 ms (no cumple; el coste es la reconstruccion de marcadores de la vista previa, que ya se aplaza a despues de la pintura) |

Seguimiento 2026-11-24 (`BUNDLE-AUDIT-WAVES-C-D.md`, seccion 5): el coste que quedaba en escritorio tras el diff de marcadores de WP-14 no era el mapa sino listas rehechas con el mismo contenido (filas del plan por la firma con el tamano del dia, fichas de dia, leyenda de la vista previa, layouts forzados en `slideRows`, `Intl.DateTimeFormat` nuevo por llamada). Mutaciones de DOM al borrar con 20 filas: 475 a 194; borrar 226 a 161 ms y reordenar 159 a 131 ms en una maquina ruidosa (mediana de 4 rondas de 5). El objetivo de 150 ms no cambia.

## Puerta del framework (seccion 4 del plan)

Editor real, 20 filas, CPU 6x, vista de telefono, mediana (5 repeticiones por ronda, 2 rondas): reordenar 134 ms (< 200), borrar 141 ms (< 200), el tecleo no se encola (mediana 38 ms, 3 de 60 teclas por encima de 60 ms). **La puerta no se abre.** Nota: en escritorio, borrar con la vista previa visible da 319 ms; esa ruta es la reconstruccion de Leaflet, no el modelo de render, y un framework no la arregla (arreglarla es hacer incremental `PreviewMap.render`, fuera de WP-08). Limites: Chromium de escritorio con throttling, no un telefono; WebKit y Firefox sin medir; sin arrastre por puntero.

## Presupuesto de bundle

`trip-edit.html` JS 147826 a 148864 B (+1038 B, dentro del +1 KB del plan), CSS 22554 a 22600. Techos subidos a medida +1 % redondeado a 100: JS de trip-edit 150400, CSS total 37800; CSS de trip-edit 23000 para dejar 300 B mas los 65 B que mide CI de mas (nota fechada en `bundle-budget.json`).

## Lupa mobile

1. Recorrido: U51 (teclear), U53 (reordenar), U55 (borrar y deshacer); sin toques nuevos (medido: iguales). 2. Zona del pulgar y teclado: sin cambio de controles. 3. Estados: sin cambio. 4. Alternativas y reflujo: sin cambio de controles ni de CSS salvo `content-visibility`; botones de subir y bajar intactos (WCAG 2.5.7). 5. Datos: ninguno nuevo. 6. Nada repetido: sin cambio. 7. Fila en `COVERAGE.md` (N13, U53, U55).

## Regresion: el mapa se veia vacio antes de dibujarse (2026-11-18)

Causa en el producto, no solo en el test. Con el dibujo aplazado de la pestana oculta, abrir "Map & preview" mostraba el mapa vacio en la vista del mundo (zoom 2) y lo dibujaba, con las tarjetas y el ajuste de limites, dos cuadros despues (`rAF` y luego `setTimeout`); el ajuste ademas era animado. Medido en el editor real (sonda por cuadro, telefono): vacio a zoom 2 y 944 px de alto durante ~35 ms, luego 2 marcadores, 1203 px y zoom 6 en animacion. Quien tocaba + o pellizcaba en esa ventana perdia el zoom (el ajuste lo pisaba) y la altura de la pagina crecia bajo el dedo. Medido en `main` con 3 trabajadores: 21 fallos de 120 (`mobile` y `mobile-android`, 10 repeticiones, pruebas del editor de `mobile-map-gestures`): `+/-` (zoom esperado 7, recibido 6), "a hint cannot shift the layout" (944 contra 1203) y el pellizco.

Arreglo: abrir la pestana mide y dibuja en el mismo turno (`setTab` llama a `invalidate()` y `renderPreview()`), el primer ajuste no se anima (no hay nada desde donde animar) y el contenedor lleva `data-ready="true"` cuando ya dibujo y ajusto por primera vez. La especificacion espera esa senal causal (`fixtures/mapScreens.ts`), nunca un `waitForTimeout`.

## Marcha atras

Sin interruptor: son refactors internos con las mismas pruebas. Revertir el PR devuelve el comportamiento anterior. Cada paso es un commit propio.

## Dejado fuera

`<dialog>`/Popover (paso 5), View Transitions (sustituidas por FLIP), `PreviewMap.render` incremental (explica los 319 ms de borrar en escritorio), memoria de `Intl.DateTimeFormat` en `formatIsoDate` (`dayChips` cuesta ~12 ms por render a 6x).
