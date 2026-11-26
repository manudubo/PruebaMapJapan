# WP-15: hoja anclable lista + mapa (prototipo con puerta)

Paquete WP-15 de `PLAN.md` (Ola D), hecho el 2026-11-24 sobre `main` en `43bf3306` (mergeado con `64f8abe5`). Evidencia: P1, P2, F7 (`research/01`, `research/02`: en un telefono la lista y el mapa nunca se ven juntos), gestos del navegador en `research/05`. Decisiones del dueno: 6 (prototipo con puerta, 2026-11-14) y 12 (apagado por defecto, 2026-11-24, ver `PLAN.md` seccion 7). Interruptor de build `VITE_FEATURE_MAP_SHEET` (por defecto activo = se respeta el parametro) y activacion por URL `?layout=sheet`. Prueba: `tests/e2e/mobile-map-sheet.spec.ts` (proyectos `mobile` y `mobile-android`), `frontend/tests/map-sheet.test.ts`.

**Estado honesto: la puerta (iPhone Safari, Android Chrome, Samsung Internet reales) NO esta pasada y ningun agente ni CI puede pasarla.** Lo de abajo separa lo automatizado de lo que solo el dueno puede decidir en el telefono.

## Que se entrega

1. **Apagado por defecto.** Sin parametro, el editor es el de siempre (pestanas Plan | Map). Los specs existentes pasan sin cambios con la opcion ausente (es la prueba de que el defecto no cambio).
2. **Como probarla (el dueno).** Abrir cualquier URL del editor de una ciudad con `&layout=sheet`, por ejemplo `https://TU-FRONTEND/trip-edit.html?tripId=ID&layout=sheet#city/IDDESTINO` (en el respaldo de GitHub Pages, `https://manudubo.github.io/PruebaMapJapan/trip-edit.html?...`). Se recuerda mientras dure la sesion del navegador (`sessionStorage`), asi que moverse dentro del editor no la pierde. **Para volver: `&layout=tabs`** (o cerrar la pestana). Solo en telefono vertical (hasta 639 px, no horizontal corto) y solo en la vista de una ciudad; en tableta, escritorio y horizontal corto no hace nada.
3. **Interruptor de build.** `VITE_FEATURE_MAP_SHEET=false|0|off|no` (compose `FEATURE_MAP_SHEET`, `.env.example`, ARG del Dockerfile, `docs/SELF-HOSTING.md`): quita el camino de codigo; el parametro se ignora y no se descarga nada. Modulo `modules/mapSheetFlag.ts`, igual que `reorderModeFlag.ts`.
4. **Codigo perezoso**: `pages/trip-edit/ui/mapSheet.ts` + `styles/trip-edit-sheet.css` + area de texto `mapsheet` (en y es con voseo). `app.ts` solo comprueba el interruptor y la URL y hace `import()` cuando toca.

## Las tres posiciones

El mapa pasa a ocupar el area entre la barra fija de pasos y la barra inferior (o el teclado: `max(--jp-bottomnav-h, --jp-kb)`); la hoja es la lista del dia (el `#te-view` del editor, movido, no reconstruido) anclada abajo:

| posicion | alto | que se ve | lista |
|---|---|---|---|
| cerrada | la fila del asa (57 px) | dia, cantidad de lugares y los botones Subir y Bajar | no es alcanzable (`inert`) |
| mitad | cerca del 50 % del area | el mapa arriba con su atribucion y +/- sobre la hoja, y la lista debajo | **no desplaza** bajo el dedo |
| completa | el area menos una franja de mapa de 104 px | la franja deja a la vista los botones +/- del mapa | desplaza dentro de la hoja |

Desviaciones del texto del plan, con motivo: (a) completa no tapa el mapa entero para que **+/- sigan al alcance en cada posicion** (regla dura de la puerta); (b) en la hoja el orden visual pone primero la fila de la ciudad, los chips de dia y los lugares, y despues las fechas, los detalles de la ciudad y el hotel (CSS `order`; el orden del codigo fuente no cambia), porque con las fechas delante el primer lugar quedaba bajo el pliegue a mitad. Costo: el orden de tabulacion de esos tres bloques difiere del visual solo en este modo opcional (WCAG 2.4.3, a revisar en la puerta); (c) en este modo se oculta la cabecera del sitio (`travel-nav`: solo marca y tema) para que el area quepa; el cambio de tema sigue en la cuenta; (d) el asa abre y cierra con un toque y Subir/Bajar escalonan: son dos controles, el asa es el objeto natural a arrastrar y Subir/Bajar la alternativa de un solo puntero (WCAG 2.5.7), con palabras visibles (no solo flechas).

## Reglas de gestos (la puerta)

- Solo la fila del asa tiene `touch-action: none` y empieza un arrastre (eventos de puntero; `setPointerCapture` solo cuando el dedo ya se movio mas de 6 px; `pointercancel` devuelve la hoja a su posicion; al soltar va a la posicion mas cercana y un lanzamiento rapido va al menos una posicion en su sentido). Un arrastre del asa nunca mueve el mapa.
- La lista usa `overscroll-behavior: contain`; a mitad y cerrada no desplaza (`overflow-y: hidden`, `touch-action: pan-x`, que deja los chips de dia deslizar de lado); completa desplaza con `touch-action: pan-y`.
- La pagina no desplaza en este modo (`html { overflow: hidden; overscroll-behavior: none }`, sin jalar para recargar): la hoja y el mapa llenan la pantalla. Es el mismo patron que el mapa expandido (`map.css`), sin `position: fixed` sobre alturas de `vh`: el escenario se ancla por `top` (medido bajo los pasos con un `ResizeObserver`, asi que un aviso arriba lo empuja) y `bottom` (barra inferior o teclado).
- El mapa recibe sus toques sin tocar: como la pagina ya no desplaza, el mapa pasa a "interaccion completa" (`setFullInteraction`, la misma API de `mapExpand.ts`): un dedo mueve, dos dedos acercan, doble toque acerca; +/- y la atribucion nunca quedan bajo la hoja (`.leaflet-bottom` se sube con `--te-sheet-h`; completa deja la franja de arriba).
- Sin animacion con `prefers-reduced-motion`; mientras el dedo esta sobre ella tampoco; un cambio de tamano del escenario (teclado, giro) no desliza.

## Teclado, lector de pantalla y Atras

- Asa = boton (`aria-expanded`, `aria-controls`), nombre "{dia} · {n lugares}, lista del dia, abierta a la mitad" (empieza con el texto visible, 2.5.3); la hoja es una region con nombre. Flechas arriba/abajo en la fila del asa escalonan; Escape baja una posicion (en un campo, Escape es del campo); cada cambio se anuncia ("Lista del dia abierta del todo.").
- Un campo de la lista que recibe foco lleva la hoja a completa; con teclado la hoja termina sobre el teclado y el campo se desplaza a la vista (`scrollIntoView` al cambiar el escenario, como lo hace un telefono real).
- **Atras del navegador:** abrir a mitad empuja una entrada de historial y a completa otra (`history.state = { teSheet: n }`); Atras baja una posicion (completa, mitad, cerrada) y solo despues sale de la pagina; cerrar con la interfaz (`history.go(-n)`) saca esas entradas, asi que abrir y cerrar muchas veces no hace mas dificil salir (probado: 4 vueltas y un solo Atras sale). Delante: Adelante restaura la posicion. Al entrar en otra vista del editor las entradas quedan atras y la hoja empieza de cero; llegar por Atras a una entrada con estado restaura su posicion. Limite conocido: si se llega por Atras a una entrada sin estado, la hoja nace cerrada (no empuja entradas nuevas para no borrar el Adelante).

## Comportamiento con el resto del editor

- Elegir el numero de un lugar a mitad centra su marcador en la parte visible del mapa (no bajo la hoja) y abre su globo sin moverse de mitad; a completa baja a mitad primero. Tocar un marcador sube una hoja cerrada a mitad y lleva su fila a la vista.
- "Drop a pin" baja la hoja a cerrada (todo el mapa recibe el toque) y la devuelve a su posicion al colocar o cancelar. Mientras se coloca el pin la hoja no recibe toques (Cancelar esta en el aviso del propio mapa) y la atribucion no se desliza: un toque temprano, mientras la hoja aun baja, caia sobre la hoja, sobre su fila del asa o sobre el enlace de la atribucion y el pin no se colocaba (fallo intermitente hallado al apilar la cadena; ahora hay una prueba que frena la animacion para que ocurra siempre). El mapa se encuadra con margen inferior igual a la hoja, para que los marcadores no queden debajo.
- Modo Reordenar (WP-14) y la fila de confirmacion de WP-13: verificados dentro de la hoja (la barra del modo queda sobre la barra inferior; la fila de confirmacion queda dentro de la lista visible).
- Estados: lenta, el contenido de la hoja es el de siempre (esqueleto y aviso de WP-01 no cambian); dia vacio, el asa dice "no hay lugares todavia" y la lista muestra su aviso con la busqueda para anadir; error de guardado, sin red y sesion caducada: los avisos de arriba empujan el escenario hacia abajo (medido con un aviso de prueba); sin red, el mapa muestra el aviso de teselas de siempre sobre la hoja y la lista sigue; la sesion caducada no tiene prueba propia (es el aviso de WP-03, sin cambios).

## Medido

| que | antes | despues | etiqueta |
|---|---|---|---|
| Toques para ver lista y mapa a la vez, 390x800 | imposible (dos pestanas; 1 toque cambia de una a otra) | 0 (abre a mitad) | medido (`mobile-map-sheet`) |
| Alto del mapa visible con la lista a la vista | 0 px de mapa con la lista | 50 % del area (mitad) | medido |
| Toques para pasar de lista a mapa | 1 | 1 (asa) o 1 arrastre | medido |
| Bundle (build como CI) | total JS 417462, CSS 42996, `trip-edit.html` JS 157893 | JS 421786 (+4324), CSS 44097 (+1101), `trip-edit.html` JS 158964 (+1071) | medido |

Bundle: el codigo de la hoja es 2954 B gzip (JS) + 1130 B (CSS) + 257 B de texto, todo perezoso; el crecimiento de la pagina (+1071 B) es el interruptor, la lectura de la URL, los ganchos en `app.ts` y el margen del mapa en `previewMap.ts`. Techos subidos con nota fechada: JS total 421700 a 426100, CSS total 43500 a 44600; `trip-edit.html` JS (159500) no cambia, con 536 B de holgura.

## Que esta automatizado y que SOLO prueba la puerta

Automatizado (Chromium con toques CDP reales, `mobile` y `mobile-android`, 5 repeticiones sin falla en `mobile`; WebKit local para lo que no usa CDP): apagado por defecto y persistencia de la opcion; tableta y horizontal corto sin hoja; posiciones y objetivos de 44 px; asa, botones, flechas, Escape; Atras y Adelante sin crecimiento de historial; deslizar la lista a mitad no mueve pagina, hoja ni lista; completa desplaza dentro y la pagina no; un dedo en el mapa lo mueve; arrastrar el asa ajusta la hoja y no mueve el mapa; pellizco acerca; +/- sin nada encima y con toque en cerrada, mitad y completa; atribucion sobre la hoja; marcador y numero; Drop a pin; Reordenar y fila de confirmacion; teclado de 336 px; 390, 320 y 195 px sin desplazamiento horizontal; oscuro; esquinas cuadradas y sin emojis; movimiento reducido.

**Lo que ningun agente puede probar** (es la puerta): como se comporta el desplazamiento y el gesto en WebKit real de iOS (la barra de URL dinamica, el rebote, el gesto de volver de Safari desde el borde, `overflow: hidden` en `html`, que iOS a veces ignora), en Chrome real de Android (jalar para recargar, `touch-action` con pantalla tactil real) y en Samsung Internet (su barra inferior, el modo oscuro forzado); latencia del arrastre en un telefono de gama baja; el teclado real. WebKit de escritorio local no sustituye a iOS.

## Guion en dispositivo (iPhone Safari, Android Chrome, Samsung Internet)

Con un viaje de prueba de 2 ciudades y un dia de 6 o mas lugares. Abrir `trip-edit.html?tripId=ID&layout=sheet#city/IDDESTINO`. Para cada punto: PASA o FALLA (video corto si falla).

| # | que hacer | debe pasar |
|---|---|---|
| 1 | Cargar la pagina | la hoja aparece a mitad, el mapa arriba con +/- y la atribucion visibles sobre ella; la pagina no se mueve |
| 2 | Deslizar el dedo arriba y abajo sobre la lista a mitad (10 veces) | no se mueve la pagina, ni la hoja, ni la lista; no sale el gesto de recargar; las barras del navegador no se esconden y reaparecen a saltos |
| 3 | Arrastrar el asa hacia arriba y soltar; luego hacia abajo hasta cerrada | la hoja sigue al dedo, se asienta en la posicion mas cercana, el mapa no se mueve |
| 4 | En completa, deslizar la lista | la lista desplaza dentro de la hoja; la pagina y el mapa no se mueven; al llegar al final no rebota la pagina |
| 5 | En cerrada y en mitad: un dedo sobre el mapa, pellizco, doble toque, +/- | mueve, acerca; +/- responden; ninguno pasa por la hoja |
| 6 | Tocar un marcador con la hoja cerrada | sube a mitad y la fila se ve |
| 7 | Tocar el numero de un lugar a mitad | el mapa centra el marcador sobre la hoja y abre su globo |
| 8 | "Drop a pin" y tocar el mapa | la hoja baja, el pin cae donde se toco, la hoja vuelve |
| 9 | Boton Atras (o gesto del sistema) con la hoja en completa, luego mitad, luego cerrada | baja una posicion cada vez; a la cuarta sale de la pagina; el gesto de borde de Safari no abre la pagina anterior antes de tiempo |
| 10 | Tocar un campo de la lista | la hoja pasa a completa y el campo queda sobre el teclado |
| 11 | Girar a horizontal y volver | la hoja desaparece en horizontal corto y vuelve en vertical sin perder lo escrito |
| 12 | Samsung Internet con modo oscuro forzado | texto legible, asa visible |

**Pasa** si los 12 puntos pasan en los 3 navegadores. **Falla** si un solo punto de 2, 3, 4, 5 o 9 falla en cualquiera de ellos (son los de robo de scroll y choque con Leaflet); los demas se abren como defectos de WP-15 sin cerrar la puerta.

## Procedimiento de decision (si / no)

1. El dueno prueba los 3 navegadores con el guion y registra PASA o FALLA por punto (`DEVICE-CHECKLIST.md`, fila "Hoja anclable").
2. **Si todo pasa:** pedir el cambio de defecto. Hoy implica (a) invertir la lectura en `modules/mapSheetFlag.ts` (activa salvo `layout=tabs`, y el nombre de la opcion guardada) y su prueba; (b) mover los specs que asumen las pestanas (`mobile-editor-*`, `mobile-reorder`, `mobile-add-place`, `mobile-touch`, `mobile-lens-guards` y los `real-stack-*` que abren la ciudad en telefono) a la hoja o fijarles `layout=tabs`; (c) rehacer la prueba de CLS en el editor y de rendimiento con la hoja; (d) la tabla de `PLAN.md` decision 12. Es un PR propio, no un cambio de configuracion.
3. **Si falla algo:** se queda el conmutador Plan | Map, que ya existe y es el de menor riesgo (abajo). Se borra la ruta de codigo con `git revert -m 1` de este PR, o se deja apagada.

## La alternativa de menor riesgo (Plan | Map) ya existe

El editor ya trae dos pestanas en el telefono. Verificado (medido, `mobile-map-sheet`): dos botones con nombre en palabras, de 44 px (183x44 a 390 px), el elegido marcado con `aria-selected` (lo lee el lector de pantalla) mas color y subrayado, y el mapa conserva su vista (centro y zoom) al cambiar y volver. "Drop a pin" ya lleva al mapa y regresa (WP-06).

**Huecos que NO se corrigieron, a proposito:** (a) cambiar de pestana pierde el desplazamiento de la lista (medido: de 420 px a 0). Se probo guardarlo y devolverlo, y se descarto: la barra de pestanas no es fija (WP-06 decidio no gastar otros 44 px de un viewport de 740), asi que para tocarla la persona ya subio la lista y lo que se guardaria es "arriba"; arreglarlo de verdad exige fijar esa barra, un cambio visible que no es de menor riesgo. (b) El estado elegido se marca con color y subrayado ademas de `aria-selected`, no con una palabra extra ("Plan, seleccionado"). Si la puerta falla, estos dos huecos son el trabajo pendiente de la alternativa; no se anadio un tercer control.

## Marcha atras

Un solo PR, `git revert -m 1`. Sin revertir: no pasar `layout=sheet` (o `layout=tabs`), o construir con `FEATURE_MAP_SHEET=false` (`update.sh` reconstruye el frontend). Los cambios fuera del camino perezoso son pequenos e inocuos sin la opcion: `PreviewMap.setBottomInset`, `refit`, el margen de `fitBounds` (0 sin hoja) y `history.replaceState(history.state, ...)` (igual que `null` sin hoja) en `app.ts`.

## Lupa mobile

1. Recorrido U58 (N14): 0 toques para ver lista y mapa a la vez (medido); 1 toque o arrastre para cambiar de posicion. 2. Zona del pulgar: asa y botones en la franja inferior sobre la barra inferior; con teclado la hoja termina sobre el teclado (probado con `--jp-kb` de 336 px, simulado). 3. Estados: arriba. 4. Alternativas y reflujo: Subir/Bajar, flechas, Escape, asa por toque; objetivos de 44 px; 320 y 195 px sin desplazamiento horizontal (medido). 5. Datos: ninguno nuevo; solo `sessionStorage` con la opcion de diseno. 6. Nada repetido: Subir/Bajar y el toque del asa no se repiten con otra parte de la pantalla; el modo oculta la cabecera del sitio. 7. Filas U58 y N14 en `COVERAGE.md`.
