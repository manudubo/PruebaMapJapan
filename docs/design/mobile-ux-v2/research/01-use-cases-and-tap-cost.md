# 01 - Inventario de casos de uso y coste en toques (mobile)

Fecha: 2026-11-14. Rama: `docs/mobile-ux-v2-plan` sobre `main` aa41f66. Alcance: solo investigacion; no se modifico codigo del producto ni se hizo commit. Restricciones del dueno que aplican a cualquier hipotesis: bordes cuadrados, sin emojis, estado nunca solo por color (`docs/practices/ui-standards.md`).

## 0. Metodo y etiquetas de evidencia

| Etiqueta | Significado |
|---|---|
| M | Medido por mi con Playwright (Chromium headless, descriptor iPhone 13 con viewport 390x844, DPR 1, tactil) sobre el preview de CI en `http://localhost:5173/PruebaMapJapan/` con Keycloak, API, geocoder y terceros simulados (fixtures `mockTripStore`, `mockApi`, `mockBudget`, `mobileScreens`). |
| E | Estimado leyendo el codigo o las plantillas; no ejecutado. |
| ASSUMED / supuesto | Comportamiento de iOS real (pickers de rueda, teclado, Safari) que Chromium no reproduce. |

Como se mide cada tarea (`tests/e2e/zz-a1-*.spec.ts`, ya borrados):
- **Toque**: cada `tap()` real sobre el control. Un campo de texto cuenta 1 toque de foco mas N teclas.
- **Swipe**: se cuenta cuando el control destino queda fuera del viewport (120 px de margen); 1 swipe cada 60 % de alto de pantalla (~506 px).
- **Giros de rueda** (columna con asterisco): los campos `type=date` y `type=time` se rellenan con `fill()`; en iOS cada uno cuesta abrir + ~3 giros + "Done". Se cuentan como 2 toques + 3 giros (SUPUESTO, no medido).
- **Select nativo**: 2 toques (abrir + elegir); en iOS la rueda anade "Done" (no contado).
- **Zona del pulgar**: tercio inferior = `y >= 506` de 844 (40 % inferior). `top` = `y < 211` (25 % superior). Las `y` son del elemento al momento del toque.
- **Teclado**: no existe teclado real; se compara con un teclado de iOS de 336 px (desde `y=508`) o, donde el codigo lo soporta (`--jp-kb`), con el stand-in `__setKeyboard` del repo. Es una estimacion salvo en T46.
- **Tiempo estimado (s)** = 0.8 por toque + 0.3 por tecla + 0.6 por swipe o giro + 1.2 por pantalla o dialogo nuevo (modelo tipo KLM; es una estimacion de orden de magnitud, no un cronometro con usuarios).

Limites de la medicion (ver seccion 5): sin Keycloak real, sin iOS, sin LTE, 390x844 sin la barra de Safari (el descriptor `iPhone 13` de Playwright trae 390x664; la tabla usa 844 como pidio el encargo, y donde importa se cita 664).

## 1. Mapa de recorridos

| id | recorrido | tareas clave | casos (seccion 2) | tareas medidas (seccion 3) |
|---|---|---|---|---|
| J1 | Descubrir / demo | ver portada, abrir ciudad, dia, mapa, buscar | U01-U12 | T01-T04 |
| J2 | Registrarse e iniciar sesion | sign in/up, passkey, recuperar, verificar correo, cerrar sesion | U20-U28 | T07, T08, T42-T44 |
| J3 | Planificar un viaje | crear, ciudades, lugares, dias, hotel, IA | U40-U63 | T11, T21-T33, T39-T41 |
| J4 | Transporte y presupuesto | tramos, moneda, gastos, CSV | U70-U77 | T34, T35 |
| J5 | Colaborar y compartir | enlace publico, calendario, invitar, transferir | U80-U89 | T13, T36, T37 |
| J6 | Gestionar viajes | lista, abrir, editar, borrar, barra inferior | U90-U95 | T09, T10, T19, T38, T45 |
| J7 | Cuenta y seguridad | contrasena, passkeys, datos, borrar cuenta | U100-U106 | T15-T18 |
| J8 | En el viaje (destino, mala red) | Hoy, como llegar, clima, sin red | U110-U115 | T12, T14, T14b, T20, T48 |
| J9 | Instalar / offline | instalar, atajos, in-app, persistencia | U120-U123 | T49 |
| J10 | Ajustes | tema, idioma | U130-U132 | T05, T06 |

Dependencias entre recorridos (donde se pierde tiempo): J3 empieza en J6 (dashboard "New Trip") pero el boton esta arriba del documento; J8 necesita J6 + J3 y hoy exige 3 toques + 3 swipes para llegar a un "Como llegar" (T14b).

## 2. Inventario completo de casos de uso

Fuentes: `frontend/*.html`, `frontend/src/pages/*`, `frontend/src/pages/trip-edit/views/*`, `frontend/src/components/*`, `frontend/src/modules/*`, `keycloak/themes/japan-trip-v2/login/*.ftl`, `public/manifest.json` y `tests/e2e/*.spec.ts` (140 specs: lo probado = lo que existe). Toques: M = medido en la seccion 3 (idT), E = estimado.

| id | recorrido | tarea | punto de entrada | pasos | toques | notas |
|---|---|---|---|---|---|---|
| U01 | J1 descubrir | Ver portada, cuenta atras al viaje demo | index.html | Abrir | 0 | `countdown.ts`; hero con 2 CTA (Sign up / Sign in) y "View demo" |
| U02 | J1 | Ir a la demo desde la portada | index.html "View demo" | 1 toque, ancla `#demo` | 1 (M T01) | |
| U03 | J1 | Abrir una ciudad de la demo (8 ciudades) | tarjeta de ciudad en la portada | swipe + tarjeta | 2 (M T01) | `tokyo.html`... `tokyo2.html` |
| U04 | J1 | Tocar un marcador del mapa general (32 px) para ver detalle | mapa de la demo | 1 | 1 (E) | marcadores 28-32 px con area ampliada por CSS (no verificado en pantalla real) |
| U05 | J1 | Cambiar de dia en una ciudad | chips `.day-btn` | 1 | 1 (M T03) | no fijos |
| U06 | J1 | Resaltar un lugar desde el mapa o desde la lista | marcador / fila | 1 | 1 (E) | `activityFocus.ts`, hace scroll al mapa |
| U07 | J1 | "Como llegar" / "Mapa" de un lugar (Google Maps) | botones de la leyenda | 1 | 1 (M T03) | sale de la app |
| U08 | J1 | Centrar el mapa en el hotel | `#hotel-btn` | 1 | 1 (E) | boton flotante 44 px |
| U09 | J1 | Expandir y cerrar el mapa | "Expand map" | 2 | 2 (M T04) | cierre arriba |
| U10 | J1 | Ver clima, noticias y eventos de la ciudad (demo) | final de la ciudad | swipes | 0 + swipes (E) | `widgets.ts`, Open-Meteo, RSS |
| U11 | J1 | Buscar en todo el itinerario/mis viajes | lupa del header o "Search" de la barra inferior | abrir hoja, teclear, resultado | 3 + 5 teclas (M T02/T02b) | hoja a pantalla completa |
| U12 | J1 | Volver al inicio | icono de casa del header / barra inferior "Home" | 1 | 1 (E) | |
| U20 | J2 sesion | Iniciar sesion | "Sign in" portada / header / aviso del dashboard | 1 (hasta el IdP) | 1 (M T07) + IdP | flujo username-first: usuario, Continuar, contrasena o passkey (login-username.ftl, login-password.ftl); estimado 4-5 toques adicionales (E, no medido) |
| U21 | J2 | Registrarse | "Sign up" (oculto sin `VITE_REGISTRATION_ENABLED`) | IdP registro + verificacion por codigo | 1 + IdP + 1 + 6 teclas (E; M T43 parte OTP) | |
| U22 | J2 | Entrar con passkey (autocompletar del campo usuario) | campo usuario del IdP | 2 | 2 (E) | `webauthn` conditional UI en login.ftl; no medido |
| U23 | J2 | Recuperar contrasena | recover.html (enlace en dashboard/IdP) | correo, codigo, nueva contrasena | 3 + ~21 teclas (M T08, parte inicial) | OTP con auto-envio |
| U24 | J2 | Verificar correo con codigo (puerta en el dashboard) | dashboard sin verificar | 6 digitos, reenviar (60 s), cambiar de cuenta | 1 + 6 teclas (M T43) | |
| U25 | J2 | Responder invitacion de passkey tras el primer login | hoja en el dashboard | "Create", "Not now" o "Don't ask again" | 1 (M T42) | |
| U26 | J2 | Reautenticar al caducar la sesion (401) y restaurar borrador | editor | redireccion a IdP, volver, "Restore" | E | `draft.ts`; borrador en sessionStorage |
| U27 | J2 | Cerrar sesion | header / perfil | 1 | 1 (M T44) | sin confirmacion |
| U28 | J2 | Errores del IdP (clave mala, redirect invalido, passkey) | IdP | leer y reintentar | E | `error.ftl`, `webauthn-error.ftl`; no medido |
| U40 | J3 planificar | Crear viaje desde el dashboard (nombre y fechas) | "New Trip" | 7 toques, 10 teclas, 6 giros | 7 (M T11) | |
| U41 | J3 | Crear viaje en el editor `?new=1` | trip-edit.html?new=1 | nombre, 2 fechas, Continuar | 6 (M T21) | |
| U42 | J3 | Descripcion, portada (URL) y paises del viaje | "More options" del paso Trip | abrir pliegue, escribir | E | `trip-countries` define el alcance de busqueda de lugares |
| U43 | J3 | Planificar con IA | dashboard > New Trip > "Plan with AI" | 15 campos: clave API, proveedor, modelo, dias, ritmo, texto | 2 + formulario (M T41) | clave propia por sesion |
| U44 | J3 | Anadir una ciudad a la ruta | `#dest-search` | buscar, elegir, fechas, "Add to route" | 3 + 5 teclas (M T22) | tambien acepta enlace de Google Maps (pista del campo) |
| U45 | J3 | Cambiar fechas de una ciudad | `#dest-start` / `#dest-end` | picker | 2 + 3 giros (M T32) | |
| U46 | J3 | Quitar una ciudad | "Delete X" en la ruta | 1 (+ Undo opcional) | 1 (M T33) | sin dialogo; el orden de ciudades con fecha no se puede cambiar a mano |
| U47 | J3 | Abrir el plan de una ciudad | tarjeta de la ruta | 1 | 1 (E) | |
| U48 | J3 | Anadir lugar por busqueda | `#act-search` | swipe, buscar, resultado | 2 + 7 teclas (M T23) | |
| U49 | J3 | Anadir lugar soltando un pin | `#pick-pin` | swipes, tocar mapa | 2 + 3 swipes (M T24) | el mapa queda fuera de pantalla |
| U50 | J3 | Aceptar una sugerencia de lugar (3 tarjetas) | seccion de sugerencias | 1 | 1 (E) | `suggestions.ts` |
| U51 | J3 | Renombrar lugar y ponerle hora | fila del lugar | tocar campo, picker | 3 + 15 teclas (M T25) | |
| U52 | J3 | Detalles: nota, alternativa, lugar general, enlace de Maps, cambiar ubicacion | "Details" de la fila | abrir, marcar/escribir | 3 + 18 teclas (M T26) | |
| U53 | J3 | Reordenar lugar (botones o asa de arrastre) | "More" > subir/bajar o asa | 2 por posicion | 2 (M T27) | arrastre no medido |
| U54 | J3 | Mover lugar a otro dia | "More" > selector | 3 | 3 (M T28) | |
| U55 | J3 | Borrar lugar y deshacer | "More" > Delete > Undo | 3 | 3 (M T29) | |
| U56 | J3 | Titulo y color del dia | "Day options" | 3 + 15 teclas | 3 (M T31) | |
| U57 | J3 | Poner o quitar hotel | `#hotel-search` / "Remove" | swipe, buscar, resultado | 2 + 7 teclas (M T30) | |
| U58 | J3 | Ver el mapa mientras se edita | pestana "Map & preview" | 2 | 2 (M T39) | |
| U59 | J3 | Moverse entre pasos Trip / Route / Share / Budget | barra de pasos | 1 por paso | 2 + 3 swipes (M T40) | barra arriba, no fija |
| U60 | J3 | Deshacer/rehacer (snackbar y atajos de teclado) | snackbar `#undo-btn` | 1 | 1 (M T29) | atajos solo con teclado fisico |
| U61 | J3 | Guardado automatico y estado "Saved / Saving / Couldn't save" | `#save-status` | ninguno | 0 | indicador arriba y no fijo (M T47); errores/offline en banner fijo `te-banners` |
| U62 | J3 | Reintentar guardado ("Retry now") | banner de error | 1 | 1 (E) | |
| U63 | J3 | Ver el viaje publicado desde el editor | "View trip" | 1 | 1 (E) | |
| U70 | J4 transporte y presupuesto | Anadir un tramo (tren/avion/...), con horas, numero, empresa, referencia, notas, precio | ruta > "Add transport" | modo, 2 horas | 7 + 6 giros (M T34) | |
| U71 | J4 | Editar o quitar un tramo | "Edit" / papelera del tramo | 1-2 | E | |
| U72 | J4 | Pasar el tramo al presupuesto ("Add to budget") | tramo > Add to budget | 1 + importe | E | salta al paso Budget con el gasto prellenado |
| U73 | J4 | Fijar moneda principal | `#budget-base` | select | 2 (M T35) | |
| U74 | J4 | Anadir gasto (planificado/real, categoria, importe, fecha, moneda extranjera + tasa) | pliegue "Add expense" | abrir, 2 campos, guardar | 6 + 9 teclas (M T35) | |
| U75 | J4 | Editar / borrar gasto | enlaces de la fila | 1-2 | E | enlaces tipo texto (`btn-link`); tamano no medido por separado |
| U76 | J4 | Tasas de cambio por moneda | pliegue "Exchange rates" | E | E | |
| U77 | J4 | Resumen, grafico y tabla del presupuesto; CSV | `#budget-csv` | 1 | 1 (E) | descarga |
| U80 | J5 compartir | Hacer publico el viaje y copiar enlace | paso Share | 2 | 2 (M T36) | casilla de 22 px |
| U81 | J5 | Revocar enlace / dejar de compartir | "Revoke link..." | 2-3 con confirmacion | E | confirmacion inline |
| U82 | J5 | Copiar enlace publico desde el viaje | `#copy-link-btn` | 1 | 1 (M T13) | |
| U83 | J5 | Anadir al calendario (enlace de suscripcion / archivo .ics) | `#calendar-toggle` | 2 | 2 (M T13) | |
| U84 | J5 | Invitar colaborador (correo + rol) | paso Share | swipes, correo, rol, enviar | 4 + 17 teclas (M T37) | |
| U85 | J5 | Cambiar rol / reenviar / quitar colaborador | lista de colaboradores | 1-2 | E | |
| U86 | J5 | Ofrecer o retirar transferencia de propiedad | lista de colaboradores (`transferDialog.ts`) | dialogo | E | no medido |
| U87 | J5 | Responder una invitacion (aceptar/rechazar), salir de un viaje, bloquear a un propietario o todas las invitaciones | seccion "Shared with me" del dashboard (`sharedTrips.ts`) | 1-3 | E | no medido |
| U88 | J5 | Aceptar una transferencia de viaje | dashboard / enlace | dialogo con resumen | E | |
| U89 | J5 | Ver un viaje publico por enlace (solo lectura) | `trip.html?slug=` | abrir | 1 (E) | sin sesion |
| U90 | J6 gestionar | Ver mis viajes (lista, vacio, esqueleto) | dashboard | abrir | 1 (M T09) | |
| U91 | J6 | Abrir un viaje / abrir su editor | "View" / "Edit" de la tarjeta | 1 | 1 (M T09/T10) | |
| U92 | J6 | Ver la tarjeta "Hoy" o "Proximo viaje" | dashboard | 0 | 0 (M T14) | |
| U93 | J6 | Navegar con la barra inferior (Home, My Trips, Search, Account) | barra fija 56 px | 1 | 1 (M T19, T45) | visible en demo, dashboard, viaje, editor, perfil |
| U94 | J6 | Borrar un viaje | editor > paso Trip > "Delete trip..." | 2 + dialogo | 2 (M T38) | no existe en el dashboard; no existe duplicar viaje (busqueda en el codigo: sin resultados) |
| U95 | J6 | Ver el viaje (vista general, ciudad, dia, clima, noticias) | trip.html | tarjetas de ciudad + chips | 2 + 3 swipes (M T12) | |
| U100 | J7 cuenta | Ver nombre, correo y usuario | profile.html | 0 | 0 | solo lectura |
| U101 | J7 | Cambiar contrasena (dialogo con codigo por correo) | "Change password" | abrir + 3 campos | 1 (M T15, solo apertura) | resto no medido |
| U102 | J7 | Anadir / borrar passkeys | "Add passkey", "Delete" | 1 + prompt del SO | 1 (M T16) | |
| U103 | J7 | Descargar mis datos | "Download my data" | 1 | 1 (M T18) | |
| U104 | J7 | Borrar la cuenta | "Delete my account..." | 2 dialogos + confirmacion | 2+ (M T17) | ultimo paso no medido |
| U105 | J7 | Ver privacidad | enlace del pie | 1 | 1 (E) | |
| U106 | J7 | Ajustes de invitaciones (bloqueo, correos de colaboracion) | "Shared with me" > Settings | E | E | |
| U110 | J8 en viaje | Abrir la app en destino y ver "Hoy" | dashboard | 0 | 0 (M T14) | tarjeta "Currently in X" + "Open itinerary"; en la pagina del viaje los lugares de hoy son texto sin enlaces |
| U111 | J8 | Llegar al "Como llegar" del primer lugar de hoy | dashboard > Open itinerary > ciudad | 3 toques + 3 swipes + 2 pantallas | 3 (M T14b) | 6.6 s estimados |
| U112 | J8 | Ver clima del dia | ciudad del viaje | swipes | 0 + 2 (M T12) | |
| U113 | J8 | Leer el plan sin red | pagina ya visitada | recargar | 0 | M T49: una ciudad de la demo se recarga sin red (34 marcadores) |
| U114 | J8 | Editar sin red | editor | escribir | 0 extra | M T48: aviso claro y guardado al volver |
| U115 | J8 | Aviso de desconexion | banner | 0 | 0 | M T20: texto explicito |
| U120 | J9 instalar | Instalar la PWA | menu del navegador | no hay boton ni aviso dentro de la app | E | sin `beforeinstallprompt` (busqueda en el codigo) |
| U121 | J9 | Atajos del icono (Mis viajes, Tokio, Kioto, Osaka) | pulsacion larga del icono | 1-2 | E | `manifest.json`; no hay atajo "Hoy" |
| U122 | J9 | Aviso en navegadores in-app (Instagram, etc.) | banner | 1 | E | `inAppBanner.ts` |
| U123 | J9 | Persistencia de almacenamiento | automatico | 0 | 0 | `storagePersist.ts` |
| U130 | J10 ajustes | Modo claro/oscuro | boton del header | 1 | 1 (M T06) | |
| U131 | J10 | Cambiar idioma (EN/ES) | selector del pie | swipes + select | 2 + 5 swipes (M T05) | autodeteccion por `navigator.languages` |
| U132 | J10 | Abrir la politica de privacidad / volver | pie | 1 | 1 (E) | |


Elementos transversales presentes en casi todas las pantallas: cabecera de una fila (casa, busqueda, usuario, cerrar sesion, tema), barra inferior de 4 destinos, pie con Privacy e idioma, banner offline, banners del editor, toasts, aviso in-app. El inventario tiene 89 casos; los marcados M tienen medida directa o parcial en la seccion 3, los E son estimados.

## 3. Tareas medidas (top 40, 390x844 tactil)

Columnas: toques, teclas, swipes reales, giros de rueda supuestos (*), pantallas+dialogos nuevos, posicion del control principal (zona y coordenada `y` en pixeles de viewport al tocar), objetivo minimo tocado, tiempo estimado en segundos.
Notacion de `y`: coordenada al momento del toque; `h`: alto del control.

| id | tarea | pasos medidos | toques | teclas | swipes | giros rueda* | pantallas+dialogos | control principal | obj. min px | t est. s | friccion | hipotesis lider |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T01 | Desde la portada abrir una ciudad de la demo (Kioto) | Portada: "View demo" (se desplaza a la demo), swipe, tarjeta Kioto | 2 | 0 | 1 | 0 | 1 | mid y=383 h=94 | 44 | 3.4 | CTA principal a media pantalla (y=429); la lista de ciudades queda 1 swipe mas abajo; el mapa de la demo se interpone | Mapa + hoja de ciudades arrastrable, o carrusel horizontal de ciudades al pie (estilo Airbnb/Maps) |
| T02 | Buscar "kyoto" desde la portada y abrir el primer resultado | Campo de busqueda del header (top, y=18) abre hoja a pantalla completa; teclear; primer resultado | 3 | 5 | 0 | 0 | 2 | top y=139 h=68 | 44 | 6.3 | Entrada en la zona alta; la barra inferior tiene "Search" pero pasa por la hoja igualmente; sin historial ni sugerencias recientes | Buscar en la barra inferior con recientes y atajos a "mis viajes"; resultado agrupado (ciudades / lugares / viajes) |
| T02b | Buscar "kyoto" usando "Buscar" de la barra inferior (sesion iniciada) | Barra inferior "Search" (y=788, pulgar), teclear, primer resultado | 3 | 5 | 0 | 0 | 2 | top y=139 h=68 | 44 | 6.3 | Mismo numero de toques que T02 pero el disparador esta en la zona del pulgar; campo y resultados arriba (el teclado no los tapa) | Idem T02 |
| T03 | En Tokio (demo) elegir el dia "Tue 24" y pedir "Como llegar" a la primera parada | Chip de dia (3er dia, y~162 de documento), enlace Directions de la primera parada (abre Google Maps fuera de la app) | 2 | 0 | 0 | 0 | 0 | thumb y=611 h=44 | 44 | 1.6 | Chips de dia no fijos: tras bajar por la lista hay que volver arriba; Directions sale de la app (nueva pestana); pagina de 1382 px | Chips de dia fijos bajo el mapa + hoja con lista; "Como llegar" con app de mapas por defecto (geo: / maps:) |
| T04 | Abrir el mapa de la ciudad a pantalla completa y cerrarlo | "Expand map" (y~230), mapa a pantalla completa, "Close map" (arriba, y=12) | 2 | 0 | 0 | 0 | 1 | top y=12 h=44 | 44 | 2.8 | Cerrar esta arriba (zona dificil) aunque el mapa ocupa todo; el gesto de cierre natural (arrastrar hacia abajo / atras) no existe (no verificado: sin evidencia de gesto) | Cierre con boton abajo + gesto atras del sistema; pestanas de capas |
| T05 | Cambiar idioma a Espanol desde una ciudad | Swipe x5 hasta el pie, selector nativo de idioma (2 toques) | 2 | 0 | 5 | 0 | 0 | thumb y=720 h=44 | 44 | 4.6 | Idioma solo en el pie (5 swipes en una ciudad de 3124 px; 1 en el perfil); no esta en header, barra inferior ni Cuenta. Se autodetecta por navigator.languages, asi que solo molesta al cambiar de idioma a proposito | Idioma en Cuenta/Ajustes y hoja de configuracion en la barra inferior |
| T06 | Cambiar a modo oscuro | Boton de tema en el header (top, y=18) | 1 | 0 | 0 | 0 | 0 | top y=18 h=44 | 44 | 0.8 | Zona alta; 1 toque, sin confirmacion visual mas que el cambio de tema (correcto). No sigue "sistema" como opcion explicita (no verificado) | Ajuste Claro/Oscuro/Sistema en Cuenta |
| T07 | Pulsar "Sign in" en la portada (hasta salir al IdP) | "Sign in" en la portada (y=519, pulgar) y redireccion al IdP | 1 | 0 | 0 | 0 | 1 | thumb y=519 h=44 | 44 | 2 | Salida a otro origen (Keycloak): 1 pantalla completa nueva; tiempo de IdP no medido; flujo username-first = pasos extra (ver U20) | Passkey/Face ID en un toque (conditional UI), boton Continuar con Apple/Google (no existe: sin evidencia) |
| T08 | Recuperar contrasena: pedir codigo con el correo | Campo correo, teclear, "Send code" (y=331); aparecen 6 casillas OTP y luego nueva contrasena | 3 | 21 | 0 | 0 | 1 | mid y=331 h=44 | 44 | 9.9 | Correo sin autofill garantizado (21 teclas como mucho); OTP con autocomplete one-time-code y auto-submit (bien); el boton primario esta a media pantalla (y=331) no fijo | Enlace magico o passkey; campo OTP unico con autofill del SMS/correo |
| T09 | Abrir un viaje desde Mis viajes (Ver) | Tarjeta de viaje, "View" (y=596 en 664: pulgar) | 1 | 0 | 0 | 0 | 1 | thumb y=596 h=44 | 44 | 2 | 1 toque, objetivo 141x44; el titulo-enlace mide 91x20 (enlace estirado cubre la tarjeta) | Tarjeta entera tocable con prevision (portada, fechas, "dia 3 de 14") |
| T10 | Abrir el editor de un viaje desde la tarjeta (Editar) | Tarjeta de viaje, "Edit" | 1 | 0 | 0 | 0 | 1 | thumb y=596 h=44 | 44 | 2 | Abre el editor en el paso Ruta, no en el ultimo lugar editado; View y Edit conviven (2 botones mismo peso) | Abrir donde se quedo + menu "..." con duplicar/compartir/borrar |
| T11 | Crear un viaje nuevo con nombre y fechas desde Mis viajes | "New Trip" (header de pagina, y=98: zona alta), hoja, nombre (10 teclas), fecha inicio (picker nativo), fecha fin (picker nativo), "Create trip" | 7 | 10 | 0 | 6 | 2 | thumb y=772 h=44 | 44 | 14.6 | Boton "New Trip" arriba en el documento (no fijo); dos pickers nativos (~3 giros de rueda cada uno, supuesto iOS); hoja con "Create trip" a y=772 (pulgar) y SI sube sobre el teclado (T46); fechas sin atajo ("10 dias") | FAB "+" inferior; fechas con calendario de rango y "N dias"; crear solo con nombre y pedir fechas despues |
| T12 | En el viaje, ir a la 2a ciudad, elegir un dia y ver el clima | Tarjetas de ciudad (1 swipe), chip de dia, swipe x2 a clima | 2 | 0 | 3 | 0 | 1 | mid y=383 h=94 | 44 | 4.6 | Clima y noticias al final de la ciudad (2 swipes mas); no se abre en el dia de hoy | Vista "Hoy" con clima en cabecera y dia actual preseleccionado |
| T13 | Copiar enlace publico y abrir "Add to calendar" | "Copy public link", "Add to calendar" (panel con "Create calendar link" y "Download file") | 2 | 0 | 0 | 0 | 0 | mid y=356 h=44 | 44 | 1.6 | Botones en la parte alta (y=356) en 2 columnas de 44 px; compartir y calendario sin hoja nativa de compartir (navigator.share existe en share.ts, no verificado el uso aqui) | Boton Compartir con la hoja nativa (WhatsApp, AirDrop) y "Anadir al calendario" en Hoy |
| T14 | Ya en el viaje: abrir la app y llegar a "Como llegar" de la primera parada de hoy | Dashboard: tarjeta Hoy ("Open itinerary") | 1 | 0 | 0 | 0 | 1 | mid y=287 h=44 | 44 | 2 | La tarjeta del dashboard solo dice "Currently in <ciudad>" + "Open itinerary" (1 enlace, sin lugares); los lugares de hoy aparecen despues como texto plano en la pagina del viaje, sin enlaces ni "Como llegar" | Tarjeta Hoy con lugares tocables y "Como llegar" por parada |
| T14b | Ya en el viaje: desde Mis viajes llegar a "Como llegar" de la primera parada de hoy (camino completo) | Dashboard > Open itinerary > vista general del viaje (no la de hoy) > swipe x2 > tarjeta de ciudad > swipe > Directions | 3 | 0 | 3 | 0 | 2 | mid y=408 h=44 | 44 | 6.6 | Aterriza en la vista general, no en la ciudad/dia de hoy; ningun chip de dia activo; 3 swipes; Directions sale de la app | Abrir directo en "hoy" con la siguiente parada y boton Como llegar de 1 toque (estilo Google Maps / Wanderlog) |
| T15 | Abrir "Change password" en Cuenta | Perfil: "Change password" (y=339) abre hoja con 4 campos (codigo + nueva + confirmar) | 1 | 0 | 0 | 0 | 1 | mid y=339 h=44 | 44 | 2 | Cambio de contrasena exige codigo por correo: 1 toque para abrir pero 3 campos y espera del correo; teclas no medidas | Re-auth con passkey/biometria y sin contrasena |
| T16 | Anadir una passkey | Perfil: "Add passkey" (y=760, pulgar) | 1 | 0 | 0 | 0 | 0 | thumb y=760 h=44 | 44 | 0.8 | 1 toque mas el prompt biometrico del SO (no medible); boton primario al fondo de la seccion | Invitacion contextual tras el 1er login (existe: T42) |
| T17 | Iniciar el borrado de cuenta (hasta el campo de confirmacion) | Perfil: swipe, "Delete my account...", dialogo 1, "Continue", dialogo 2 (confirmar) | 2 | 0 | 1 | 0 | 2 | thumb y=788 h=44 | 44 | 4.6 | 2 dialogos encadenados antes del campo de confirmacion; ultimo paso (escribir correo/palabra, reautenticar) no medido; boton destructivo al pie del perfil (bien, apartado) | Igual (la friccion aqui es deseable); anadir enfriamiento de 30 dias |
| T18 | Descargar mis datos | Perfil: swipe, "Download my data" | 1 | 0 | 1 | 0 | 0 | mid y=450 h=44 | 44 | 1.4 | Descarga JSON; en iOS abre hoja de archivos (supuesto) | Mandar por correo o "Guardar en Archivos" |
| T19 | Desde una ciudad de la demo (con sesion) ir a Mis viajes con la barra inferior | Barra inferior "My Trips" (y=788, 56 px) | 1 | 0 | 0 | 0 | 1 | thumb y=788 h=56 | 56 | 2 | Excelente: 56 px, zona del pulgar, aria-current; posicion fija. Desde la demo anonima no aplica (se mide con sesion) | Mantener |
| T20 | Quedarse sin red con la app abierta (Mis viajes) | Desconexion con la app abierta: aviso "You are offline ..."  | 0 | 0 | 0 | 0 | 0 | - | - | 0 | Aviso claro con texto; abrir un viaje ya visitado funciona por SW; no hay marca por-viaje "guardado sin conexion" | Indicador "disponible sin conexion" por viaje y boton "Descargar para el viaje" |
| T21 | Crear viaje en el editor (?new=1): nombre + fechas + continuar | Editor ?new=1: nombre (10 teclas), 2 pickers de fecha, "Create trip and continue" (y=786) | 6 | 10 | 0 | 6 | 1 | thumb y=786 h=44 | 44 | 12.6 | Dos pickers nativos; boton primario fuera de la pantalla inicial (hay que recorrer pais/mas opciones); sin atajo de duracion | Wizard de 1 pregunta por pantalla: destino > fechas (rango) > listo |
| T22 | Anadir una ciudad a la ruta ("Kyoto") con fechas | Ruta: campo de ciudad, 5 teclas, resultado, fechas precargadas, "Add to route" (y=712) | 3 | 5 | 0 | 0 | 0 | thumb y=712 h=44 | 44 | 3.9 | Fechas de llegada precargadas (bien: +0 giros); dos pasos tras elegir ciudad; resultado y confirmacion en la zona del pulgar; guarda "Saved" a la vista | Anadir ciudad con 1 toque sobre sugerencias populares y fechas encadenadas a la anterior |
| T23 | Anadir un lugar buscando "Fushimi" al dia seleccionado | Ciudad: swipe, campo de lugar, 7 teclas, resultado (y=460) | 2 | 7 | 1 | 0 | 0 | mid y=460 h=60 | 46 | 4.3 | La lista de lugares empieza tras ~6 bloques (y=765 del documento), 1 swipe antes de poder anadir; resultado de busqueda a y=460 queda sobre el teclado (visible) | Barra "+ Anadir lugar" fija abajo que abre hoja de busqueda con mapa |
| T24 | Anadir un lugar soltando un pin en el mapa | Ciudad: swipe, "Drop a pin" (cambia solo a la pestana Map & preview), swipe x2 (el mapa y la pista quedan fuera de pantalla), tocar el mapa | 2 | 0 | 3 | 0 | 1 | mid y=280 h=44 | 44 | 4.6 | TRAS PULSAR el mapa esta en y=-490 y la pista en y=-480: la pantalla muestra la leyenda, no el mapa; el usuario cree que no paso nada. El lugar nuevo se llama "Pinned place" (hay que renombrar) | Entrar en modo pin con el mapa a pantalla completa y pin central fijo + "Confirmar aqui" (estilo Uber/Airbnb) |
| T25 | Renombrar un lugar y ponerle hora | Fila: nombre (15 teclas), hora (picker nativo) | 3 | 15 | 0 | 3 | 0 | mid y=454 h=44 | 44 | 8.7 | Teclado correcto (enterkeyhint next, capitalizacion de palabras: formAttrs.ts); picker de hora de rueda (supuesto iOS); la fila compacta (94 px) funciona | Hora con rueda rapida o atajos "Manana/Tarde" |
| T26 | Marcar un lugar como "alternativa" y escribir una nota | Fila: "Details", casilla "Alternative option" (22x22 visual), nota (18 teclas) | 3 | 18 | 1 | 0 | 0 | - | 22 | 8.4 | Casilla de 22 px visuales (objetivo menor de 44 salvo que la etiqueta sea tocable, no verificado); la nota queda en y=570 bajo el limite del teclado (508) segun layout (estimado) | Menu de fila con interruptores de 44 px (Alternativa) y nota en hoja |
| T27 | Mover un lugar una posicion hacia abajo (alternativa a arrastrar) | Fila: swipe, "More", "Move down" (y=546) | 2 | 0 | 1 | 0 | 0 | thumb y=546 h=44 | 44 | 2.2 | 2 toques por posicion movida; mover un lugar 5 posiciones = 10 toques; asa de arrastre existe (gesto, no medido) y cumple 2.5.7 con esta alternativa | Arrastre con pulsacion larga + "Mover a..." en hoja con lista |
| T28 | Mover un lugar a otro dia | Fila: "More", selector "Move to day..." (2 toques) | 3 | 0 | 1 | 0 | 0 | mid y=454 h=44 | 44 | 3 | Selector nativo con "Move to day..." como primera opcion (no es una accion); 3 toques | Mover a dia por hoja con los dias como chips |
| T29 | Borrar un lugar y deshacer | Fila: "More", "Delete place" (sin confirmar), snackbar "Undo" (y=718) | 3 | 0 | 1 | 0 | 0 | thumb y=723 h=44 | 44 | 3 | Sin confirmacion pero con deshacer visible a y=718 sobre la barra inferior (788): correcto; el snackbar no tapa la barra | Mantener; gesto de deslizar para borrar con deshacer |
| T30 | Poner hotel buscando "Granvia" en Kioto | Ciudad: swipe, campo hotel, 7 teclas, resultado (y=611) | 2 | 7 | 1 | 0 | 0 | thumb y=611 h=60 | 46 | 4.3 | Resultado a y=611: bajo el limite del teclado (508) segun layout -> cubierto hasta cerrar el teclado (estimado; iOS desplaza el campo, no la lista) | Hoja de busqueda a pantalla completa para hotel (patron ya usado en la busqueda global) |
| T31 | Poner titulo y color al dia | "Day options", titulo (15 teclas), color "Purple" (44 px) | 3 | 15 | 0 | 0 | 0 | thumb y=495 h=44 | 44 | 6.9 | Opciones de dia plegadas (bien); 8 colores de 44 px en 2 filas | Colores como paleta fija por dia automatica |
| T32 | Cambiar fecha de llegada/salida de una ciudad (anadir dias) | Fecha de salida (picker nativo, 2 toques + ~3 giros) | 2 | 0 | 0 | 3 | 0 | mid y=439 h=44 | 44 | 3.4 | Cambiar fechas = picker de rueda; los dias se regeneran y el contador cambia (5 chips); sin estado "Saved" visible tras el cambio durante la medicion (no concluyente) | Calendario de rango compartido para viaje y ciudades |
| T33 | Quitar una ciudad de la ruta | Ruta: "Delete Kyoto" (y=725) | 1 | 0 | 0 | 0 | 0 | thumb y=725 h=44 | 44 | 0.8 | Borra la ciudad con todos sus dias y lugares SIN dialogo (hay snackbar para deshacer); botones subir/bajar y asa no existen para ciudades con fechas: el orden solo cambia con las fechas | Confirmar con conteo ("borra 6 lugares") o deshacer visible 10 s; reordenar al cambiar fechas |
| T34 | Anadir un tramo de transporte Tokio -> Kioto con hora de salida | Ruta: "Add transport", modo (select), hora salida y llegada (pickers) | 7 | 0 | 1 | 6 | 0 | mid y=482 h=45 | 44 | 9.8 | 7 toques + 6 giros de rueda supuestos; el estado de guardado de esta medicion salio "Couldn't save" porque el mock no modela transits (no concluyente); formulario con 5 campos visibles | Plantillas: "Tren Tokio-Kioto" con hora tipica; importar desde correo de reserva |
| T35 | Fijar moneda principal y anadir un gasto "Ramen 1500" | Presupuesto: moneda principal (select), pliegue "Add expense", descripcion (5), importe (4), "Add expense" (y=907 en documento) | 6 | 9 | 2 | 0 | 0 | mid y=455 h=44 | 44 | 8.7 | Boton Add expense bajo el teclado (y=907, limite 508 del teclado) segun layout: hay que cerrar el teclado o desplazar; el importe usa inputmode decimal y enterkeyhint done (formAttrs.ts, bien) | Gasto rapido: importe grande primero con teclado numerico y categorias como chips |
| T36 | Hacer publico el viaje y copiar el enlace | Compartir: casilla "public" (22x22 visual), "Copy link" (y=737) | 2 | 0 | 0 | 0 | 0 | thumb y=737 h=44 | 22 | 1.6 | Casilla 22 px; enlace copiado sin hoja nativa; estado "Saved" visible en esa pantalla | Interruptor 44 px + boton Compartir nativo |
| T37 | Invitar a un colaborador por correo (rol Editor) | Compartir: swipe x2, correo (17 teclas), rol (select), "Send invitation" (y=613) | 4 | 17 | 2 | 0 | 0 | thumb y=613 h=44 | 44 | 9.5 | Formulario de invitacion al final de la pagina (y=1211 de documento, 2 swipes); mensaje de confirmacion claro ("Invitation sent, if that person has an account") | Invitar desde contactos / enlace de invitacion por WhatsApp |
| T38 | Borrar el viaje desde el editor | Editor: swipe, "Delete trip...", dialogo alertdialog, "Delete trip" | 2 | 0 | 1 | 0 | 2 | thumb y=788 h=44 | 44 | 4.6 | Accion destructiva al final de "Trip" (y=1051 en 664) y confirmacion en hoja: bien; 2 dialogos | Mantener |
| T39 | Ver el mapa mientras se edita (pestana Map & preview) y volver | Pestana "Map & preview" (y~193) y "Plan" | 2 | 0 | 0 | 0 | 0 | mid y=193 h=44 | 44 | 1.6 | Mapa y lista nunca a la vez en portrait; las pestanas se pierden al hacer scroll (no fijas) | Mapa fijo arriba + hoja de 3 posiciones con la lista (estilo Maps) |
| T40 | Pasar del paso Ruta al paso Compartir y de vuelta a Mis viajes | Ruta: "Review and share", swipe x3 para volver arriba, "Back to my trips" | 2 | 0 | 3 | 0 | 2 | thumb y=559 h=44 | 44 | 5.8 | La barra de pasos (Trip/Route/Share/Budget) esta arriba y no es fija: moverse entre pasos tras trabajar abajo exige swipes de vuelta | Barra de pasos inferior fija o stepper en la barra inferior |
| T41 | Abrir "Plan with AI" y ver que pide antes de generar | Dashboard "New Trip" > "Plan with AI" (15 campos: clave de API, proveedor, modelo, dias, ritmo, prompt) | 2 | 0 | 0 | 0 | 2 | - | 44 | 4 | Pide una clave de API propia por sesion (se olvida al recargar o cerrar), con enlace de salida a conseguirla; formulario largo; pie fijo con "Plan my trip" en el pulgar (bien) | IA sin clave del usuario (servicio gestionado) o clave guardada en el llavero; 1 pregunta por pantalla |
| T42 | Primer inicio de sesion: invitacion a crear passkey, decir "Not now" | Hoja "Create a passkey" / "Not now" / "Don't ask again" (3 botones a todo el ancho, pulgar) | 1 | 0 | 0 | 0 | 0 | thumb y=732 h=44 | 44 | 0.8 | Bien: primario y dos salidas apilados en zona del pulgar; invitacion bloqueante tras el primer login | Mantener |
| T43 | Verificar correo con codigo de 6 digitos tras registrarse | 6 casillas OTP (51x56), teclear/pegar 6 digitos, auto-envio | 1 | 6 | 0 | 0 | 0 | - | 51 | 2.6 | autocomplete=one-time-code, inputmode=numeric y auto-envio: 0 toques extra si el SO rellena el codigo; reenvio con cuenta atras de 60 s | Mantener |
| T44 | Cerrar sesion | Perfil: "Sign out" (y=408) o header | 1 | 0 | 0 | 0 | 1 | mid y=408 h=44 | 44 | 2 | 1 toque sin confirmacion (tambien en el header, arriba); riesgo de toque accidental bajo (objetivo 89x44) | Cerrar sesion dentro de Cuenta con confirmacion ligera |
| T45 | Desde la portada (sesion) ir a Mis viajes y editar el primer viaje | Barra inferior "My Trips" > "Edit" | 2 | 0 | 0 | 0 | 2 | thumb y=596 h=44 | 44 | 4 | 2 toques, ambos en zona del pulgar | Mantener |
| T46 | Con teclado abierto en el campo nombre, el boton "Create trip" sigue a la vista | Dashboard > "New Trip" > foco en nombre con teclado simulado de 336 px | 1 | 0 | 0 | 0 | 1 | - | 44 | 2 | Con --jp-kb=336 la hoja sube: "Create trip" queda en y=436-480 < 508 (visible). Resultado POSITIVO medido con teclado simulado (no es un teclado real de iOS) | Mantener este patron en todas las hojas |
| T48 | Editar un lugar sin red (en el tren) y reconectar | Editor sin red: escribir un nombre (21 teclas) | 1 | 21 | 0 | 0 | 0 | - | 44 | 7.1 | Aviso claro: "Your changes are kept on this page and will be saved as soon as you reconnect. Don't close the tab yet." y al volver "Saved"; los cambios viven en memoria (el borrador en sessionStorage es solo para login): riesgo si iOS descarta la pestana (supuesto) | Cola local persistente (IndexedDB) y sincronizacion en segundo plano |


Resumen de objetivos: de todos los elementos interactivos del barrido de 26 pantallas de `SCREENS` (una, el estado de error del clima, no cargo en el mock), solo 2 miden menos de 44 px en un lado y no son marcadores ni atribucion de Leaflet: la casilla `#trip-public` (22x22 visual) y el enlace-titulo de la tarjeta de viaje (91x20, enlace estirado que cubre la tarjeta). Marcadores de mapa: 28 px (ciudad) y 32 px (demo y vista general), con area de toque ampliada por CSS (no verificado con dedo real). Atribucion de Leaflet: 24 px de alto (minimo WCAG 2.5.8).

Datos de posicion del editor (390x844, documento sin desplazar, ciudad con 3 lugares): pestanas Plan/Map y preview y=193, barra de pasos y=250, "All destinations" y=314, fechas y=439, "City details" y=500, chips de dia y=560, "Day options" y=707, primera fila de lugar y=765 (la barra inferior empieza en y=788), buscador de lugar y=1102, hotel y=1309. Es decir, al abrir una ciudad el usuario ve 0 lugares sin desplazar.

## 4. Friccion ordenada

Severidad: **alta** = bloquea o confunde una tarea central en mobile; **media** = coste evitable repetido; **baja** = pulido. Cada fila lleva su evidencia (medida o de codigo).

| # | sev | hallazgo | evidencia | tareas |
|---|---|---|---|---|
| F1 | alta | Al pulsar "Drop a pin" la app cambia sola a la pestana "Map & preview" pero conserva el scroll: el mapa queda en y=-490 y la pista "toca el mapa" en y=-480; en pantalla solo se ve la leyenda. Hay que desplazar 2 veces hacia arriba para ver el mapa y la pista; el lugar nuevo se llama "Pinned place". | M T24, captura `t24-pin-mode.png`, `app.ts:193` (`setTab('preview')` sin scroll) | T24 |
| F2 | alta | Llegar a "Como llegar" de la primera parada de hoy cuesta 3 toques + 3 swipes + 2 pantallas (6.6 s): la tarjeta Hoy del dashboard solo dice "Currently in <ciudad>" con "Open itinerary", los lugares de hoy aparecen luego como texto sin enlace, "Open itinerary" aterriza en la vista general del viaje (no en la ciudad ni en el dia de hoy) y ningun chip de dia queda activo. Es la tarea central "en destino". | M T14, T14b, captura `t14b-lands.png` | T14, T14b |
| F3 | alta | La pantalla de ciudad del editor pone unos 9 bloques antes del primer lugar (cabecera, titulo, estado, pestanas, pasos, "All destinations", fechas, "City details", chips, "Day options"): la primera fila de lugar esta en y=765 de 844, tapada en parte por la barra inferior (788). Toda tarea de lugar empieza con 1 swipe. | M posiciones del editor (barrido de pantallas), captura `t23-city.png` | T23-T31 |
| F4 | alta | Plan con IA exige una clave de API propia por sesion (se olvida al recargar o cerrar), con un enlace que saca al usuario de la app a conseguirla, mas 15 campos en el primer paso. En iOS el sistema puede descartar la pestana en segundo plano (supuesto) y la clave se pierde. | M T41, captura `t41-ai-setup.png` | T41 |
| F5 | media | Fechas con pickers nativos: crear un viaje con nombre y fechas cuesta 7 toques + 10 teclas + ~6 giros supuestos (14.6 s estimados); el boton "New Trip" esta arriba del documento (y=98). Sin atajo de duracion. | M T11, T21, T32; supuesto iOS para las ruedas | T11, T21, T25, T32, T34 |
| F6 | media | El estado de guardado vive en la cabecera de la pagina (y=147 de documento) y no es fijo: con el buscador de lugar a la vista queda en y=-548. En 9 de 13 tareas de edicion medidas el "Saved" no se ve; solo errores y modo offline suben a un banner fijo. | M T47; `trip-edit.css` (`te-banners` fijo, `save-status` no) | T22-T37 |
| F7 | media | Pasos Trip/Route/Share/Budget y pestanas Plan/Map no son fijos: tras editar abajo, cambiar de paso exige 3 swipes de vuelta (T40); mapa y lista nunca juntos en portrait (T39). | M T39, T40 | T39, T40 |
| F8 | media | Reordenar lugares cuesta 2 toques por posicion (More > Move down); mover 5 posiciones = 10 toques. El arrastre existe (asa) pero no se midio. Las ciudades con fecha no se pueden reordenar a mano (solo por fechas): decision de producto, pero sin explicacion en pantalla en el momento. | M T27, T33, `routeView.ts:render` | T27, T28, T33 |
| F9 | media | Resultados de busqueda de lugar y hotel quedan bajo el limite de un teclado de 336 px (hotel y=611, limite 508) y el boton "Add expense" esta en y=907 (por debajo del teclado): hay que cerrar el teclado o desplazar. En hojas (T46) el patron `--jp-kb` SI funciona. | M T30, T35 (posiciones) + T46 (positivo); teclado real de iOS no medido | T30, T35 |
| F10 | media | Borrar una ciudad de la ruta (con sus dias y lugares) es 1 toque sin dialogo; el deshacer del snackbar existe pero la tarea es destructiva. Borrar un lugar igual (con deshacer visible a y=718, correcto). | M T29, T33 | T29, T33 |
| F11 | media | No hay aviso de instalacion ni boton "Instalar" (sin `beforeinstallprompt`); sin geolocalizacion, "cerca de mi" ni wake lock en uso en destino; atajos del icono: Mis viajes y 3 ciudades de la demo, no "Hoy". | busqueda en el codigo (0 resultados); `manifest.json` | U120-U121 |
| F12 | media | Edicion sin red: el aviso es claro y guarda al reconectar (bien), pero los cambios viven en memoria ("Don't close the tab yet"); el borrador en `sessionStorage` solo cubre el login. Riesgo si el sistema descarta la pestana (supuesto). | M T48; `draft.ts` | T48 |
| F13 | baja | Idioma solo en el pie (5 swipes en una ciudad de 3124 px); se autodetecta, asi que solo molesta al cambiar a proposito. | M T05, `locale.ts` | T05 |
| F14 | baja | Casilla "public" de 22 px visuales y casilla "Alternative option" de 22 px; enlace-titulo de tarjeta de 91x20 (cubierto por enlace estirado). Objetivo verificado como suficiente solo si la etiqueta es tocable (no comprobado). | M barrido de objetivos | T26, T36 |
| F15 | baja | Cabecera con busqueda, tema y sesion arriba (y=18) aunque la barra inferior ya cubre Search en el pulgar; "Close map" arriba (y=12). | M T02, T04, T06 | T02, T04, T06 |
| F16 | baja | Tarjeta de viaje: solo "View" y "Edit"; sin duplicar, compartir ni borrar desde el dashboard; borrar vive al final del paso Trip. | M T09, T10, T38; busqueda de "duplicate" (0) | T09, T10, T38 |

Positivos a no regresionar (medidos): barra inferior de 56 px en el pulgar (T19, T45); hojas que suben sobre el teclado (T46); OTP con `one-time-code`, `numeric` y auto-envio (T43); invitacion de passkey con 3 botones apilados en el pulgar (T42, captura no incluida); aviso offline con texto (T20, T48); teclados correctos por tipo de campo (`formAttrs.ts`); recarga offline de una ciudad ya vista (T49); 0 elementos por debajo de 44 px salvo las 2 excepciones de arriba.

## 5. Cobertura (lo que no pude medir y por que)

| tema | por que no | que falta |
|---|---|---|
| Login real del IdP, registro, passkey (T07 solo hasta la redireccion) | no hay Keycloak en el sandbox; los specs `idp-*`, `real-stack-*`, `passkeys` exigen Keycloak real | cronometrar username-first, passkey y registro en un IdP de pruebas con iPhone real |
| Teclado, pickers y barra de Safari de iOS | Chromium no los reproduce; la medicion usa 336 px de teclado supuesto y giros de rueda contados a mano | repetir F5, F9 en dispositivo real |
| Arrastrar con el asa (reordenar lugares) | un gesto de arrastre tactil en Chromium headless no es representativo | medir con dispositivo o `webkit` |
| Tiempo real | el tiempo es un modelo (KLM), no un cronometro con usuarios | prueba con 5 personas (supuesto: la tendencia se mantiene, el valor absoluto no) |
| Cambio de contrasena completo, borrado de cuenta ultimo paso, transferencia de propiedad, invitaciones recibidas (aceptar, rechazar, salir, bloquear) | el fake de API no modela `POST /auth/password-change/request`; los pasos finales piden IdP/colaborador | modelar las rutas en `tests/e2e/fixtures` y repetir |
| Guardado de un tramo de transporte (T34) | el fake no modela `transits`; mi stub devolvio un estado de error que no es del producto | medir con `transits` modelado |
| Brillo, contraste, rendimiento real (LTE, CPU) | fuera de este modulo (ver `docs/design/mobile-enhancement/research/05`) | |
| Marcadores 28-32 px con area ampliada | solo se midio el tamano visual | prueba de acierto con dedo (supuesto: area ampliada) |
| T47 y T49 | son comprobaciones de estado, no tareas: se citan en F6 y F12 | |

Notas de proceso: el config local `pw.local.config.ts` de la plantilla falla aqui (`--no-sandbox` ausente y el descriptor `iPhone 13` fija WebKit, por lo que no arranco con `executablePath` de Chromium). Use un config temporal propio (borrado) con `--no-sandbox` y el descriptor sin `defaultBrowserType`. Se tomaron 36 capturas y se conservan las 25 que respaldan los hallazgos en `docs/design/mobile-ux-v2/screens/a1/`.
