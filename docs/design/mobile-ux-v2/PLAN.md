# Plan: experiencia mobile v2

Estado: **aprobado por el dueno el 2026-11-14** ("confio en todas tus recomendaciones"), con una condicion adicional: **en movil no hay controles duplicados entre la barra de arriba y la barra fija de abajo** (principio 9 y WP-18). No hay codigo de producto cambiado todavia. Fecha de los datos: 2026-11-13/14, sobre `main` en `aa41f66` (primera fase mobile ya en produccion).

Insumos (todos en este directorio):

| informe | que contiene |
|---|---|
| `research/01-use-cases-and-tap-cost.md` | 89 casos de uso, 40 tareas medidas a 390x844, 16 fricciones (F1-F16) |
| `research/02-leader-benchmark.md` | referentes (Wanderlog primero), 20 patrones (P1-P20), scorecard, antipatrones |
| `research/03-framework-spike.md` + `spike/` | 5 candidatos medidos en la misma pantalla de 200 filas, decision de framework |
| `research/04-states-and-edge-cases.md` | 216 corridas de render + defectos D-01 a D-14 en carga, error, offline, interrupciones |
| `research/05-platform-and-in-trip.md` | que puede una PWA en iOS y Android, concepto del modo "en viaje", arquitectura offline |
| `COVERAGE.md` | cada uno de los 89 casos de uso con su veredicto y su paquete |

## 1. Resumen

1. **La fase 1 dejo el layout y el rendimiento en buen estado; lo que falta es la experiencia en condiciones reales.** El barrido estatico fue limpio (0 desbordes horizontales, 0 objetivos bajo 44 px, 0 campos bajo 16 px, 0 errores de JS en 216 corridas). Los problemas estan en lo que pasa cuando la red es mala, hay un error, se pierde la conexion o el usuario esta en el destino con una mano.
2. **El mayor hueco frente al referente es usar el viaje estando de viaje** (nota 2 de 5 en el scorecard, la mas baja). Hoy llegar a "Como llegar" de la primera parada de hoy cuesta 3 toques, 3 deslizamientos y 2 pantallas (6.6 s estimados), y sin red una pagina que nunca se abrio con conexion queda en "Loading trip..." sin mensaje.
3. **Framework: se queda vanilla TypeScript + Web Components + Leaflet, endurecido.** Lo decide la medicion, no la opinion: ningun candidato mejoro una metrica de interaccion fuera del ruido, el montaje de 200 filas empeora un 42 a 74 % a 6x de CPU con los frameworks, suman +6 a +14.6 KB gzip contra 1.5 KB de holgura en `trip-edit`, y el cuello de botella real del editor es trabajo proporcional al numero de filas en cada tecla, que ningun framework arregla por si solo. Se deja una puerta con numeros para abrir una isla Preact solo si el editor endurecido no llega (seccion 4).
4. **Se propone entregar en 19 paquetes pequenos (WP-00 a WP-18) y revertibles, uno por PR**, en cuatro olas. La fase 1 se entrego en un solo PR de 399 archivos y el costo de revision y de diagnostico de CI fue alto; esta vez cada paquete se prueba, se mergea y se puede revertir por separado.
5. **Cada accion pasa por la lupa mobile de forma permanente**: se propone una practica (seccion 8) y una tabla de cobertura (`COVERAGE.md`) que se actualiza con cada funcion nueva.

## 2. Referente y principios

**Referente principal: Wanderlog** (itinerario colaborativo con mapa; el mas parecido a este producto). Apoyos: Google Maps (listas y compartir), TripIt (itinerario offline y documentos), Airbnb (flujos largos), Apple HIG y Android (hojas, navegacion), NN/g (gestos, esqueletos, deshacer). **Limite honesto de la evidencia:** el centro de ayuda de Wanderlog devolvio 403 y no se vio la app en un dispositivo; los pasos concretos de mover, anadir y presencia vienen de resumenes de busqueda, y la oferta offline gratis o de pago se contradice entre fuentes. Los patrones se tratan como hipotesis a validar en dispositivo, no como hechos. El detalle y las fuentes estan en `research/02`.

Principios de diseno que se desprenden de los datos (cada paquete debe cumplirlos):

1. **Una mano, zona del pulgar.** Las acciones primarias abajo; lo critico nunca queda bajo la barra inferior ni bajo el teclado.
2. **Lo importante primero.** Al abrir una pantalla se ve lo que el usuario vino a hacer (en el editor de ciudad hoy se ven 0 lugares sin desplazar).
3. **Honestidad del estado.** Guardado, red, sincronizacion y errores se dicen con texto especifico y accion cerca del pulgar; nunca "algo salio mal".
4. **Deshacer antes que confirmar** para lo reversible; `alertdialog` solo para lo irreversible (viaje, cuenta).
5. **Toda accion por gesto tiene alternativa por boton** (WCAG 2.5.7), y todo gesto tiene boton de cierre visible.
6. **Funciona sin red y lo dice.** Itinerario, notas y cambios disponibles sin red; el mapa base sin red es una decision aparte (WP-12).
7. **Privacidad primero.** La ubicacion se calcula en el telefono, se pide solo ante un gesto con una frase de motivo y nunca se envia.
8. **Reglas del producto intactas:** esquinas cuadradas, sin emojis, estado nunca solo por color. Toda superficie del referente con radio (hojas, avatares, chips) se adopta con esquina cuadrada y el asa de una hoja es una barra rectangular con etiqueta de texto. Los tests `ui-square-corners` y `ui-no-emoji` se amplian a lo nuevo.
9. **Cada accion aparece una sola vez en la pantalla (requisito del dueno).** En movil, la barra de arriba no muestra nada que ya este en la barra fija de abajo, ni ninguna accion se repite entre la barra, la cabecera y el contenido de la pagina. Hoy donde se ve la barra inferior (hasta 640 px, salvo horizontal corto) la cabecera sigue repitiendo **Home** (logo con enlace), **Search** (campo de busqueda) y **Account** (enlace con el nombre); la fase 1 solo quito **My Trips**. WP-18 lo corrige y deja una prueba permanente que lo vigila (el hueco de la guarda lo cubre la practica de la lupa, punto 6, hasta entonces).

## 3. Lo que muestran los datos

Resumen priorizado de los informes 01 y 04 (la evidencia completa, con capturas, esta alli):

| # | hallazgo | evidencia | sev. | paquete |
|---|---|---|---|---|
| 1 | Llegar a Como llegar de la parada de hoy: 3 toques + 3 swipes + 2 pantallas; "Open itinerary" aterriza en la vista general, no en el dia | F2 / T14b | alta | WP-09 |
| 2 | Dashboard: hoja en blanco y salto de layout (CLS 0.319 en 3G, 0.202 en 4G lenta, contra 0.05); el esqueleto lo pinta JS | D-01 | alta | WP-01 |
| 3 | Trip view: CLS 0.185 en 3G (solo se habia medido en 4G lenta: 0.005) | D-02 | alta | WP-01 |
| 4 | Offline tras una primera visita en frio: "Loading trip..." indefinido, sin banner ni boton; los chunks de `trip`, `trip-edit` solo se cachean si la pagina se visito con el service worker ya activo | D-04 | alta | WP-02 |
| 5 | Crear viaje con error 5xx: aviso generico de 4 s, fondo casi transparente (8 %) sobre la cabecera; el foco pasa a BODY | D-03 | alta | WP-03 |
| 6 | Editor de ciudad: ~9 bloques antes del primer lugar; la primera fila queda en y=765 de 844, parcialmente bajo la barra inferior | F3 | alta | WP-06 |
| 7 | "Drop a pin" cambia a la pestana de mapa pero conserva el scroll: el mapa queda fuera de pantalla | F1 | alta | WP-06 |
| 8 | Plan con IA: clave de API propia por sesion y 15 campos en el primer paso | F4 | alta | WP-17 |
| 9 | Menu "More" de la fila se abre bajo la barra inferior; "Delete place" a 0 px de "Move down" | D-05 | media | WP-04 |
| 10 | Estado de guardado no fijo: fuera de pantalla en 9 de 13 tareas de edicion | F6 | media | WP-06 |
| 11 | Sesion caducada: mensajes que se contradicen; 429 y 5xx indistinguibles; noticias con fallo de red leidas como "sin resultados" | D-06, D-07, D-09 | media | WP-03 |
| 12 | Deshacer: 7 s sin pausa, "Dismiss" a 4 px de "Undo" | D-08 | media | WP-04 |
| 13 | Fechas con pickers nativos: crear un viaje cuesta 7 toques y ~14.6 s | F5 | media | WP-07 |
| 14 | Reordenar: 2 toques por posicion; sin asa visible ni modo dedicado | F8 | media | WP-14 |
| 15 | Zoom 200 % (195 px efectivos): desborda en 11 de 11 pantallas | D-10 | media | WP-05 |
| 16 | Sin aviso de instalacion, sin geolocalizacion, sin atajo "Hoy" | F11 | media | WP-09, WP-10 |
| 17 | Cambios sin red viven en memoria: si el sistema descarta la pestana se pierden | F12 | media | WP-11 |

Lo que esta bien y no debe regresionar (medido): guardado honesto (\"Saved\" solo tras confirmar el servidor), latencia toque a pintura de 16 a 112 ms con CPU 4x, hojas que suben sobre el teclado (`--jp-kb`), barra inferior de 56 px en el pulgar, OTP con `one-time-code`, borradores que sobreviven a un 401, foco y `alertdialog` correctos, safe areas, reduced motion y colores forzados. Cada uno entra como guarda de regresion en WP-00.

## 4. Decision sobre el framework

**Recomendacion: no adoptar ninguno ahora; endurecer la base actual.** Medicion en Chromium 153, 390x844, CPU 1x/4x/6x, mediana de 7 repeticiones, misma pantalla de 200 filas, mismo CSS (`spike/` tiene el codigo y el README para repetirlo):

| candidato | JS gzip extra | montar 200 filas a 6x | reordenar a 6x | borrar a 6x | puntuacion ponderada |
|---|---|---|---|---|---|
| vanilla (base) | 2.0 KB (total del spike) | 787 ms | 121 ms | 140 ms | **4.50** |
| Preact 11 + signals | +7.9 KB | 1118 ms | 118 ms | 256 ms | 3.68 |
| Lit 3 | +6.3 KB | 1366 ms | 211 ms | 225 ms | 3.65 |
| Svelte 5 | +14.6 KB | 1312 ms | 165 ms | 202 ms | 3.13 |
| Solid 1.9 | +6.1 KB | 1116 ms | 138 ms | n/d | 3.11 |
| Astro (islas) | sin spike: no aporta en una app con un editor interactivo | | | | 2.60 |

Tecleo y heap: indistinguibles entre candidatos. Los ~6 500 tests de Vitest y los Web Components siguen intactos si no se migra. Con la ponderacion usada, Preact solo supera a vanilla si "ganancia mobile desbloqueada" pesa cerca del 60 %.

**El problema real del editor es otro**: con 200 filas cada tecla cuesta 120 ms a 1x (proporcional al numero de filas) y con 20 filas reordenar cuesta 188 ms y borrar 171 ms a 6x. Esto se arregla en el codigo actual (WP-08).

**Puerta go / no-go para una isla Preact + signals (reserva).** Solo se abre si, despues de WP-08, en el editor real con 20 filas, CPU 6x, mediana de 5 repeticiones: reordenar >= 200 ms, o borrar >= 200 ms, o el tecleo se encola. El prototipo de la lista de actividades en Preact debe entonces cumplir todo: al menos 30 % mas rapido que el vanilla endurecido; como maximo +8 KB gzip en `trip-edit` y 0 en el resto; cero cambios en tests de otras pantallas; `typecheck` y guardas `ui-*` verdes. Rollback: una variable de build (`VITE_EDITOR_LIST=vanilla|preact`), conservando el modulo vanilla. Limites de la medicion: Chromium de escritorio con throttling, no un telefono; sin arrastre por puntero en los spikes; Safari y Firefox sin medir. Si se abre la puerta, se repite en un Android de gama baja y en WebKit antes de decidir.

## 5. Paquetes de trabajo

Cada paquete es **un PR pequeno**, con sus tests, CI verde, entrada en `HANDOFF` y revertible por si solo. Los cambios con riesgo van detras de un interruptor (build o remoto). Esfuerzo: S < 1 dia, M 1-3 dias, L > 3 dias. Riesgo: B/M/A.

### Ola A: confianza y "Hoy" (se ve en el primer uso)

**WP-00 La lupa y la red de pruebas** (S-M, B). Practica de la seccion 8 (`docs/practices/mobile-lens.md`, ya vinculante por la decision 10); pruebas nuevas que fijan lo que hoy no se vigila: CLS del dashboard y del trip en 3G + CPU 4x y en 4G lenta (presupuesto 0.05, proyecto `perf`); reflujo a 195 px en las pantallas principales; guardas de los positivos de la seccion 3 que aun no tenian prueba; modelar en `tests/e2e/fixtures` las rutas que faltan (al revisar, cambio de contrasena, transferencias, invitaciones y borrado de cuenta ya estaban modelados y con prueba; faltaba solo `transits`, ahora modelado en `mockTripStore`); `docs/design/mobile-ux-v2/DEVICE-CHECKLIST.md` (checklist de dispositivo real por ola). **Dos pruebas ya no son de WP-00**: la de "pagina nunca abierta + sin conexion" (exige contenido y no solo `#main-content`) la escribe WP-02, porque ese defecto no se reproduce de forma estable en el CI (las pruebas de fallo esperado de WP-00 pasaron en CI y en Android alternaban), asi que una prueba de fallo esperado era invalida; y **la prueba permanente de no duplicados la escribe WP-18**, que es quien cambia la cabecera y la puede dejar en verde en el mismo PR. Criterio: las pruebas nuevas fallan sobre el estado actual donde hay defecto (D-01, D-02, D-04, D-10) y lo hacen con `test.fail(true, 'known defect D-xx; WP-yy removes this line')`: la suite sigue en verde y la prueba se pone en rojo el dia que el paquete dueno arregla el defecto, lo que le obliga a quitar esa linea.

**WP-01 Carga util y estable** (M, B). Esqueleto estatico en `dashboard.html` con la altura de la primera tarjeta y reserva del bloque "Upcoming"; el trip reserva el alto de la cabecera y del resumen; aviso "tarda mas de lo normal" tambien en el dashboard. Esqueleto estatico y cuadrado, sin brillo animado (NN/g). Criterio: CLS <= 0.05 en dashboard y trip con 3G + CPU 4x y con 4G lenta (hoy 0.319 y 0.185); el esqueleto aparece en el FCP. Evidencia: D-01, D-02, D-11, P17.

**WP-02 Offline en frio honesto** (M, M). Primero un guion minimo en linea en `trip.html`, `trip-edit.html` y `dashboard.html`: si el modulo no carga en N segundos se muestra "Sin conexion: esta pagina no esta disponible sin haberla abierto antes" con enlace a Inicio (0 KB de precache). Segundo, precachear los chunks de entrada si cabe en el presupuesto del precache (hoy 223 KB contra un objetivo de 200 KB: se decide con numeros, no a ojo). Criterio: abierta sin red por primera vez, cada pagina muestra un mensaje especifico en <= 4 s; la prueba de WP-00 lo exige. Evidencia: D-04.

**WP-03 Errores unificados** (M, B). Una pieza unica de fallo por tipo (red, sesion caducada, limite de peticiones con `Retry-After`, error de servidor) con el mismo texto y la accion cerca del pulgar, usada en dashboard, crear viaje, noticias y eventos, y trip view. Toast de error con fondo opaco, de duracion suficiente y que se pausa con foco o toque (WCAG 2.2.1). Sesion caducada: un solo aviso con el boton Sign in dentro y la cabecera pasa a invitado. Criterio: tests por pantalla y por tipo; el foco vuelve al boton de la accion. Evidencia: D-03, D-06, D-07, D-09.

**WP-04 Superficies pegadas a la barra inferior** (S-M, B). El menu "More" de la fila no queda bajo la barra (scroll al abrir o se abre hacia arriba) y separa 8 px la accion Delete; la barra de deshacer se pausa con foco o toque y separa o quita "Dismiss"; borrar una ciudad de la ruta (1 toque) conserva el deshacer visible y de mayor duracion por ser reversible. Criterio: con el boton en y=640 el menu completo queda en pantalla; prueba de posicion en 360 y 390. Evidencia: D-05, D-08, F10.

**WP-05 Accesibilidad movil y pulido** (M, B). Reflujo sin desbordes a 195 px en las 11 pantallas probadas (`min-width: 0`, `flex-wrap` en cabecera, barra inferior, perfil, tramos); `aria-live` solo en una region de estado aparte en el dashboard; contraste del skip link y de la demo en oscuro >= 4.5:1; casillas de 22 px con etiqueta tocable de 44; "Close map" al alcance del pulgar; acceso al idioma desde el perfil ademas del pie (la cabecera en si va en WP-18). Evidencia: D-10, D-12, D-13, F13, F14.

**WP-09 Vista "Hoy"** (M, M). Cuando la fecha cae dentro del viaje, "Hoy" abre en el dia y la ciudad de hoy: tarjeta Ahora / Siguiente con "Abrir en Maps" (Google y Apple en iOS), "Como llegar" y hora local de Japon con la diferencia respecto a casa; los lugares de hoy son enlaces; atajo "Hoy" en el manifest. Sin dependencias de offline (eso es WP-10), con un interruptor de build. Criterio: desde abrir la app, "Como llegar" de la primera parada de hoy en <= 2 toques y 0 deslizamientos (hoy 3 toques y 3 deslizamientos); prueba e2e con fecha simulada. Evidencia: F2, P10, `research/05` seccion 3.


**WP-18 Cabecera movil sin duplicados** (M, M). Requisito del dueno. Donde se ve la barra inferior (hasta 640 px, salvo horizontal corto, la misma condicion que `<bottom-nav>`), la cabecera de arriba **deja de repetir lo que la barra ya ofrece**:

| hoy en la cabecera | barra inferior | cabecera en movil |
|---|---|---|
| Logo con enlace a Home | Home | texto de marca sin enlace (identidad, no control) |
| Campo de busqueda | Search | se quita |
| Enlace con el nombre (perfil) | Account | se quita |
| My Trips | My Trips | ya quitado en la fase 1 |
| Sign out | (no esta) | pasa al principio de la pagina de la cuenta, bajo Account |
| Sign in / Sign up | (no esta) | el cuarto item de la barra pasa a decir "Sign in" para quien no tiene sesion (mismo lugar, otra etiqueta); "Sign up" se ofrece en la pagina de acceso y en los CTA de la portada |
| Tema claro/oscuro | (no esta) | se queda (es lo unico que no esta en la barra) |

En pantallas de 641 px o mas, y en horizontal corto (donde no hay barra), la cabecera sigue completa. Con menos controles, la cabecera puede ser mas baja (48 px) y no pegajosa en telefono, lo que devuelve espacio a la primera fila de lugar (ayuda a WP-06; se mide). Criterio: a 320, 360, 375, 390 y 430 px, con y sin sesion, en claro y oscuro, ningun control de la cabecera tiene el mismo destino ni la misma funcion que un item de la barra (prueba permanente que escribe este mismo paquete); `mobile-bottom-nav.spec.ts` y `bottom-nav.test.ts` se actualizan en el mismo PR; objetivos tactiles >= 44 px y sin desbordes a 195 px. Riesgo: sacar Sign out y Sign in de la cabecera cambia habitos; se deja una pasada en dispositivo y un interruptor de build. Evidencia: requisito del dueno, F15, `Navbar.ts` (`.nav-dup`), `BottomNav.ts`.

### Ola B: el editor (donde se pasa mas tiempo planificando)

**WP-06 Editor: lo importante primero** (M-L, M). Cabecera de ciudad compacta para que la primera fila de lugar quede por encima de y=600 a 390x844 (hoy 765); estado de guardado y barra de pasos fijos y compactos; "Drop a pin" lleva al mapa y a su pista; resultados de busqueda de lugar y hotel, y el boton "Add expense", por encima del teclado (patron `--jp-kb` que ya funciona en hojas). Criterio: "Saved" visible en al menos 12 de las 13 tareas de edicion medidas (hoy 4); 0 lugares visibles hoy pasa a >= 1. Evidencia: F1, F3, F6, F7, F9.

**WP-07 Fechas y alta rapida** (M, B). Atajos de duracion al elegir fechas, horas tecleables con teclado numerico como alternativa a la rueda nativa, y "New Trip" alcanzable desde la zona del pulgar. Criterio: crear un viaje con nombre y fechas en <= 5 toques (hoy 7) y menos de 10 s estimados (hoy 14.6). Evidencia: F5.

**WP-08 Rendimiento del editor** (M-L, M). Orden de `research/03`, 7.1: (1) perfilar y acotar el trabajo por tecla para que no dependa del numero de filas; (2) store reactivo pequeno tipo signals (~1 KB) sobre `store.ts`; (3) ampliar `ui/h.ts` y `ui/reconcile.ts` a listas con clave; (4) View Transitions para reordenar, borrar y deshacer (respeta `prefers-reduced-motion`); (5) `<dialog>`/Popover para el menu More; (6) `content-visibility: auto` en dias largos. Criterio: tiempo por tecla <= 16 ms con 200 filas a 1x y no proporcional a N (hoy 120 ms); a 20 filas y 6x, reordenar y borrar <= 150 ms (hoy 188 y 171). Si no llega, se evalua la puerta de la seccion 4.

### Ola C: viajar de verdad (la brecha mas grande frente al referente)

**WP-10 Guardar para el viaje y datos locales** (L, M). Boton "Guardar para el viaje" que deja en el telefono el viaje completo, notas, tasas de cambio y ultimo pronostico, y confirma "Listo para viajar: guardado hoy a las 21:40 (840 KB)"; lectura desde IndexedDB primero y refresco desde la red en el cliente (el service worker sigue sin ver nunca la API ni el token); estado de sincronizacion de una linea; aviso de instalacion despues de mostrar valor (Android: boton; iOS: guia de 3 pasos, sin pedir nada al cargar). Criterio: tras guardar, abrir el viaje en frio sin red muestra el itinerario completo (hoy, vacio). Evidencia: P11, P15, F11, `research/05` 3.2 y 4.

**WP-11 Cola de cambios y sincronizacion** (L, A). Cola local de cambios con `If-Match` (el backend ya lo exige) y `Idempotency-Key` en `POST` de gastos y actividades (cambio pequeno de backend); tarjeta "Cambio en conflicto" con tres salidas; la cola se conserva ante un 401; "Anadir aqui" y gasto rapido en hoja de 2 toques; geolocalizacion puntual bajo gesto con frase de motivo; Wake Lock opcional; compartir pin con la hoja del sistema. Criterio: un cambio hecho sin red sobrevive a cerrar y reabrir o a que el sistema descarte la pestana, y se envia al volver la red sin duplicar; pruebas de cola de 50 elementos y de expulsion de IndexedDB. Riesgo: sincronizacion con colaboradores; va detras de un interruptor remoto. Evidencia: F12, P11, `research/05` 3.3 y 4.

**WP-12 Mapa sin red (decision del dueno)** (L, A). Hoy los tiles de OSM son solo de red por su politica de uso. Opcion A (en WP-10): mostrar "Mapa sin conexion" con los marcadores sobre fondo liso y botones "Abrir en Maps" (los mapas offline del propio telefono). Opcion B: un mapa vectorial propio en un archivo PMTiles servido desde el servidor propio, por zona descargable (~40 MB por ciudad, no verificado). Se decide con el dueno (seccion 7).

### Ola D: planificar mejor (patrones del referente)

**WP-13 Anadir lugar con valor por defecto** (M, M). Tras elegir un resultado, se anade al ultimo dia editado y aparece una fila de confirmacion con "Cambiar dia" y "Deshacer"; "Pegar enlace de Google Maps" (ya existe `mapsLink`) y, si hay geolocalizacion, "Cerca de mi". Criterio: anadir un lugar en <= 3 toques tras la busqueda. Evidencia: P3, P4, P9.

**WP-14 Reordenar** (M, M). Asa de agarre visible que no parece un menu (barra rectangular con etiqueta), modo "Reordenar" explicito como el de Google Maps, animacion con View Transitions; se conservan el menu y los botones (WCAG 2.5.7). Criterio: mover 5 posiciones en 1 gesto o <= 5 toques (hoy 10). Evidencia: P5, P6, F8.

**WP-15 Hoja anclable lista + mapa (prototipo con puerta)** (L, A). Prototipo de la lista del dia como hoja no modal con tres posiciones (cerrada, mitad, completa) sobre el mapa, con asa de 44 px, boton Subir/Bajar y Atras del navegador. **Puerta:** no roba el scroll de la pagina ni choca con los gestos de Leaflet en 3 dispositivos reales (iPhone con Safari, Android con Chrome, Samsung Internet). Si falla, se entrega la alternativa de menor riesgo: conmutador Lista | Mapa de dos botones. Evidencia: P1, P2, F7.

**WP-16 Colaboracion y gestion visibles** (M-L, M). "Anadido por X" en cada lugar y estado de edicion por texto; una sola hoja de compartir con tres estados claros (privado, enlace para ver, invitar a editar); acciones de la tarjeta del dashboard (compartir, duplicar, borrar) y estados vacios con una accion primaria. Evidencia: P12, P13, P14, F16.

**WP-17 Planificador con IA en movil (decision del dueno)** (M, M). Hoy exige una clave de API propia por sesion y 15 campos. Opciones en la seccion 7.

## 6. Orden, dependencias y entrega

```
Ola A:  WP-00 -> WP-01, WP-02, WP-03, WP-04, WP-05   (en paralelo despues de WP-00)
        WP-09, WP-18 (independientes, con interruptor; WP-18 escribe y pasa la prueba de no duplicados)
Ola B:  WP-06 -> WP-07;  WP-08 (antes de abrir la puerta del framework)
Ola C:  WP-10 -> WP-11;  WP-12 segun decision
Ola D:  WP-13, WP-14 (despues de WP-06 y WP-08);  WP-15 (despues de WP-06);  WP-16;  WP-17 segun decision
```

Reglas de entrega: un PR por paquete; `npm run typecheck && npm run test:run`, las guardas `ui-*`, el presupuesto de bundle y la suite e2e en verde antes de mergear; merge commit (como en la fase 1) para poder revertir un paquete con `git revert -m 1`; cada paquete deja su entrada en `HANDOFF` y marca sus filas de `COVERAGE.md`; los cambios de riesgo (WP-09, WP-11, WP-15) detras de un interruptor. Despues de cada ola, una pasada en dispositivo real con la checklist de la fase 1 (`HANDOFF.md` seccion 7) ampliada. Para probar WebKit en el entorno de desarrollo, el contenedor de trabajo ya permite lanzar WebKit local (se instalaron sus dependencias): se usa ademas del job `e2e-webkit`.

## 7. Decisiones que necesito del dueno

| # | decision | mi recomendacion | por que |
|---|---|---|---|
| 1 | Aprobar este plan y el orden de las olas | Aprobar; empezar por la Ola A | La Ola A es de bajo riesgo y arregla lo que mas se nota; WP-09 ataca la brecha mas grande |
| 2 | Framework | Quedarse en vanilla, con la puerta de la seccion 4 | Datos de la seccion 4 |
| 3 | Mapa sin red (WP-12) | A ahora; B (PMTiles propio) solo si viajeros reales lo piden tras probar WP-10 | B exige almacenamiento, atribucion de OSM y cambios de CSP; el valor depende de si el mapa offline realmente importa |
| 4 | Geolocalizacion (WP-11) | Si, solo bajo gesto, calculada en el telefono, sin enviar | Cumple la regla de privacidad; permite "Anadir aqui", "Cerca de mi" y distancias |
| 5 | Planificador con IA (WP-17) | Recordar la clave en este dispositivo solo con opt-in explicito, y reducir el primer paso a lo esencial; no mover la clave al servidor | La clave en el servidor cambia el modelo de privacidad y coste; el opt-in local resuelve el dolor medido |
| 6 | Hoja anclable (WP-15) | Prototipar con la puerta; si falla, Lista \| Mapa | Es el patron de mayor valor y mayor riesgo de ingenieria; decidirlo con un prototipo en dispositivo evita comprometerse a ciegas |
| 7 | Adjuntos locales (PDF o QR de entradas) | Despues de WP-11, solo en el dispositivo | Subirlos al servidor exige diseno de cifrado, retencion y borrado de cuenta |
| 8 | Notificaciones push | Fuera de esta fase | En iOS exigen instalacion y un gesto; no son necesarias para lo esencial |
| 9 | Dispositivos reales | Que haya acceso a un iPhone, un Android y un Samsung para la pasada de cada ola; ideal un Android de gama baja | Es lo unico que ningun agente ni CI puede medir (teclado real, pickers, barras del navegador, arrastre) |
| 10 | Practica "lupa mobile" como regla vinculante | Aprobar (seccion 8) | Garantiza que ninguna funcion futura se salte el analisis |
| 11 | Sin controles duplicados entre la barra de arriba y la de abajo en movil | Hecho: principio 9 y WP-18 | Requisito explicito del dueno |

Respuesta del dueno (2026-11-14): confia en todas las recomendaciones de esta tabla; agrega la decision 11. Quedan aprobadas las decisiones 1 a 10 tal como se recomiendan. Las decisiones 3 (mapa sin red, opcion A), 5 (clave de IA en el dispositivo con opt-in) y 6 (prototipo con puerta) se ejecutan en sus paquetes; la 9 (dispositivos reales) sigue necesitando que el dueno tenga acceso a los telefonos en cada pasada.

**Delegacion del dueno (2026-11-24):** "Confio en tu criterio para todo lo que sea UX/UI o lo que sea. Toma las decisiones que hagan falta." Con las olas A a D mergeadas (WP-15 en prototipo), estas son las decisiones tomadas por delegacion; cada una se puede revertir diciendolo:

| # | decision | resolucion | por que |
|---|---|---|---|
| 12 | Hoja anclable (WP-15): valor por defecto | Queda **apagada por defecto**. Se prueba con `layout=sheet` en la URL del editor. Solo pasa a ser el defecto si el dueno reporta que no roba el scroll ni choca con Leaflet en iPhone, Android y Samsung; si falla, se queda el conmutador Plan \| Map que ya existe | La puerta mide gestos en dispositivos reales: ni un agente ni CI puede decidirla; apagada no cambia nada para nadie |
| 13 | Mapa sin red, opcion B (PMTiles propio, WP-12) | **No ahora.** Se mantiene la opcion A | ~40 MB por ciudad no verificado, atribucion de OSM y cambios de CSP; su valor depende de que viajeros reales lo pidan tras usar el modo sin red |
| 14 | Adjuntos locales (entradas, QR, PDF) | **Si: WP-19**, solo en el dispositivo (IndexedDB), sin subir nada al servidor; cerrar sesion pregunta antes de borrarlos porque no hay otra copia | La investigacion lo marca como critico en el mostrador (`research/05` 5.4); subirlos exige un diseno de cifrado, retencion y borrado que no se justifica todavia |
| 15 | Notificaciones push | **Fuera de esta fase** (sin cambio) | En iOS exigen instalacion y un gesto; no son necesarias para lo esencial |


## 8. Practica propuesta: la lupa mobile (para `docs/practices/`)

Se anade como archivo propio (`docs/practices/mobile-lens.md`, con su linea en el indice) porque las reglas de `docs/practices/` son vinculantes. **El dueno la aprobo (decision 10, 2026-11-14) y WP-00 la entrega.** Contenido propuesto: antes de dar por terminada cualquier funcion o cambio de UI, responder y dejar por escrito en el PR:

1. En que recorrido de `COVERAGE.md` entra y cuantos toques, deslizamientos y pantallas cuesta en 390x844 (medido o estimado, etiquetado).
2. Donde queda el control principal (zona del pulgar) y que pasa con el teclado abierto.
3. Como se ve en carga lenta, vacio, error, sin red y con la sesion caducada.
4. Alternativa por boton para cada gesto; objetivos de 44 px; reflujo a 320 px y a zoom 200 %.
5. Que dato del usuario toca (ubicacion, almacenamiento local) y como se protege.
6. Que ninguna accion queda repetida en pantalla (barra de arriba, barra fija de abajo y contenido).
7. Fila nueva o actualizada en `COVERAGE.md`.

## 9. Metricas objetivo

| metrica | hoy | objetivo | paquete |
|---|---|---|---|
| CLS dashboard, 3G + CPU 4x | 0.319 | <= 0.05 | WP-01 |
| CLS trip view, 3G + CPU 4x | 0.185 | <= 0.05 | WP-01 |
| Pagina nunca abierta, sin red | "Loading trip..." indefinido | mensaje especifico en <= 4 s | WP-02 |
| Como llegar de la parada de hoy | 3 toques + 3 swipes + 2 pantallas (6.6 s) | <= 2 toques, 0 swipes | WP-09 |
| Primera fila de lugar en el editor | y=765 de 844 | <= y=600 | WP-06 |
| "Saved" visible durante la edicion | 4 de 13 tareas | >= 12 de 13 | WP-06 |
| Crear viaje con fechas | 7 toques, ~14.6 s | <= 5 toques, < 10 s | WP-07 |
| Tiempo por tecla, 200 filas, 1x | 120 ms (proporcional a N) | <= 16 ms (independiente de N) | WP-08 |
| Reordenar / borrar, 20 filas, 6x | 188 / 171 ms | <= 150 ms | WP-08 |
| Mover 5 posiciones | 10 toques | 1 gesto o <= 5 toques | WP-14 |
| Desborde a 195 px | 11 de 11 pantallas | 0 | WP-05 |
| Cambios hechos sin red que sobreviven | no | si | WP-11 |
| Controles de la cabecera que repiten la barra inferior (movil) | 3 (Home, Search, Account) | 0 | WP-18 |

Todas las cifras de "hoy" salen de los informes 01, 03 y 04; son mediciones con backends simulados en Chromium, con tiempos de modelo en los toques y CPU compartida, y por eso se tratan como cotas, no como cifras de usuarios reales.

## 10. Riesgos y limites de este plan

| riesgo | impacto | mitigacion |
|---|---|---|
| Ninguna medicion en dispositivo real ni en WebKit de escritorio completo; los informes lo dicen | Medio: puede cambiar prioridades | Pasada en dispositivo por ola (decision 9); WebKit local disponible |
| El benchmark se apoya en fuentes secundarias para Wanderlog y en ninguna fuente primaria para varias hojas del referente | Medio | Los patrones son hipotesis; se validan con el prototipo (WP-15) y con la pasada en dispositivo |
| WP-11 (sincronizacion) es el paquete mas riesgoso: conflictos, 401 sin red, expulsion de IndexedDB | Alto | Interruptor remoto, pruebas de cola y de conflicto, regla de que la cola no se borra en 401 |
| Los tiempos del inventario son un modelo, no cronometro con usuarios | Bajo | Prueba con 5 personas despues de la Ola A |
| 19 paquetes pueden ser demasiado para una sola persona | Medio | Las olas son independientes; se puede parar al final de cualquiera |
| Un cambio de backend (clave de idempotencia) | Bajo | Pequeno y compatible hacia atras |

## 11. Fuera de alcance

Keycloak 26.8.2 y la activacion del tema `japan-trip-v2` (cambios de puntero aparte, ver `keycloak/README.md`); migracion del overlay del planificador de IA a `Sheet` (queda dentro de WP-17 si se aprueba); app nativa; notificaciones push; adjuntos en el servidor.

## 12. Siguiente paso

Con la aprobacion del plan (decision 1), el primer PR es WP-00 (pruebas y fixtures, sin cambio visible) y a continuacion los cinco paquetes de la Ola A que dependen de el, mas WP-09 en paralelo.
