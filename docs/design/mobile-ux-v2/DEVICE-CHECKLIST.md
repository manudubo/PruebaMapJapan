# Checklist de dispositivo real, por ola

Lo unico que ningun agente ni CI puede medir (teclado real, pickers, barras del navegador, arrastre, PWA instalada, CPU de gama baja: `research/01` seccion 5 y `research/04` seccion 6). Amplia `docs/design/mobile-enhancement/HANDOFF.md` seccion 7, que sigue vigente y se repite en cada pasada: ahi estan el teclado virtual, safe-area y `dvh`, passkeys y OTP, banner in-app, bfcache y dialogos, Samsung en oscuro forzado, instalacion de la PWA y el login del tema Keycloak.

Segun `PLAN.md` seccion 6 hay una pasada despues de cada ola. La decision 9 pide acceso a los telefonos; esta pagina dice cuales y que mirar. El dueno prueba; el agente prepara el build y registra el resultado.

## Dispositivos que se le piden al dueno

| # | dispositivo | por que es insustituible | en que olas |
|---|---|---|---|
| 1 | **iPhone con Safari** (iOS 17 o 18; si hay uno de pantalla pequena, mejor) | Unico motor WebKit real: teclado de iOS, barra de URL dinamica, pickers de fecha y hora nativos, zoom por foco, swipe-back, `viewport-fit=cover` con muesca | A, B, C, D |
| 2 | **El mismo iPhone con la PWA instalada** (Compartir, Anadir a pantalla de inicio) | La PWA instalada en iOS es otro contexto: sin barra de URL, almacenamiento aparte, sin aviso de instalacion nativo, el service worker se reinicia distinto | A (offline), C |
| 3 | **Android con Chrome** (Pixel o similar, Android 13 o superior) | Motor Blink real con tactil real, `beforeinstallprompt`, geolocalizacion, Wake Lock, teclado de Gboard | A, B, C, D |
| 4 | **Samsung con Samsung Internet** (modo oscuro forzado activado una vez) | El navegador mas usado fuera de Chrome en Android; oscurece colores por su cuenta y tiene su propia barra inferior | A, B, D |
| 5 | **Un Android de gama baja** (2 a 3 GB de RAM, de 3 o 4 anos; si no hay, pedir prestado) | CPU y memoria reales: CLS, latencia de toque, el sistema descartando la pestana en segundo plano (WP-11) | A (carga), B (editor con muchas filas), C |

Si falta alguno, se anota "no probado en <dispositivo>" en el registro de la ola; no se da por cubierto con Chromium de escritorio.

## Registro (una fila por dispositivo y ola)

Dispositivo y modelo, version del sistema, navegador y version, build (commit), fecha, quien probo. Por cada punto: pasa, falla (con captura o video corto) o no aplica. Las fallas se abren como defectos con el identificador del paquete que las produjo.

## Ola A: confianza y "Hoy" (WP-01 a WP-05, WP-09, WP-18)

Con el telefono en datos moviles reales (no wifi) y, una vez, en modo avion.

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Carga del dashboard | Cerrar la app, abrirla en frio con mala senal (o limitar la red del telefono) | Hay un esqueleto desde el primer pintado, la pagina no salta cuando llegan los viajes | WP-01 | 1, 3, 5 |
| Carga del trip | Abrir un viaje desde el dashboard con mala senal | Sin salto de layout; el aviso "tarda mas de lo normal" aparece si tarda | WP-01 | 1, 3, 5 |
| Offline en frio | Instalar o abrir la app una vez, luego modo avion, abrir un viaje y su editor que nunca se abrieron | Mensaje especifico en 4 s o el contenido; nunca "Loading trip..." mudo | WP-02 | 1, 2, 3 |
| Errores | Provocar un error: apagar datos al crear un viaje; dejar caducar la sesion | Mensaje con texto y accion cerca del pulgar; un solo aviso de sesion caducada; el toast se lee y no desaparece en 4 s | WP-03 | 1, 3 |
| Menu y deshacer | En el editor, abrir "More" de la ultima fila visible; borrar un lugar | El menu entero queda sobre la barra inferior; Undo no se pulsa por error al cerrar | WP-04 | 1, 3, 4 |
| Zoom 200 % y texto grande | Ajustes del sistema: ampliar pantalla y tamano de fuente al maximo; recorrer portada, dashboard, trip, editor, perfil | Sin scroll horizontal, nada recortado, botones alcanzables | WP-05 | 1, 3, 4 |
| Lector de pantalla | VoiceOver (iPhone) y TalkBack (Android) en dashboard, crear viaje y editor | Orden logico, avisos de estado se oyen una vez, la lista del dashboard no se lee entera al cargar | WP-05 | 1, 3 |
| Hoy | Con la fecha dentro del viaje (o simulada): abrir la app | "Hoy" abre en el dia; Como llegar en 2 toques; Apple Maps en iOS y Google en Android | WP-09 | 1, 3 |
| Cabecera sin duplicados | Recorrer 4 pantallas con y sin sesion, en claro y oscuro | Nada de la cabecera repite la barra inferior; Sign in en el 4o item sin sesion; Sign out en la cuenta; la barra no tapa contenido | WP-18 | 1, 3, 4 |

## Ola B: el editor (WP-06 a WP-08)

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Primera fila de lugar | Abrir una ciudad en el editor | Se ve al menos un lugar sin desplazar, por encima de la barra inferior | WP-06 | 1, 3 |
| Estado de guardado | Editar 5 cosas seguidas | "Saved" o "Saving" visible sin desplazar; honesto (nunca "Saved" antes de confirmar) | WP-06 | 1, 3 |
| Teclado real | Buscar lugar y hotel, crear viaje, anadir gasto con el teclado abierto | Resultados y boton principal sobre el teclado; el campo en foco nunca queda tapado; sin zoom de iOS al enfocar | WP-06 | 1, 3, 4 |
| Pin | "Drop a pin" | Lleva al mapa visible y a su pista | WP-06 | 1, 3 |
| Fechas | Crear viaje con nombre y fechas; hora de un tramo | Atajos de duracion y hora tecleable; contar toques y segundos, objetivo 5 toques y menos de 10 s. En el telefono: que el teclado numerico real salga con "Type times" (iOS y Android), que el boton New Trip no tape el ultimo viaje ni choque con la barra de Safari, y que el picker nativo de fecha acepte los valores que escriben los atajos | WP-07 | 1, 3, 4 |
| Editor con muchas filas | Viaje de prueba con 100 o mas lugares; teclear, reordenar, borrar | Sin retraso apreciable al teclear; reordenar y borrar en menos de 150 ms | WP-08 | 5 (y 1) |

## Ola C: viajar de verdad (WP-10 a WP-12)

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Guardar para el viaje | Tocar "Guardar para el viaje" con wifi; modo avion; cerrar y abrir la app | "Listo para viajar: guardado hoy a las ..." y el itinerario completo sin red | WP-10 | 1, 2, 3 |
| Instalacion | Android: boton de instalar; iPhone: guia de 3 pasos | Aparece despues de mostrar valor, nunca al cargar; la guia de iOS coincide con el menu real | WP-10 | 2, 3 |
| Cambios sin red | En la vista Hoy sin red: "Anadir un lugar aqui" (con y sin ubicacion), "Anadir un gasto" y "Editar nota"; cerrar la app a la fuerza; abrirla con red | La linea "N cambios esperando para enviarse" cuenta cada uno; al volver la red salen una sola vez (mirar el viaje: ni lugares ni gastos duplicados); un conflicto con un companero muestra "Cambio en conflicto" con tres salidas y nada se pisa | WP-11 | 1, 3, 5 |
| Pestana descartada | Con cambios pendientes, abrir otras apps hasta que el sistema libere la pestana (o, en iPhone, no abrir la web instalada varios dias); volver | No se pierde nada; si el navegador borro los datos, la linea lo dice ("Este telefono elimino N cambios sin enviar") en vez de callar | WP-11 | 5 (y 1) |
| Sesion caducada con cambios | Dejar caducar la sesion (o revocarla en Keycloak) con cambios pendientes; abrir la pagina del viaje | "Inicia sesion para enviar N cambios"; tras iniciar sesion salen; cerrar sesion a proposito pregunta antes y borra los cambios del telefono | WP-11 | 1, 3 |
| Geolocalizacion | "Anadir un lugar aqui" -> "Usar mi ubicacion" en destino, con permiso, denegado y en interior | La frase de motivo se lee ANTES del aviso del sistema; el aviso aparece solo tras el toque; el pin sale con la precision; denegado dice que hacer y deja anadir por nombre; nada mas se envia | WP-11 | 1, 3 |
| Gasto rapido | "Anadir un gasto" con un viaje con tasas guardadas, con el teclado abierto | El boton "Guardar gasto" queda sobre el teclado; el importe convertido se lee; la moneda y la categoria son las de la ultima vez | WP-11 | 1, 3 |
| Compartir un pin | "Compartir este lugar" | Abre la hoja del sistema con el enlace de Maps (Apple Maps en iPhone, Google en Android); sin hoja copia el enlace | WP-11 | 1, 3 |
| Pantalla encendida | Interruptor "Mantener la pantalla encendida" en la vista Hoy; bloquear y volver; activar el ahorro de bateria | Se enciende y se apaga; al bloquear y volver se vuelve a pedir; si el sistema lo quita, lo dice; sin bateria de mas al cerrar | WP-11 | 1, 3 |
| Mapa sin red | Modo avion en un viaje guardado | "Mapa sin conexion" con marcadores y "Abrir en Maps" que usa los mapas del telefono | WP-12 | 1, 3 |

## Ola D: planificar mejor (WP-13 a WP-17)

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Anadir lugar | Buscar, elegir un resultado, "Cambiar dia", "Deshacer" | 3 toques o menos tras la busqueda | WP-13 | 1, 3 |
| Reordenar con arrastre | Arrastrar una fila con el dedo; modo "Reordenar" | El arrastre no roba el scroll de la pagina; el boton alternativo funciona; mover 5 posiciones en un gesto | WP-14 | 1, 3, 4, 5 |
| Hoja anclable (puerta del prototipo, WP-15) | Abrir el editor con `?layout=sheet` (guion exacto y criterios en `WP-15-anchored-sheet.md`, seccion "Guion en dispositivo"): arrastrar el asa entre cerrada, mitad y completa; deslizar la lista con el dedo a mitad y a completa; mover, acercar con dos dedos y tocar +/- en el mapa en cada posicion; boton Atras; teclado con un campo de la lista | No roba el scroll de la pagina ni choca con los gestos de Leaflet en iPhone Safari, Android Chrome y Samsung Internet. **Una falla en uno solo = no pasa**: el defecto sigue siendo Plan \| Map (ya existe, es la opcion de menor riesgo). Volver: `?layout=tabs` | WP-15 | 1, 3, 4 |
| Compartir y colaboracion | Hoja de compartir con un companero real; "Anadido por X" | Tres estados claros; el companero ve el cambio | WP-16 | 1, 3 |
| Planificador con IA | Clave guardada en este dispositivo con opt-in; primer paso reducido | La clave no se guarda sin aceptar; el teclado no tapa el boton | WP-17 | 1, 3 |

## Ola E: documentos del viaje (WP-19)

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Selector de archivos en iPhone | "Add document" en la pagina del viaje | iOS ofrece Fototeca, Tomar foto y Elegir archivo; una foto, una captura y un PDF de Archivos se agregan y aparecen en la lista con nombre, tipo y tamano | WP-19 | 1, 2 |
| Selector en Android | "Add document" | Chrome ofrece camara/galeria/archivos; las mismas tres cosas se agregan | WP-19 | 3, 4 |
| Escanear un QR desde el visor | Abrir una captura de un QR; subir el brillo | La imagen ocupa el ancho, sobre blanco, y el lector del mostrador (o la camara de otro telefono) la lee; el zoom con dos dedos funciona; "Close" se alcanza con el pulgar | WP-19 | 1, 3 |
| PDF en Safari | Abrir un PDF agregado | Se abre en el visor del sistema desde un solo toque (sin bloqueo de ventana emergente); si se bloquea, "Open PDF" y "Download" funcionan | WP-19 | 1 |
| PDF en la PWA instalada | Igual, con la app instalada en iPhone y en Android | Se abre y se puede volver a la app; anotar si abre dentro de la app o en el navegador | WP-19 | 2, 3 |
| Sin red, arranque en frio | Con el viaje guardado, modo avion, cerrar la app a la fuerza, abrir el viaje | La lista de documentos y la entrada de Hoy estan; un documento abre sin red | WP-19 | 1, 2, 3 |
| Desalojo del almacenamiento | Agregar documentos, no abrir la app varios dias (iPhone fuera de la PWA instalada) o llenar el telefono | Si el navegador los borro, dice "This phone removed your documents. Add them again." y no calla; despues de agregar, la linea dice si el navegador acepto conservarlos | WP-19 | 1, 5 |
| Cerrar sesion | Con documentos, cerrar sesion desde Account | Pregunta antes con Cancel enfocado; Cancel no cambia nada; "Sign out and remove" los borra | WP-19 | 1, 3 |

## Lo que WebKit local ya cubre y lo que no

Desde esta pasada el proyecto `mobile` corre sobre WebKit real en el contenedor Linux (`cd tests && SKIP_REAL_AUTH=1 MOBILE_ENGINE=webkit npx playwright test --project=mobile`; WebKit se instala con `npx playwright install webkit`). Es el motor de Safari, no un iPhone: no hay teclado de iOS, barra de URL dinamica, pickers nativos, PWA instalada ni CPU real. Los puntos de las olas A a D siguen siendo del dispositivo; esta seccion dice que ya no hace falta mirar en el telefono porque WebKit lo demuestra, y que sigue pendiente.

**Causa de lo que parecia "el Keycloak simulado no inicia sesion en WebKit".** No era el simulado ni un defecto del producto. Playwright en WebKit no aplica ninguna ruta (`page.route`, `context.route`) a una pagina que controla un service worker, ni siquiera si el worker no tiene manejador `fetch`; la build de produccion registra `sw.js`, que toma el control de la pagina a mitad de la prueba, y desde ese momento el IdP, la API y los terceros simulados salen a la red real (en el caso medido, el `POST` al `/token` recibe "connection refused" y la app muestra "Can't reach the sign-in service", que es lo correcto para un IdP inalcanzable). Reproduccion minima: pagina controlada por un worker vacio, `page.route('http://localhost:8080/**', fulfill)` y un `fetch` a ese origen: falla en WebKit y responde 200 con `serviceWorkers: 'block'` o en Chromium. Lo mismo explica las rutas "no aplicadas" del planificador con IA y los fallos de `mobile-unified-errors`. Por eso el proyecto `mobile` bloquea el worker en WebKit (`playwright.config.ts`) y los specs que prueban el worker lo piden con `test.use({ serviceWorkers: 'allow' })`.

Segundo limite medido: con `context.setOffline(true)` WebKit falla toda navegacion o recarga de una pagina servida por el worker con "WebKit encountered an internal error", tambien la del shell precacheado. Offline en Safari solo se prueba en el telefono.

| Ya lo demuestra WebKit local | Sigue siendo solo del dispositivo |
|---|---|
| Hoy, anadir lugar (default del dia, Cambiar dia, Deshacer, Pegar enlace con la logica de la app, Cerca de mi con permiso simulado), reordenar con botones, colaboracion visible (hoja de compartir, "Anadido por"), planificador con IA (clave, opt-in, teclado de 336 px simulado), errores unificados, barra inferior, lente movil (44 px, reflow a 320 y 195 px, claro y oscuro): todo con IndexedDB, `localStorage`, `sessionStorage` y deteccion de APIs del motor real | Guardar para el viaje y abrir sin red (`mobile-offline-trip`, `mobile-offline-cold`, `mobile-offline`): el worker y las rutas simuladas no conviven en WebKit y el modo sin red falla en el motor de pruebas. Filas: "Guardar para el viaje", "Mapa sin red" |
| Documentos del viaje (`mobile-trip-docs`, ahora en el job `e2e-webkit`): agregar fotos y PDF a IndexedDB v3 con el motor real (Blob, con el respaldo a `ArrayBuffer`), visor de imagen con foco y "Close", renombrar, etiquetar un dia, quitar y deshacer, rechazo de un archivo no admitido, sesion cerrada con documentos (pregunta y borrado), vista del enlace publico sin la seccion, espanol, oscuro y 195 px | El PDF abierto desde un toque: en WebKit de Linux la ventana se abre y la app no cae en el aviso de bloqueo, pero esa build no tiene visor de PDF y la ventana queda en `about:blank` (la URL `blob:` se comprueba en Chromium). Y el arranque en frio sin red de un documento (prueba ACCEPTANCE, `test.fixme` en WebKit). Filas: "PDF en Safari", "PDF en la PWA instalada", "Sin red, arranque en frio" |
| Cola de cambios (`mobile-change-queue`, ahora en el job `e2e-webkit`): anadir, nota, gasto y compartir con la cola en IndexedDB, reintentos, conflicto en tres salidas, cierre de sesion con cambios, y la base borrada por el navegador (aviso con la pagina abierta y tras recargar; el marcador del conteo ya no lo borra una pestana que no vio el cambio de otra) | Cola con el worker real y sin red de verdad (prueba ACCEPTANCE, `test.fixme` en WebKit). Fila: "Cambios sin red" |
| El foco del "Mantener privado" al activar el enlace (el motor devuelve el foco al radio tras el `change`; corregido en el producto) | Desalojo real del almacenamiento por Safari (siete dias sin abrir, poco espacio): WebKit local solo borra la base con `deleteDatabase`. Fila: "Desalojo del almacenamiento" |
| Un `import()` abortado por navegar no se informa como error (WebKit lo rechaza antes de `pagehide`; corregido en el producto) | Lectura real del portapapeles: Playwright WebKit no concede el permiso y rechaza `readText` sin el globo de pegar de Safari. WebKit comprueba la logica con `readText` sustituido y la negativa real; el globo de pegar es del iPhone. Fila: "Pegar un enlace de Google Maps" |
| | Arrastre con el dedo, pellizco y gestos del mapa (necesitan eventos tactiles crudos de CDP: `test.fixme` fuera de Chromium). Filas: "Reordenar con arrastre", "Hoja anclable" |
| | View Transitions y Wake Lock: se detectan, pero que el motor del telefono los tenga y los respete (version de iOS, ahorro de bateria) se mira en el iPhone |
| | Teclado de iOS, barra de URL y `dvh`, pickers nativos, PWA instalada, geolocalizacion real, hoja de compartir del sistema |

Fila nueva para la ola D, a registrar en cada pasada con el iPhone:

| punto | que hacer | que debe pasar | paquete | dispositivos |
|---|---|---|---|---|
| Pegar un enlace de Google Maps | Copiar un enlace de Maps en otra app, volver y tocar "Pegar enlace" | Safari muestra su globo "Pegar"; al aceptar el lugar se anade con nombre y coordenadas; al rechazar la app dice que se pegue en el buscador | WP-13 | 1 |

## Siempre, en cada pasada

Los puntos de `HANDOFF.md` seccion 7 (teclado virtual, notch y safe-area, barra de URL y `dvh`, passkeys y OTP, enlace desde Instagram o Facebook, boton Atras y dialogos, Samsung oscuro forzado, instalacion y atajo, login del tema) y estos tres:

- Rotar el telefono a horizontal y volver en el editor y en un dialogo abierto: no se pierde lo escrito, no hay desborde.
- Pegar un texto largo y probar dictado en un campo del editor y en el planificador.
- Recorrer una pantalla con la barra inferior visible: ninguna accion aparece dos veces (practica `docs/practices/mobile-lens.md`, punto 6).
