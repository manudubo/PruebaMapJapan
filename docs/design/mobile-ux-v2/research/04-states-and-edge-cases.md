# 04 - Estados y casos limite en mobile (auditoria de la app renderizada)

Fecha: 2026-11-14. Rama `docs/mobile-ux-v2-plan`, base `main` aa41f66. Alcance: solo investigacion; no se toco codigo de producto ni se hizo commit. Capturas en `docs/design/mobile-ux-v2/screens/a4/` (40 PNG, DPR 1, todas bajo 120 KB). Los specs temporales `zz-a4-*` se borraron al terminar.

Etiquetas: MEDIDO = numero obtenido por mi en esta corrida; OBSERVADO = visto en captura o en el arbol de accesibilidad; CODIGO = deducido de la lectura de fuentes; NO PROBADO = ver seccion 6.

## 1. Metodo

- Chromium de Playwright (`/opt/pw-browsers/chromium`, `pw.local.config.ts`, proyecto `chromium`) contra el preview ya levantado `http://localhost:5173/PruebaMapJapan/` (build como CI). Contexto `isMobile + hasTouch`, DPR 1. Backends simulados con los fixtures del repo: `mockKeycloakLoggedIn/LoggedOut`, `mockApi`, `mockTripStore`, `mobileScreens.ts` (27 pantallas), `editorHelpers.ts`, `mobile.ts` (`audit`, `KEYBOARD_INIT`, `CLS_INIT`), `mockOpenMeteo`, `mockGemini`, `mockAuthFlows`.
- Barrido de render: 27 pantallas x 4 viewports (360x740, 390x844, 430x932, 667x375) x 2 esquemas (light, dark) = 216 corridas, con `audit({deep:true})` (scroll horizontal, objetivos < 44 y < 24 px, campos < 16 px, recortes, contraste computado, errores de pagina).
- Carga lenta: CDP `Network.emulateNetworkConditions` (3G de DevTools: 500 kbps, 400 ms RTT; y "4G lenta": 1.6 Mbps, 150 ms) + `Emulation.setCPUThrottlingRate` 4x, contexto frio, API simulada con 350 ms de latencia. Limite: lo que responde `page.route` (la API simulada) no pasa por la red estrangulada; solo los assets reales del preview. Otros tres agentes usaban el mismo preview y la misma CPU en paralelo: los tiempos absolutos tienen ruido, las comparaciones entre condiciones no.
- Fallos de API: `failWith` 500/429/503, `unauthorized` (401 permanente), `failWrites`, `store.failAlways/failNext`, `setGeocode('down'|'empty')`, `mockOpenMeteo('abort'|'hang')`, `context.setOffline`.
- Interrupciones: recarga con borrador, `visibilitychange`, `setViewportSize` (rotacion), `goBack`, enlaces profundos, enlace compartido en frio, teclado simulado (`KEYBOARD_INIT`, 300 px), `Emulation.setSafeAreaInsetsOverride` (47/34 px vertical, 47 px lateral en landscape).
- Modos: `reducedMotion`, `forcedColors: 'active'`, `contrast: 'more'`, y zoom 200 % aproximado con viewport de 195 px de ancho a DPR 2.
- Semantica: `snap` propio (regiones `role=alert/status/aria-live`, foco, botones visibles), `locator.ariaSnapshot()` de crear viaje, planner de IA, trip view y editor, orden de Tab.

## 2. Resultado del barrido de render (216 corridas, 0 errores del harness)

| Chequeo | Resultado |
|---|---|
| Scroll horizontal de pagina | 0 de 216 (MEDIDO) |
| Objetivos tactiles < 44 px / < 24 px | 0 / 0 (MEDIDO) |
| Campos de texto < 16 px (zoom de iOS) | 0 (MEDIDO) |
| Elementos recortados o fuera del viewport | 0 / 0 (MEDIDO) |
| Errores JS de pagina | 0 (MEDIDO) |
| Contraste light | 1 pantalla: `landing-demo` (eyebrow y tagline 3.51:1, boton "Sign up" 3.06:1). El mismo texto en `landing` pasa; sospecha de transicion de opacidad no terminada, por verificar con captura estatica (D-13) |
| Contraste dark | 27 de 27 pantallas: solo `a.skip-link` (blanco sobre `#0a84ff`, 3.65:1, 16 px); en `landing-demo` ademas eyebrow y tagline a 4.30:1 (gris `#a1a1a6` sobre negro) |
| Altura de documento a 360 / 390 | `city-tokyo` 3299 / 3205 px (sigue en el techo de 3200 declarado en el traspaso); `editor-trip` 1373 px |

Conclusion del barrido: la geometria estatica esta limpia en las cuatro anchuras y los dos temas. Los problemas estan en los estados (carga, error, offline, interaccion), no en el layout estatico.

## 3. Matriz pantalla x condicion

Leyenda: OK = cumple; PARC = cumple a medias; FALLA = defecto; n/p = no probado; ref = ver defecto D-nn. Viewport 390x844 salvo que se indique; el barrido de la seccion 2 cubre las demas anchuras en condicion normal.

| Pantalla | Carga lenta (3G, CPU 4x) | Vacio | Error 5xx / 429 | 401 / sesion | Offline | Interrupcion (recarga, rotar, atras) | Ergonomia (objetivos, zoom, modos) | A11y (nombres, foco, avisos) |
|---|---|---|---|---|---|---|---|---|
| Landing / demo | OK: h1 y boton a 2.1 s (HTML estatico), CLS 0.0006 | n/a | n/a | n/a | OK (shell), widgets n/p | OK | PARC: 195 px desborda a 227 (D-10) | OK |
| Ciudad (ej. Tokyo) | OK: h1 1.9 s; marcadores 6.0 s; CLS 0.004 | n/a | PARC: clima abort bien; noticias y eventos caidos dicen "No recent news found" (D-09) | n/a | PARC: tras visita fria se queda en "Loading" (ref D-04) | OK; `#day-99` ignorado sin error | OK; deslizar vertical sobre el mapa hace scroll de pagina (235 px de 335 de control, sin paneo) | OK |
| Dashboard 0 viajes | FALLA: hoja en blanco hasta 5.7 s (D-01) | OK: "Plan your first trip" con accion y demo | - | - | PARC (D-04) | OK | OK | PARC: `#trips-grid` es `aria-live` y anuncia toda la lista (D-12) |
| Dashboard 1 / 12 viajes | FALLA: CLS 0.32 (3G) / 0.20 (4G lenta) (D-01) | - | ver filas siguientes | - | - | - | OK (tarjetas con View/Edit 44 px) | PARC (D-12) |
| Dashboard con API 500 / 503 | - | - | PARC: "We couldn't load your trips ... Check your connection" + Try again; con 503 aparece ademas el banner "Cannot reach the server" (bien) | - | - | - | OK | OK: `role=alert` |
| Dashboard con 429 | - | - | FALLA: texto identico al 500, no dice que hay que esperar (D-07) | - | - | - | - | - |
| Dashboard con 401 | - | - | - | FALLA: "Your session ended" arriba, pero cabecera aun muestra "Test / Sign out" y el cuerpo dice "Check your connection" (D-06) | - | - | - | - |
| Dashboard con API lenta (6 s) | PARC: 3 esqueletos + "Loading your trips"; sin aviso de demora (D-11) | - | - | - | - | - | - | OK: `role=status` |
| Crear viaje (hoja) | n/p | - | FALLA con 5xx: toast generico arriba, ilegible, 4 s (D-03). 429 y red: mensaje en la hoja (OK) | - | - | OK: Esc devuelve foco a "New Trip", lo escrito se conserva al reabrir | OK: Cancel 80x44, Create 105x44, campos 16 px | OK: foco inicial en nombre; foco se pierde a BODY tras el fallo (D-03) |
| Planner IA | n/p | - | OK: fallo del proveedor lleva el foco al titulo de error, clave y prompt conservados | - | - | OK: Esc devuelve foco a "New Trip" | OK | PARC: foco inicial en el `select` de proveedor, no en el primer campo que se escribe |
| Busqueda (hoja) | n/p | OK: "No results" en `role=status` | - | - | n/p | OK: Esc cierra y devuelve foco a `search-bar` | OK | OK |
| Trip view | PARC: skeleton HTML ("Loading trip...") desde 1.7 s, CLS 0.005 (4G) pero 0.185 (3G) (D-02) | - | OK: "Couldn't load the trip" + Try again + Back; 404 y slug invalido distintos y con salida | PARC: 401 permanente no muestra aviso en la pagina (solo el contenido en cache), ver D-06 | FALLA tras visita fria: "Loading trip..." para siempre, sin banner (D-04) | OK: parametros invalidos (`destIndex=99`, `tripId=abc`) caen al resumen sin error | OK | OK: orden de Tab razonable, mapa antes de la lista; `role=alert` en errores |
| Enlace compartido en frio | OK: 706 ms (mock) | - | OK: "Shared trip not available" con salida | - | n/p | - | OK: acciones de dueno ocultas para anonimo | OK |
| Editor, paso Trip | OK: contenido util a ~8.4 s en 3G, CLS 0.0002 | - | OK: crear con 429 "creating trips too quickly", valor conservado | - | PARC (D-04) | OK: atras recorre pasos uno a uno (4 toques para salir) | OK | OK: al cambiar de paso el foco va al `h2` |
| Editor, Route / City | - | OK: "Add ... without a map location" cuando no hay resultados | OK: geocoder caido = mensaje especifico en `role=status` y alternativa | PARC: aviso de sesion + banner (D-06) | OK: banner "You're offline ... changes kept", `Offline - will save` | OK: borrador en `sessionStorage` y oferta de restaurar tras recargar; `beforeunload` avisa; rotar conserva el valor | PARC: menu "More" bajo la barra inferior (D-05); Dismiss junto a Undo (D-08); 195 px desborda (D-10) | OK: foco a `h2` al abrir ciudad y al volver |
| Editor, guardado | - | - | OK: 500 y 429 dan banner sticky con "Retry now" 44 px y mensaje especifico; "Saving..." honesto: pasa a "Saved" a 3.2 s con escritura de 2.5 s | PARC (D-06) | OK | - | OK | OK: `role=status` en `#save-status` |
| Hoja de borrar viaje | - | - | - | - | - | OK | OK: Cancel (foco inicial) y Delete 44 px, 9 px de separacion; toque en el fondo no cierra; Esc devuelve foco al boton | OK: `alertdialog` |
| Perfil | n/p | - | n/p | n/p | PARC (D-04) | n/p | PARC: botones desbordan a 195 px (268 px de scroll) | n/p |
| Recover | OK (HTML estatico) | n/a | n/p | n/p | OK | n/p | OK: email `autocomplete=email`, 16 px | OK |
| Login Keycloak | n/p | n/p | n/p | n/p | n/p | n/p | n/p | n/p (no se puede servir en el sandbox; ver 6) |

## 4. Defectos y oportunidades, ordenados

Severidad: alta = el usuario queda bloqueado o se pierde confianza en un camino principal; media = fallo recuperable o friccion repetida; baja = pulido.

### D-01 (alta) Dashboard: hoja en blanco al arrancar y salto de layout fuera de presupuesto

- MEDIDO, contexto frio, 3G + CPU 4x: FCP 1.84 s, pero solo se ve la tarjeta con "My Trips" (37 caracteres de texto en documento) hasta que aparece el esqueleto a 5.70 s y el contenido a 6.65 s. Con 4G lenta: FCP 0.72 s, esqueleto 2.18 s, contenido 3.10 s.
- MEDIDO: CLS del dashboard 0.319 (3G) y 0.202 (4G lenta, un viaje), contra presupuesto 0.05. Salto principal 0.161 en `.trips-grid` cuando el esqueleto de 3 tarjetas se cambia por el bloque "Upcoming" + 1 tarjeta, mas 0.127 en `.page-card`. El traspaso solo declara CLS de ciudad y trip; el dashboard nunca se midio.
- Evidencia: `throttled-3g-dashboard-trip-2s-4s-7s.png` (fila superior), `dash-slow-skeleton.png`.
- Causa probable: `frontend/dashboard.html` (`#trips-grid` con `hidden`, el esqueleto lo pinta JS), `frontend/src/pages/dashboard.ts`. `trip.html` si trae esqueleto en el HTML ("Loading trip..." con bloques grises) y por eso no queda en blanco.
- Oportunidad: esqueleto estatico en el HTML con la misma altura que la primera tarjeta real y reservar la altura del bloque "Upcoming"; si no hay sesion probable (sin pista local) no reservarla.

### D-02 (alta) Trip view: CLS 0.185 en 3G aunque pasa en 4G lenta

- MEDIDO: trip a 3G + CPU 4x, CLS 0.185 (saltos 0.054 a 5.72 s y 0.128 a 6.22 s en `DIV.page-card.trip-page`); a 4G lenta 0.0051 (coincide con el traspaso). Contenido util a 6.7 s. El esqueleto sin cabecera se desplaza cuando entran el nav, el header y los bloques reales.
- Evidencia: misma montura de D-01 (fila inferior), numeros en la seccion 1.
- Causa probable: el HTML del esqueleto de `frontend/trip.html` no reserva el alto del header/nav que inserta `Navbar.ts` ni el del resumen; la cifra buena depende de que el JS llegue antes de la primera pintura estable.

### D-03 (alta) Crear viaje con error de servidor: aviso generico, ilegible y lejos del pulgar

- OBSERVADO: con 500 al crear, la hoja queda abierta y el aviso es un toast "Something went wrong. Please try again." fijo arriba, encima de los iconos de cabecera, con fondo casi transparente (texto rojo sobre los botones de la cabecera). `#create-trip-error` de la hoja se queda vacio y el foco pasa a BODY. Mensaje identico para cualquier 5xx: no dice si se guardo, ni si reintentar es seguro.
- MEDIDO en codigo: el toast se cierra solo a los 4000 ms sin pausa al foco ni al tacto (`modules/toast.ts` linea 97), por debajo de lo razonable para WCAG 2.2.1 en un mensaje de error; fondo `--jp-danger-subtle` = rgba(255,59,48,0.08) (8 % de opacidad, `styles/core.css` lineas 163 y 1958).
- Evidencia: `create-sheet-500.png`; la hoja con 429 y con error de red si muestra mensaje en la propia hoja (`dashboard.ts` `showCreateFailure`, lineas ~330-348).
- Oportunidad: tratar 5xx como los otros casos (mensaje en `#create-trip-error`, junto al boton, con "Try again" y la garantia de que lo escrito se conserva, que ya se cumple); fondo opaco para `.toast--error` bajo una hoja abierta; devolver el foco al boton Create.

### D-04 (alta) Offline tras una primera visita en frio: pantallas vacias y mudas

- MEDIDO (dos rutas): (a) abrir `index.html`, esperar al service worker, recargar para que controle, pasar a offline y navegar a `trip.html?tripId=11` o `trip-edit.html?tripId=11` (paginas nunca abiertas con conexion): `Loading trip...` indefinido (6 s medidos, sin cambios hasta 12 s en la variante de recarga), sin banner `offline-banner`, sin boton, sin mensaje; el editor muestra solo "Changes save automatically" y "My trips". (b) Primera visita a una pagina sin control del worker, luego recarga offline: `dashboard-*.js` y `trip-*.js` fallan (requestfailed) y la pagina queda en el h1. `dashboard.html` offline si funciona (muestra "Can't reach the sign-in service", Retry, Back to home).
- Tras una recarga con conexion (el worker ya controla y cachea los chunks al pedirlos), la recarga offline si da un mensaje especifico en todas las paginas autenticadas (OK).
- Evidencia: `offline-never-visited-trip.png`, `offline-never-visited-tripedit.png`, `tv-offline-reload-1500.png`, `offline2-reload-dashboard.png` (el caso bueno).
- Causa probable: `frontend/public/sw.js` lineas 18-37: el precache de nivel 1 guarda el HTML de las paginas y el nivel 2 cachea "en tiempo de ejecucion, cache-first, la primera vez que se pide"; los chunks de `trip`, `trip-edit`, `countries` etc. solo entran al cache si la pagina se visito con el worker ya activo. Ademas la pagina no tiene temporizador de "tarda mas de lo normal / sin conexion" cuando el modulo ni siquiera carga (el `#trip-slow` existe pero lo enciende el modulo que falta). `tests/e2e/mobile-offline.spec.ts` solo afirma que `#main-content` existe, no que el contenido cargue.
- Oportunidad: pre-cachear los chunks de entrada de trip/trip-edit/dashboard (coste: el precache ya excede su presupuesto de 200 KB, ver traspaso), o un `<noscript>`/script en linea minimo en `trip.html` y `trip-edit.html` que, si el modulo no se carga en N s, muestre "Sin conexion: esta pagina no esta disponible sin haberla abierto antes" con enlace a Inicio.

### D-05 (media) Menu "More" de una fila de lugar se abre hacia abajo, bajo la barra inferior

- MEDIDO: con el boton More a y=640, el menu (Move to day, Move up, Move down, Delete place; cada item 44 px, sin separacion) ocupa y=734-866; `Delete place` queda en 822-866, bajo la barra inferior (empieza en ~788) y parcialmente fuera de los 844 px. El scroll de la pagina no cambia al abrir (121 -> 121). No hay `scrollIntoView` al abrir.
- Evidencia: `ed-more-menu-3.png`.
- Causa probable: `frontend/src/pages/trip-edit/views/activityRow.ts` `setMenu(open)` (linea ~126) solo alterna clase y `aria-expanded`; el menu es flujo normal bajo la fila (`styles/trip-edit-activity.css`, `.te-more-btn` desde linea 240).
- Riesgo: el item destructivo esta en el borde inferior y pegado a "Move down" (0 px de separacion): un toque corto cae en el vecino. Mitigado porque borrar es deshacible 7 s.
- Oportunidad: `row.scrollIntoView({block:'nearest'})` descontando `--jp-bottomnav-h` al abrir, o abrir hacia arriba cuando no cabe; 8 px de separacion antes de Delete.

### D-06 (media) Sesion caducada: mensajes que se contradicen y la accion util esta en otro sitio

- OBSERVADO dashboard 401: aviso "Your session ended. Sign in to continue." arriba, pero la cabecera sigue mostrando "Test v / Sign out" y el cuerpo dice "We couldn't load your trips. Your trips are safe. Check your connection and try again." (causa equivocada). Evidencia: `dash-api401.png`.
- OBSERVADO editor 401: banner "Your session expired. Sign in again to keep saving." (99 px de alto, sin boton) y arriba otro aviso con el boton Sign in; el contenido empujado 100+ px abajo. El borrador si se guarda (`sessionStorage` `travelmap.tripDraft.v1.1`) y se ofrece restaurarlo al volver (`ed-draft-restore.png`), que es lo mas importante y esta bien.
- Trip view 401 permanente: sin aviso en pagina; solo muestra el contenido ya cargado desde la cache (`tripview-401.png`): el usuario no sabe que sus datos pueden estar viejos.
- Oportunidad: un unico aviso con el boton Sign in dentro del propio banner del editor; en el dashboard, no mostrar el error de red cuando la causa es 401; cabecera a estado "guest" al caducar.

### D-07 (media) 429 y 5xx indistinguibles en el dashboard

- OBSERVADO: `failWith` 500 y 429 renderizan el mismo "We couldn't load your trips ... Check your connection". El editor y crear viaje si distinguen 429 ("Too many requests. Waiting a moment", "creating trips too quickly").
- Oportunidad: mismo texto de rate limit y reintento automatico con la cabecera `Retry-After` en la lista de viajes.

### D-08 (media) Deshacer: ventana de 7 s sin pausa y "Dismiss" pegado a "Undo"

- MEDIDO: la barra de deshacer duro 7.2 s; Undo 60x44 en (261,723) y Dismiss 44x44 en (325,723): 4 px entre ambos. "Dismiss" confirma el borrado al instante. La barra esta en la zona del pulgar (y=723-767) y por encima de la barra inferior (OK).
- Causa: `pages/trip-edit/store.ts` linea 124 (`undoMs = 7000`), sin pausa por foco ni toque.
- Oportunidad: pausar el temporizador mientras haya foco o toque dentro de la barra; separar Dismiss (8 px) o quitarlo (la barra ya se cierra sola); lectores de pantalla: ya se anuncia "Deleted A. Undo is available." (OK).

### D-09 (media) Noticias y eventos: un fallo de red se presenta como "sin resultados"

- MEDIDO: con Open-Meteo y los proxies RSS abortados, el clima dice "Weather unavailable" (bien) pero noticias y eventos dicen "No recent news found." y "No recent events found." con `aria-busy=false`; sin Reintentar. Con las peticiones colgadas, el clima falla a los ~10 s pero noticias y eventos siguen en "Loading news..." a los 14 s. Los widgets de ciudad tambien cargan solo al acercarse al viewport (por diseno).
- Evidencia: `city-widgets-hang.png`.
- Causa probable: `frontend/src/modules/widgets.ts` lineas 160 y 187 (`catch { return [] }`), el vacio y el error comparten ruta; el clima si usa `renderError`.
- Oportunidad: `renderError` con boton "Retry" tambien para noticias y eventos; el trip view ya trae ese patron (`trip-city-weather-problem`).

### D-10 (media) Zoom 200 % (195 px efectivos): desborda en cabecera, barra inferior, perfil y editor

- MEDIDO a 195x422 (DPR 2): scroll horizontal en 11 de 11 pantallas probadas: landing/ciudad 227 px, dashboard/trip 223 px, editor-city 215 px, editor-route 245 px, profile 268 px. Elementos concretos fuera del viewport: selector de idioma, "Sign out" y "Account" de la barra, botones del perfil ("Change password", "Delete my account..."), "Add transport to Kyoto", input del nombre de lugar y "More".
- Contexto honesto: WCAG 1.4.10 pide reflujo a 320 px, que la app cumple (0 desbordes en el barrido a 360 px y en la suite mobile a 320 px); 195 px es el caso de pantalla ampliada del SO o zoom 200 % en un telefono de 390 px, mas estricto que la norma. Prioridad media porque el usuario de ampliacion es real.
- Oportunidad: `min-width:0` y `flex-wrap` en `.nav-auth-btn`, `.language-switch`, filas de acciones de perfil y `.te-transit-zone`; la barra inferior con 4 items admite iconos sin texto bajo cierto ancho.

### D-11 (baja) Sin aviso de demora en el dashboard

- OBSERVADO: con la API a 6 s, 3 esqueletos y "Loading your trips" sin cambio; `trip.html` tiene el aviso "This is taking longer than usual ... Try again" (`#trip-slow`), el dashboard no.

### D-12 (baja) `#trips-grid` es `aria-live="polite"` y envuelve toda la lista

- OBSERVADO: `frontend/dashboard.html` linea 114. Al cargar, un lector de pantalla recibe el contenido completo de todas las tarjetas como anuncio. Mejor: region de estado aparte ("12 trips loaded") y dejar el grid sin `aria-live`.

### D-13 (baja) Contraste: skip link en dark y landing-demo

- MEDIDO: `a.skip-link` blanco sobre `#0a84ff` = 3.65:1 a 16 px en las 27 pantallas dark (visible solo con foco, pero es el primer foco del teclado externo y de TalkBack/VoiceOver). `landing-demo` en dark: eyebrow y tagline 4.30:1; en light 3.51:1 y "Sign up" 3.06:1 (posible artefacto de animacion; confirmar).
- Oportunidad: el token de acento usado para texto/relleno en dark necesita un par con 4.5:1 (p. ej. relleno `#0071e3` como en light).

### D-14 (baja) Foco inicial del planner de IA

- OBSERVADO: `ai-open-focus` es el `select` de proveedor; el primer campo que el usuario completa (clave o prompt) esta mas abajo. Aceptable, pero un teclado virtual no aparece, el foco es util para lectores de pantalla.

### Lo que esta bien (para no regresionar)

- Guardado honesto: `Saving...` hasta la confirmacion del servidor (3.2 s con escritura de 2.5 s y CPU 4x), `Saved` solo despues; la fila nueva aparece 279 ms despues del toque, con estado `saving` (actualizacion optimista).
- Latencia toque-a-pintura con CPU 4x: nuevo viaje 16 ms, paso de editor 69-112 ms, copiar enlace 26 ms, calendario 18 ms.
- Mapa: deslizar vertical con un dedo sobre el mapa hace scroll de pagina sin paneo (`touch-action: pan-x pan-y`).
- Safe areas (`env(safe-area-inset-*)` simulado 47/34 y 47 lateral): ningun control fijo queda bajo el indicador de inicio ni la muesca; los elementos dentro de 34 px del borde inferior son contenido de flujo, no barras fijas.
- Reduced motion: con `reduce` no quedan animaciones infinitas (`spin` del loader de trip desaparece); solo transiciones de opacidad.
- Forced colors: bordes, foco y estado actual (`aria-current`) legibles; el boton primario y el secundario se parecen pero llevan texto distinto.
- Hojas y dialogos: foco inicial correcto, Esc devuelve el foco al disparador, los destructivos son `alertdialog` con el foco en la opcion segura; el toque en el fondo no cierra la hoja de borrar.
- Enlaces profundos invalidos (`destIndex=99`, `tripId=abc`, `#day-99`, `#nonsense`) no rompen: caen a una vista valida; `trip.html` sin parametros y slug invalido muestran un `role=alert` con salida.
- Rotar a 844x390 y volver conserva el valor escrito y no desborda.
- Teclado simulado de 300 px: el campo de busqueda del editor queda en y=407-453 dentro de los 544 px visibles (`--jp-kb` = 300px); en landscape con 150 px el campo queda en y=174-218 de 225 visibles.
- Landscape: el banner de error del editor mide 58 px de 375 (15 %) y mantiene "Retry now" 44 px; a 360 px mide 122 px y el boton sigue accesible.

## 5. Observaciones para el plan de la fase 2 (por impacto)

1. Dar a dashboard, trip y editor un estado de carga util antes de JS (esqueleto estatico con altura reservada) y un estado de fallo de carga de modulo (D-01, D-02, D-04). Es lo que mas se nota en conexiones malas.
2. Unificar el manejo de errores de red por tipo (red, 401, 429, 5xx) con la misma pieza y el mismo texto en dashboard, crear viaje, noticias y trip view (D-03, D-06, D-07, D-09).
3. Revisar las superficies pegadas a la barra inferior: menu de fila, barra de deshacer, hojas (D-05, D-08).
4. Anadir a la suite: una prueba de "pagina nunca abierta, sin conexion" que exija contenido, no solo `#main-content` (D-04), un CLS del dashboard con la condicion 3G (D-01) y un 195 px de reflujo.

## 6. No probable aqui

- Dispositivos reales: tacto real y gestos del sistema (swipe-back de iOS, gesto de atras de Android, pull-to-refresh nativo; solo se verifico que la CSS no lo bloquea: `overscroll-behavior` es `auto` en html y body de dashboard y editor), rendimiento real de CPU/GPU de gama baja, throttling termico, memoria y descarte de pestanas en segundo plano.
- Teclados reales: altura y comportamiento del teclado de iOS/Android (se uso un `visualViewport` simulado), autocompletar del gestor de contrasenas y de iCloud Keychain/Google (solo se comprobaron los atributos `autocomplete`), pegado desde otras apps, dictado, IME.
- Tamano de texto del SO (Dynamic Type, escala de fuente de Android) y tamano minimo de fuente del navegador: no se pueden emular con CDP; el zoom de 200 % de la seccion 4 es un sustituto parcial (escala tambien el layout).
- Lectores de pantalla reales (VoiceOver, TalkBack): solo arbol de accesibilidad, roles, nombres y orden de Tab; no se oyo el anuncio.
- Keycloak real y su tema de login (no hay IdP en el sandbox): pantallas de login, MFA, passkey, expiracion real del token, redireccion de vuelta.
- Safari / WebKit y Firefox (solo Chromium); `Emulation.setSafeAreaInsetsOverride` no reproduce el comportamiento de `viewport-fit=cover` con la barra de URL dinamica.
- Fuentes web (se bloquean en los fixtures: Google Fonts) y teselas reales de OSM (se sirven en blanco): el CLS de fuentes y el peso real del mapa no estan medidos.
- Red real: la API simulada no pasa por el estrangulador de CDP, asi que el tiempo hasta contenido util del dashboard, trip y editor es una cota inferior.
- Instalacion como PWA, modo standalone, almacenamiento persistente y notificaciones.
- Cambio de pestana/aplicacion con `visibilitychange` real: solo se disparo el evento a mano y se confirmo que el editor guarda el borrador (`store.flush`, `persistDraft`), no el ciclo completo de suspension del navegador.
