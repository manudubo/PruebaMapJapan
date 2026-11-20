# WP-14: reordenar

Paquete WP-14 de `PLAN.md`, hecho el 2026-11-19 sobre `main` en `dff9b4f3`. Evidencia: P5, P6, F8 (`research/02`, `research/01`). Interruptor de build `VITE_FEATURE_REORDER_MODE` (por defecto activo).

## Que cambio

1. **Asa visible**: el boton de agarre (`[data-role="grip"]`) es una barra con borde de 44 px (antes seis puntos de 18 px sin marco); donde la fila es ancha (lista de 480 px o mas) lleva la palabra "Reordenar" junto a los puntos; en una fila estrecha quedan los puntos y el nombre del boton dice como usarla ("Reordenar X. Arrastralo, o apreta la barra espaciadora para levantarlo y usa las flechas", empieza con la palabra visible, WCAG 2.5.3). Solo ella lleva `touch-action: none`; el resto de la fila deja que el dedo desplace la pagina (probado con un deslizamiento real).
2. **Modo "Reordenar"** (chunk perezoso `views/reorderMode.ts` + `trip-edit-reorder.css` + area de texto `reorder`): boton "Modo reordenar" en la linea del titulo del dia (visible con 2 lugares o mas). Dentro del modo cada fila es de una linea: asa, numero, nombre (solo lectura, `tabindex=-1`), subir y bajar, todo de 44 px; la hora, las etiquetas, Details, More, mover de dia y Delete se apartan y vuelven con Listo. Una barra fija sobre la barra inferior (sube sobre el snackbar si hay uno) trae **Deshacer movimiento** y **Listo**; con 195 px de ancho las flechas pasan bajo el asa.
3. **Deshacer**: el editor no tenia deshacer de reordenamientos (el que hay, `deferDelete`, es de borrar y de mover a otro dia; reutilizarlo habria vuelto definitivo un borrado pendiente). Dentro del modo la barra recuerda el orden previo a cada movimiento (venga de arrastre, botones o teclado) y lo revierte uno a uno con el mismo `store.moveActivity`.
4. **Arrastre**: `makeSortable` acepta `enhance` (solo con el interruptor): desplazamiento en los bordes (72 px, hasta 18 px por cuadro, la barra inferior cuenta como borde; sigue con el dedo quieto), Escape cancela, `pointercancel` ya cancelaba.
5. **Teclado**: Espacio o Enter en el asa levanta (hablado: "Levantaste X, posicion 2 de 8..."), flechas mueven ("X paso a la posicion 3 de 8"), Espacio suelta, Escape devuelve a la posicion de origen. Las flechas solas siguen moviendo (los specs existentes no cambian).
6. **Animacion**: un arrastre soltado dentro del modo usa View Transitions (filas con `view-transition-name`, deteccion de la API, nunca con `prefers-reduced-motion`). Los movimientos con botones siguen con el deslizamiento FLIP de WP-08. Motivo medido: mientras corre una transicion el navegador manda los toques a la instantanea de la pagina; con 4 toques en cuadros consecutivos sobre filas independientes solo el primero cambio la lista (3 de 4 perdidos), con FLIP los 4 llegan.
7. **Vista previa** (`PreviewMap.render`): los marcadores de la ciudad se conservan por clave de lugar y solo se repinta el numero de los que cambiaron (antes se reconstruian todos).

## Medido

Toques para mover un lugar 5 posiciones, 390x844:

| camino | resultado | etiqueta |
|---|---|---|
| menu (antes) | 10 toques (More, Move down, por 5) | medido (WP-00) |
| arrastrar el asa, sin modo | 1 gesto | medido: toques CDP en Chromium (`mobile-reorder`), no en iOS |
| modo Reordenar con botones | 5 toques (7 con entrar y Listo) | medido: la prueba los cuenta |

Rendimiento (`perf-editor`, 20 filas, CPU 6x, mediana de 5; maquina compartida y ruidosa, de 2 a 14 de carga): telefono reordenar 84 ms, borrar 106 ms (objetivo 150: cumple). Escritorio con la vista previa visible: reordenar 124 ms, borrar 186 ms (borrar no cumple 150). El cambio de marcadores, A/B intercalado en 2 rondas: tiempo total de tareas largas (reordenar, borrar, deshacer, More) 713 y 564 ms antes, 636 y 457 ms despues; la latencia por clic quedo dentro del ruido (reordenar 157-204 antes, 122-183 despues). Es un coste menor, no una mejora probada de un paso; el resto del coste de borrar en escritorio no es de los marcadores y queda abierto.

Bundle (build como CI): JS de `trip-edit.html` 153898 a 155827 B, CSS 23295 a 23379; el modo es un chunk aparte (JS 1.7 KB, CSS 0.8 KB gzip, texto 0.24 KB). Techos subidos con nota fechada: JS total 400200 a 404500, CSS total 40900 a 41800, JS de trip-edit 155500 a 157400, CSS de trip-edit 23700 a 23800.

## Estados

- Un lugar o ninguno: no hay boton de modo. Offline: el chunk del modo lo guarda el service worker; si no cargo, se dice "No se pudo cargar el modo reordenar. Usa Mas y despues Subir o Bajar" y el menu sigue.
- Error de guardado y sesion caducada: iguales que al reordenar con botones (la cola y el indicador "Saved" no cambian).
- Arrastrar a la pestana de otro dia sigue moviendo con el deshacer del snackbar.
- Reduced motion: sin transicion ni deslizamiento. Claro y oscuro: mismos tokens; la prueba de auditoria corre en los dos.

## Accesibilidad

WCAG 2.5.7: menu y botones intactos. 2.5.8 / lupa: todos los objetivos del modo de 44 px, reflujo a 320 y 195 px sin desplazamiento horizontal (`mobile-reorder`). 2.5.3: el nombre del asa empieza con la palabra visible. Teclado: asa enfocable, Espacio/Enter/flechas/Escape, regiones vivas con posicion; el foco vuelve al interruptor al salir; el modo no atrapa el foco.

## Interruptor y marcha atras

`VITE_FEATURE_REORDER_MODE=false|0|off|no` (compose `FEATURE_REORDER_MODE`, `.env.example`, Dockerfile ARG): sin el, el asa son los puntos de antes, no hay boton, no hay Espacio ni desplazamiento en bordes, y `PreviewMap` sigue con el diff de marcadores (es un cambio interno). Verificado: un build con el interruptor apagado pasa `mobile-touch`, `mobile-editor-*`, `mobile-lens-guards` y `trip-edit-resilience` y no tiene el boton. Marcha atras completa: `git revert -m 1` del PR (un solo PR).

## No cubierto

- Arrastre y toque reales en iOS Safari y en Android reales (solo Chromium con toques CDP; `mobile-reorder` no esta en la lista de `mobile-webkit` del CI y un intento local con WebKit no arranco: sin probar en WebKit): `DEVICE-CHECKLIST.md`, fila "Reordenar con arrastre".
- Mover a otro dia en el modo (sigue arrastrando a la pestana del dia); reordenar ciudades (WP no lo pide).
- El borrado en escritorio con la vista previa sigue por encima de 150 ms.
- Retrasar la transicion de vista a una animacion que no bloquee toques: no hay API para ello.

## Lupa mobile

1. Recorrido U53 (N08): 1 gesto o 5 toques (7 con entrar y salir), medido. 2. Zona del pulgar: barra del modo sobre la barra inferior, no usa teclado. 3. Estados: arriba. 4. Alternativas y reflujo: botones para cada gesto, 44 px, 320 y 195 px. 5. Datos: ninguno nuevo. 6. Nada repetido: el boton del modo solo esta en la linea del dia; el asa dice "Reordenar" solo en filas anchas. 7. Fila en `COVERAGE.md` (U53, N08).
