# WP-13: anadir lugar con valor por defecto

Paquete WP-13 de `PLAN.md` (Ola D), sobre `main` en `dff9b4f3` (Olas A, B y C ya integradas). Filas de `COVERAGE.md`: U48, U49, N09. Evidencia de origen: P3, P4, P9 (`research/02-leader-benchmark.md`), F3, decision 4 del dueno (geolocalizacion solo bajo gesto, calculada en el telefono, sin enviar).

## Que cambia

Solo el editor (`trip-edit.html`, vista de una ciudad), detras del interruptor `VITE_FEATURE_ADD_DEFAULT` (por defecto activo).

1. **Dia por defecto.** Un lugar elegido en la busqueda (o en una sugerencia, un enlace o "Cerca de mi") se anade al **dia en pantalla** de la ciudad, y la ciudad se abre en el **ultimo dia editado** de ese viaje en ese telefono (si es un dia de esa ciudad; si no, el primer dia con lugares, y si no hay, el primero: el comportamiento de antes). "Editado" es: anadir un lugar, cambiar su dia o escribir en uno de sus campos. Un enlace con `#city/<id>/<fecha>` manda sobre el recuerdo. El campo de busqueda dice siempre a que dia va ("Add a place to Tue 3 Mar"). Se guarda en `localStorage` (`travelmap.addplace.lastDay.<tripId>`, una fecha ISO), **solo en el dispositivo, sin cambio de servidor**, y se borra al cerrar sesion (`USER_STORAGE_PREFIXES`). Si el almacenamiento esta bloqueado no se recuerda nada y rige el valor de antes.
2. **Fila de confirmacion** (`#added-row`) justo bajo el campo de busqueda: "Added Kinkaku-ji to Tue 3 Mar." con **Change day** y **Undo**. Su texto es una region `role="status"` siempre presente (se lee al llenarse; la voz compartida `announce()` no se usa para un alta, asi que se dice una sola vez). *Change day* abre una lista de los otros dias de la ciudad (botones de 44 px); elegir uno mueve el lugar, muestra ese dia (y pasa a ser el ultimo editado) y la fila dice "Moved ...". *Undo* quita el lugar. La fila se retira sola a los 15 s (se pausa mientras haya foco o dedo en ella, como la barra de deshacer de WP-04), cuando se edita el lugar nuevo (para que Undo nunca borre trabajo ya hecho) o cuando el lugar desaparece. Una ciudad de un solo dia no ofrece *Change day*. Sin barra de deshacer doble: el movimiento desde la fila es `silent` (se envia ya, sin ventana propia), porque la fila ya tiene su Undo (principio 9).
3. **Undo de verdad** (`EditorStore.undoAdd`, `SaveQueue.cancel`). El lugar sale de la lista. Si su alta **no salio** (sin red, o en cola detras de otras llamadas) se sacan de la cola de guardado la llamada de alta, las ediciones y movimientos que se hubieran encolado despues, y la fila de dia creada solo para alojarlo (si sigue sin enviar, vacia y sin titulo): **no queda ningun cambio esperando** y nada llega al servidor. Si el alta esta en vuelo o ya llego, se encola un borrado detras (con el id que dio el servidor). Los cambios escritos y aun en el temporizador de 600 ms tambien se descartan.
4. **"Paste a Google Maps link"** (boton junto a "Drop a pin"): un toque lee el portapapeles (el toque es el gesto que el navegador exige) y, si hay un enlace con coordenadas, anade el lugar con el nombre y el pin del enlace y su URL canonica como "View on Maps". Sin portapapeles accesible, o sin enlace, una frase dice que hacer (pegarlo en el buscador). **Nunca se sigue un enlace**: un enlace corto (`maps.app.goo.gl`, `goo.gl/maps`) solo lo resuelve el servidor de Google y el navegador no puede leerlo entre origenes; se explica como obtener el enlace largo. No hay llamadas nuevas a terceros ni al nuestro. El lector (`modules/googleMapsLink.ts`) comprueba el host en la URL ya analizada (no una subcadena del texto), acepta `/place/Nombre/@lat,lng` con el pin `!3d!4d` por encima del centro, `@lat,lng`, `q`/`query`/`ll`/`center`/`destination`, coordenadas en la ruta, dominios de pais (`google.co.jp`, `google.com.ar`), el texto de "Compartir" (nombre + salto de linea + enlace), rechaza esquemas ajenos, hosts parecidos, credenciales y coordenadas fuera de rango, y la URL que se guarda es https canonica de a lo sumo 1000 caracteres. El mismo lector se instala en el campo de busqueda de lugares (no en el de hoteles ni el de reubicar la ciudad), asi que pegar el enlace alli da el mismo resultado; con el interruptor apagado queda el lector de antes.
5. **"Near me"** (solo si el navegador tiene geolocalizacion): el primer toque **solo abre el motivo** ("Used once to put a pin where you are. Not stored or sent. If you add the place, its pin is saved with it, like a pin you drop on the map." las mismas frases de WP-11, `queue.add.reason`/`reason2`, y los mismos cuatro fallos); el segundo toque, "Use my location", hace **una** lectura (`locateOnce` de WP-11: `maximumAge: 0`, 12 s) y anade un pin "Pinned place" en el dia en pantalla y lleva el cursor a su nombre. La lectura se calcula en el telefono, no se guarda, no va en URL ni eventos; sale solo como `lat`/`lng` del lugar, como un pin marcado en el mapa. Nada se pide al cargar.
6. Textos en un area nueva `addplace` (ingles y espanol con voseo, chunk perezoso); las frases de ubicacion son las del area `queue` de WP-11 (un solo lugar para el texto).

## Medicion

Toques **despues de la busqueda** (contador de `pointerdown` en el navegador, `tests/e2e/mobile-add-place.spec.ts`; **medido**, Chromium con perfil de iPhone y de Pixel; el texto de la busqueda se teclea, no cuenta):

| tarea | toques | |
|---|---|---|
| anadir al dia en pantalla (valor por defecto) | 1 | medido |
| anadir y moverlo a otro dia (Change day + el dia) | 3 | medido; cumple el criterio (<= 3) |
| anadir y deshacer | 2 | medido |
| pegar un enlace de Google Maps | 1 | medido (con el portapapeles permitido) |
| "Cerca de mi" | 2 (mas el aviso del sistema) | medido con el permiso concedido; el aviso real del sistema no se ve en e2e |
| antes de este paquete: anadir al dia en pantalla / a otro dia | 1 / 4 o mas (elegir el dia, buscar, elegir resultado; o anadir y luego "Move to day" por fila: tocar el selector, elegir) | estimado |

Tamanos (gzip, build de CI, ver el PR para la tabla): el codigo nuevo es un chunk perezoso (`addPlace`, ~3.3 KB, mas el area de texto ~0.4 KB y ~0.5 KB de CSS); en el arranque de `trip-edit.html` solo entran el interruptor, la memoria del dia, el gancho de carga y `undoAdd` (+1126 B).

## Estados, privacidad y lupa mobile

- **Estados**: sin dias (la ciudad sin fechas oculta el compositor, como antes); busqueda lenta o fallida (sin cambio, el mensaje de siempre); portapapeles bloqueado o vacio, enlace corto, enlace sin coordenadas, ubicacion denegada/no disponible/agotada/sin soporte (una frase cada uno, y el campo de busqueda sigue); sin red (el alta queda en la cola de guardado y *Undo* la retira entera); el chunk no carga (se queda el campo de antes y el anuncio compartido).
- **Datos del usuario**: el ultimo dia editado (una fecha por viaje, solo en este navegador, borrado al cerrar sesion); la ubicacion no se guarda (un test mira `localStorage` y `sessionStorage`); el portapapeles se lee solo al tocar el boton y su contenido no se guarda ni se envia salvo como el lugar anadido.
- **Lupa**: recorrido de 1 a 3 toques; los botones estan bajo el campo, en la zona de pulgar de la pantalla del editor (la fila de confirmacion queda junto al campo, que mantiene el teclado a la vista con el patron de WP-06); objetivos de 44 px, sin desborde a 390, 320 y 195 px con la fila, la lista de dias y el panel de ubicacion abiertos, contraste en claro y oscuro, sin animacion con movimiento reducido, esquinas rectas, sin emojis (`ui-*`); cada accion una vez en la pantalla.

## Interruptor y reversion

- `VITE_FEATURE_ADD_DEFAULT`: `false`, `0`, `off`, `no` lo apagan (`src/modules/addPlaceFlag.ts`). En el servidor propio, `FEATURE_ADD_DEFAULT=false` en `deploy/selfhost/.env` y reconstruir el frontend (`./scripts/update.sh`; Dockerfile ARG, `docker-compose.frontend.yml`, `.env.example`, como `FEATURE_CHANGE_QUEUE`). Apagado: ciudad abierta como antes, sin fila, sin botones nuevos, sin recuerdo del dia, sin cargar el chunk, anuncio compartido, lector de enlaces de antes (probado en `add-place-ui.test.ts`).
- No hay servicio de flags en tiempo de ejecucion: apagar es reconstruir.
- **Revertir el paquete**: `git revert -m 1` del merge. No hay migracion ni cambio de backend; una clave `travelmap.addplace.lastDay.*` en un telefono queda sin uso.
- Cambios compartidos que quedan aunque se apague (inertes sin la fila): `SaveQueue.cancel`, `EditorStore.undoAdd` y la opcion `silent` (no se usan), el gancho `setLinkReader` de `PlaceSearch` y el mensaje opcional de `badlink`.

## Pruebas

Unitarias: `google-maps-link` (formas y rechazos), `add-place-undo` (sin red, en cola, en vuelo, tras mover, dia creado de paso, edicion con temporizador), `add-place-ui` (dia por defecto y recuerdo, fila, Change day, Undo, pegar, Cerca de mi, interruptor apagado), `add-place-flag` (interruptor, cableado, chunk perezoso, la ubicacion solo en un toque). e2e `mobile-add-place.spec.ts` (`mobile` y `mobile-android`, build de produccion).

## Que NO cubre

- **Colocar un pin en el mapa** sigue como antes (cursor en el nombre, aviso compartido): no muestra la fila de confirmacion (pasa a recordar el dia).
- Resolver enlaces cortos de Google (haria falta un servidor o una llamada que no existe); buscar por el texto de un enlace sin coordenadas.
- "Cerca de mi" como busqueda de lugares cercanos por nombre (anade un pin sin nombre; no hay geocodificacion inversa); distancias.
- El dia recordado no se sincroniza entre dispositivos (decision: solo en el dispositivo).
- Hoteles y reubicar la ciudad siguen con su lector de enlaces de antes.
- Una reordenacion hecha entre el alta y el Undo no se retira de la cola (es una llamada de todo el dia; se salta sola al correr porque el lugar ya no existe).

## No verificado

Telefonos reales (iOS y Android): el aviso del sistema de portapapeles y de ubicacion, y el teclado real; WebKit: no esta probado (el Keycloak simulado no inicia sesion en WebKit local y este spec no se agrego al reparto de `e2e-webkit`); Firefox (sin `clipboard.readText`: cae a la frase de pegar en el buscador, probado solo por unidad).
