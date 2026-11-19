# WP-06: editor, lo importante primero

Paquete WP-06 de `PLAN.md` (Ola B). Hecho el 2026-11-18 sobre `main` en `38ee6609` (ya traia WP-00, 01, 02, 03, 04, 05, 09 y 18). Evidencia: F1, F3, F6, F7, F9 (`research/01`). Filas de `COVERAGE.md` que toca: U48, U49, U51, U52, U57, U59, U61, U74. Prueba: `tests/e2e/mobile-editor-first-screen.spec.ts` (proyectos `mobile` y `mobile-android`, 390x844 y 360x740).

## Que cambio

Solo en telefono vertical (hasta 639 px, donde se ven las pestanas Plan | Map y la barra inferior; el horizontal corto queda como estaba). Todo el CSS nuevo esta en un bloque por archivo, con la misma consulta de medios; quitarlo devuelve el diseno anterior (ver Reversion).

| zona | antes | ahora |
|---|---|---|
| fila del titulo (`.te-bar`) | tres filas que se envuelven: "My trips" + nombre, estado de guardado, "View trip"; 124 px, no fija | una sola fila fija de 44 px arriba: nombre del viaje y estado de guardado (`position: sticky`, fondo opaco, texto con elipsis). "My trips" y "View trip" ya no se dibujan en el telefono (principio 9, abajo) |
| barra de pasos (`.te-steps`) | en el flujo; tras trabajar abajo cambiar de paso costaba 3 deslizamientos | fija bajo la fila del titulo (44 px + 8 de aire); un toque cambia de paso desde cualquier punto de la pagina |
| ciudad: "All destinations" y el nombre | dos bloques (44 + 33 px) | una fila (`.te-city-top`, `display: contents` fuera del telefono) |
| ciudad: chips de dia | 2 o 3 filas envueltas (94 px con 5 dias) | una fila que se desliza de lado; el dia activo se centra solo (`centreActiveChip`) |
| separaciones del editor | 16 px entre bloques | 12 px entre bloques (`.te-view`), 0 entre pestanas y pasos |
| "Drop a pin" | cambia a la pestana del mapa pero conserva el scroll: el mapa quedaba en y=-490 | el scroll vuelve arriba (`app.ts`, `pickOnMap`): el mapa y su pista ("Click the map to drop a pin", con Cancel) quedan a la vista |
| resultados de busqueda de lugar y hotel | terminaban bajo un teclado de 336 px (lugar 565, hotel 716, limite 508) | `modules/aboveKeyboard.ts`: con `--jp-kb > 0` la pagina sube lo que falta (sin pasar de la barra fija) y lo que aun no cabe se quita de la altura de la lista, que desplaza por dentro; se repite si el teclado llega despues de los resultados |
| "Add expense" | al final del formulario, y=890 de 844 con teclado | la fila de botones del formulario es `sticky` con `bottom: max(--jp-bottomnav-h, --jp-kb)`: queda sobre el teclado mientras se llena el formulario |

## Medicion (antes en `main` `38ee6609`, despues en esta rama; compilacion de CI, Chromium)

| metrica | viewport | antes | despues |
|---|---|---|---|
| primera fila de lugar, y del documento (sin desplazar) | 390x844 | 755 | 546 (objetivo < 600) |
| idem | 360x740 | 755 | 546 (la barra inferior empieza en 683: la fila entera, 98 px, cabe) |
| "Saved" visible tras 13 tareas de edicion | 390x844 | 5 de 13 | 13 de 13 (objetivo >= 12) |
| idem | 360x740 | 3 de 13 | 13 de 13 |
| fondo de los resultados de lugar con teclado de 336 px (limite 508 / 404) | 390x844 / 360x740 | 565 / 531 | 500 / 396 |
| fondo de los resultados de hotel con teclado de 336 px | 390x844 / 360x740 | 716 / 612 | 500 / 396 |
| fondo de "Add expense" con teclado de 336 px (limite 508 / 404) | 390x844 / 360x740 | 890 / 838 (sin desplazar el campo) | 500 / 396 |

Las 13 tareas (`TASKS` en la prueba): anadir lugar por busqueda, soltar un pin, renombrar un lugar, poner hora, escribir nota (Details), subir/bajar (More), color del dia, marcar alternativa, poner hotel, renombrar hotel, titulo del dia, fecha de salida, renombrar la ciudad. Son equivalentes de T23-T31 de `research/01`, no las mismas 13: borrar y quitar hotel salen porque se confirman tras la ventana de deshacer, y mover a otro dia porque el fake de la API no modela `/move`. "Visible" quiere decir: el estado cabe entero en el viewport, por encima de la barra inferior, y `elementFromPoint` en su centro es el propio estado (nada lo tapa). La prueba abre una pagina nueva por tarea.

Con un teclado simulado (`--jp-kb` por `__setKeyboard`), no real: el stand-in no desplaza el campo en foco como hace un telefono; en la prueba de "Add expense" la prueba hace ese desplazamiento ella misma.

## Principio 9 y la lupa

- La fila del titulo no repite la barra inferior: "My trips" (enlace atras) es el item My Trips de la barra; se quita en telefono. "View trip" del encabezado se quita en telefono: el paso Share ya ofrece "View trip" (`#view-trip`) y la barra ofrece My Trips. Desde 640 px sigue todo.
- "All destinations" se queda: lleva a la lista de ciudades de la ruta y ningun otro control de la pantalla lo hace con ese texto (el paso Route de la barra de pasos es el estado actual, no el mismo gesto dentro de una ciudad). Es el unico punto donde el pulgar vuelve a la lista.
- Nada nuevo en el telefono repite Home, Search o Account.

## Que puede dar por hecho WP-07 (fechas y alta rapida)

- `.te-bar` (44 px) y `.te-steps` quedan fijas arriba: el alto fijo total es `--te-bar-h` (44) + el de la barra de pasos (52 con el aire); cualquier superficie del editor que se ancle arriba debe empezar en `calc(var(--jp-safe-top, 0px) + var(--te-bar-h))` (ya lo hace `.te-banners`). No agregar una tercera fila fija.
- Las fechas de llegada y salida (`#dest-start`, `#dest-end`, `.te-dates`) no se movieron de sitio ni de id: siguen justo bajo la fila "All destinations" + nombre. Los atajos de duracion de WP-07 pueden ir en esa fila o bajo ella; contar con unos 44 px mas antes de la primera fila de lugar (hoy y=546 en 390x844, tope del plan 600).
- Los chips de dia son una sola fila con desplazamiento lateral (`.te-days`, `overflow-x: auto`); un elemento nuevo junto a ellos debe respetar eso.
- La fila de botones de un formulario que deba verse sobre el teclado usa el patron de `.te-actions--sticky` (`budget.css`).
- Para listas que se abren bajo un campo, `fitAboveKeyboard(list, field)` (`modules/aboveKeyboard.ts`).

## Limites honestos (no verificado)

- Teclado real de iOS o de Android, barras del navegador de Safari y comportamiento de `position: sticky` cuando iOS desplaza la ventana visual al teclear: solo se probo con el stand-in del repo (`DEVICE-CHECKLIST.md`, Ola B).
- WebKit: no se corrio.
- La pestana Plan | Map no es fija (solo lo son el titulo con el estado y la barra de pasos): un cuarto bloque fijo costaria otros 44 px de un viewport de 740. "Drop a pin" ya lleva al mapa solo; el mapa junto a la lista es WP-15.
- Un banner del editor (error de guardado, sin red) se fija bajo la fila del titulo y tapa la barra de pasos mientras dura.

## Reversion

Borrar el bloque `WP-06` de `trip-edit.css`, de `trip-edit-activity.css` y de `budget.css` devuelve el diseno anterior en CSS; los cambios de marcado son inocuos sin esas reglas (`.te-city-top` es `display: contents`; `te-actions--sticky` solo tiene regla en ese bloque). Los dos cambios de TypeScript son pequenos y aislados: `window.scrollTo` en `pickOnMap` (`app.ts`) y `fitAboveKeyboard` en `placeBox.ts` (no hace nada sin teclado).
