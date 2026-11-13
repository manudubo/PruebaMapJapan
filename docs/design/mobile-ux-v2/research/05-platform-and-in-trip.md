# 05. Capacidades de plataforma y uso en viaje (modo "en ruta")

Fecha: 2026-11-13. Rama: `docs/mobile-ux-v2-plan`, sobre `main` aa41f66. Modulo: que puede hacer de verdad una PWA en telefonos y como se usa el producto DURANTE el viaje (datos intermitentes, trenes y metro sin senal, sol, una mano, bateria, otros idiomas).
Base ya existente (no se repite): `docs/design/mobile-enhancement/research/03-cross-browser.md` (matriz iOS16..26 con fuentes), `05-performance-pwa-a11y.md`, `docs/design/BROWSER-SUPPORT.md` (suelo: iOS 16, Chrome 100, Firefox 115, Samsung 20), `MOBILE-COVERAGE.md`.

## 0. Resumen ejecutivo

1. El producto ya tiene una base offline buena pero SOLO DE LECTURA: el service worker (SW) abre el cascaron offline (HTML de todas las paginas, precache en dos niveles, navegacion con tope de 3 s) y `tripCache.ts` guarda en IndexedDB los 3 ultimos viajes propios. No hay cola de escrituras: no se puede anadir un lugar ni un gasto sin red.
2. Tres huecos pesan mas que todo lo demas en el viaje: (a) el mapa queda en blanco sin red (los tiles de OSM no se cachean por politica), (b) no hay vista "hoy" ni "lo siguiente" ni distancia al siguiente lugar (geolocalizacion: 0 usos), (c) gastos y lugares espontaneos exigen red.
3. En iOS no existen Background Sync, Periodic Sync, Web Share Target, Network Information ni `beforeinstallprompt`; Vibration tampoco. Por eso la arquitectura offline NO puede depender de sync en segundo plano: debe vaciar la cola en primer plano (al abrir, al volver a la pestana, evento `online`, boton "Sincronizar"). Background Sync es un extra para Chromium.
4. Veredicto corto. Adoptar ya: IndexedDB como almacen offline ampliado + cola de escrituras con If-Match (el backend ya lo soporta), `storage.persist` (ya), Web Share (ya, ampliar a pin), geolocalizacion puntual bajo gesto, Wake Lock en modo ruta, enlaces a Google/Apple Maps, `Intl` con zona horaria del destino, `prefers-reduced-motion`/contrast. Adoptar despues: Declarative Web Push, mapa offline propio, Background Sync (mejora Chromium), `watchPosition` con permiso explicito, guia de instalacion en iOS. Omitir: Compute Pressure, Network Information, Contact Picker, Payment Request, Periodic Sync, Web Share Target, Navigation API, scroll-driven animations, Speculation Rules extra.
5. Privacidad: ubicacion y notificaciones solo con opt-in explicito, en el momento de uso, sin enviar coordenadas al servidor por defecto (calculo local). Reglas en la seccion 7.

## 1. El recorrido en viaje y la tabla de huecos

Persona: viajero con el telefono en una mano, sol en la pantalla, roaming (eSIM lenta o sin datos), pasa largos tramos en tren y metro sin senal, a veces con companeros que tambien tienen la web. Lo que necesita, en el orden en que ocurre el dia:

| # | Necesidad en viaje | Que existe hoy (evidencia) | Estado | Hueco concreto |
|---|---|---|---|---|
| 1 | Abrir la app sin red y ver el viaje | SW con precache de HTML y JS de arranque (`frontend/public/sw.js`); `tripCache.ts` guarda hasta 3 viajes propios por sujeto Keycloak en IndexedDB; `offlineBanner.ts` avisa del estado | Parcial | Si el viaje no se abrio antes con red, no hay copia. Un viaje compartido (no propio) no se guarda. Sin garantia de que el usuario "descargo" el viaje antes de salir |
| 2 | Hoy de un vistazo | Hay dias por ciudad (`cityPage.ts`, `tripDetail.ts`) y fechas (`dates.ts`) | Falta | No hay pantalla "hoy": la persona busca el dia a mano. No se resalta el dia actual segun la zona horaria del destino |
| 3 | Que sigue ahora | Orden de actividades por dia | Falta | No hay "siguiente lugar", ni hora, ni estado hecho/pendiente |
| 4 | Donde estoy respecto al siguiente lugar | `geolocation=(self)` ya permitido en Permissions-Policy (Caddy); 0 usos de `navigator.geolocation` en `frontend/src` | Falta | Sin distancia ni rumbo ni "estoy cerca" |
| 5 | Abrir en Google/Apple Maps y pedir ruta | `mapsLink.ts` (`googleMapsPlaceUrl`, busqueda por nombre sin API), `maps.ts`, boton "Como llegar" | Parcial | No hay esquema Apple Maps para iOS ni enlace de ruta (origen = ubicacion actual, destino = lugar). Sin red el enlace abre la app de mapas, que puede tener su propio offline |
| 6 | Entradas, reservas, notas a mano | `notes` en actividades y en `transits` (referencia de reserva, "dato de usuario, nunca en logs", max 2000 caracteres); hotel por destino | Parcial | No hay adjuntos (PDF/QR de entrada). Las notas no destacan en la vista "hoy". Los PDF/QR son lo mas critico en el mostrador y no tienen sitio |
| 7 | Clima | `tripWeather.ts` y `widgets.ts` (Open-Meteo, 5 dias); `api.open-meteo.com` en NETWORK_ONLY del SW | Parcial | Sin red la tarjeta se oculta; no se guarda el ultimo pronostico. Ultimo dato con hora ("hace 3 h") seria mejor que nada |
| 8 | Zona horaria y reloj | `widgets.ts` usa `timezone: 'Asia/Tokyo'`; `i18n/format.ts` da formato por idioma | Parcial | No hay reloj "hora en Japon" vs "hora en casa", ni zona por destino. Util para trenes y reservas |
| 9 | Anadir un lugar espontaneo | Editor de viaje con geocoder Nominatim (solo en linea), sugerencias, `POST .../activities` | Parcial | Requiere red y el editor completo. Falta "anadir aqui y ahora" (nombre + mi ubicacion + dia de hoy), con cola offline |
| 10 | Gastos en la caja | `budget.ts`: `GET/PUT /budget`, `GET/POST/PATCH/DELETE /expenses`, tasas por moneda; `money.ts`, `budgetPrefill.ts`, `budgetCsv.ts` | Parcial | Solo en linea y en pantalla completa. Falta alta en 2 toques (importe, moneda, categoria) con cola offline y conversion con tasas guardadas |
| 11 | Compartir un pin con un companero | `share.ts` (Web Share con respaldo a copiar enlace), calendario `.ics` (`icsExport.ts`, `calendar.ts`), colaboracion con roles (`collaboration.ts`) | Parcial | Se comparte la pagina del viaje, no un lugar/ubicacion. Falta compartir "estoy aqui" / "este lugar" como enlace de mapas |
| 12 | Trabajar sin red y sincronizar despues | `If-Match` y `ETag` en filas colaborativas (`backend/src/routes/preconditions.ts`, `db/queries/versioning`, 428 `precondition_required`, `staleTripResponse`) | Falta (cliente) | El servidor ya sabe detectar escrituras obsoletas; el cliente no tiene cola, ni reintentos, ni pantalla de conflictos |
| 13 | Ahorrar bateria y datos | Carga diferida de Leaflet; SW; sin polling | Parcial | Sin "modo ahorro" (no cargar tiles ni clima en datos lentos) |
| 14 | Sol y una mano | Barra inferior, objetivos tactiles, tema claro/oscuro | Parcial | Falta un tema de alto contraste para sol y acciones principales al alcance del pulgar en la vista "hoy" |
| 15 | Otros idiomas | `src/i18n` con catalogos, `dateLocale` | Parcial | Falta mostrar nombres de lugar en japones (para ensenarlos al taxista) con letra grande |

Lectura: la lectura offline es lo mas maduro; lo que falta es el MODO de uso (una pantalla propia para el dia), la ubicacion, y las escrituras offline. El servidor ya esta casi listo para escrituras diferidas.

## 2. Matriz de capacidades

Leyenda: Si / No / Parcial / ? (sin verificar). iOS = Safari/WebKit y PWA instalada (Home Screen). Fuentes: "F" = consultada en esta sesion (fecha 2026-11-13); "B" = tomada del informe previo 03-cross-browser (ya con fuentes); "NV" = no verificada (conocimiento general, marcar antes de decidir). Las tablas de compatibilidad de MDN no cargaron en la herramienta de lectura; donde dependo de ellas, lo digo.

### 2.1 Datos y offline

| Capacidad | iOS (Safari / PWA) | Android Chrome / Samsung | Hechos y limites (con fuente) | Valor para nosotros | Esfuerzo | Riesgo | Veredicto |
|---|---|---|---|---|---|---|---|
| IndexedDB | Si | Si | Ya usado por `tripCache.ts` | Alto: almacen de viaje, cola de escrituras, ultimos clima/tasas | Bajo | Bajo | **Adoptar ya** (ampliar) |
| Cuota de Cache Storage / IndexedDB | Si; Safari 17+: por origen hasta 60 % del disco en app navegador y 15 % en otras apps; total 80 % / 20 % (F: https://webkit.org/blog/14403/updates-to-storage-policy/ , 2026-11-13). Una web app de pantalla de inicio recibe la cuota del navegador (mismo articulo) | Chromium: cuota por origen como fraccion del disco (NV) | Nuestro viaje pesa KB; la cuota no es el problema, la expulsion si | Alto | n/a | Bajo | Informativo |
| Expulsion en iOS | WebKit expulsa por origen, LRU, tras presion de almacenamiento o tiempo sin uso; excluye origenes con pagina activa o en modo persistente; persistencia por heuristica, una es "abierto como web app de pantalla de inicio" (F: mismo articulo). El tope de 7 dias sin interaccion aplica en Safari (no instalada) (B: 03-cross-browser 4.3, fuentes de 2020-2022, parcial) | No expulsa salvo presion; `persist()` por engagement | Un viajero que no abre la web 8+ dias antes del viaje puede perder la copia si NO esta instalada | Alto | Bajo | Medio | **Adoptar ya**: pedir instalar + `persist()` + boton "Guardar para el viaje" |
| `navigator.storage.persist()` | Si (heuristica) | Chrome decide por engagement; Firefox pregunta | Ya en `storagePersist.ts`, tras primer gesto (B) | Alto | Hecho | Bajo | **Ya adoptado** |
| Service worker, estrategias | Si | Si | Hoy: navegacion red primero con tope 3 s; estaticos cache primero; API NUNCA (cabecera Authorization) (`sw.js`) | Alto | Medio | Medio | **Mantener** y NO cachear la API en el SW (ver 5.2) |
| Stale-while-revalidate para lecturas API | Si (patron) | Si | Contradice la regla de `sw.js` (datos por usuario con bearer token). Mejor en cliente: pintar de IndexedDB y refrescar | Alto | Medio | Bajo | **Adoptar ya, en el cliente** (no en el SW) |
| Background Sync (`sync` en SW) | **No** (F: busqueda 2026-11-13; fuentes: https://caniuse.com/background-sync , https://developer.apple.com/forums/thread/694805 ; WebKit bug 182565 abierto, NV de fecha) | Si (Chromium) | MDN: "Limited availability", solo contexto seguro, funciona en SW (F: https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API , 2026-11-13) | Medio: en Chromium vacia la cola con la app cerrada | Bajo (como extra) | Bajo | **Adoptar despues**, solo como mejora; el camino base es primer plano |
| Periodic Background Sync | **No** (NV: mismo grupo de fuentes) | Solo app instalada y segun engagement (F: https://developer.mozilla.org/en-US/docs/Web/API/Web_Periodic_Background_Synchronization_API , 2026-11-13; "experimental") | Mejor esfuerzo; sin garantia | Bajo | Bajo | Medio | **Omitir** |
| Web Push (iOS 16.4+) | Solo web app anadida a pantalla de inicio, `display` standalone o fullscreen, permiso solo tras gesto directo del usuario (F: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ , 2026-11-13). Cada `push` debe mostrar notificacion visible (F: https://webkit.org/blog/14112/webkit-features-for-safari-17-0/). Declarative Web Push desde iOS 18.4, sin SW en marcha (F: busqueda, https://webkit.org/?p=16535 ; NV de detalle). Si el usuario pulsa "No permitir", iOS no vuelve a preguntar (fuente secundaria, NV) | Si | Valor medio-bajo: avisos de cambio de companero, recordatorio de salida. No hay datos que empujar hoy | Alto (servidor, claves VAPID, tabla de suscripciones, opt-out) | Alto en privacidad | **Adoptar despues**, solo con caso claro (cambios colaborativos) |

### 2.2 Instalacion

| Capacidad | iOS | Android | Hechos | Valor | Esfuerzo | Riesgo | Veredicto |
|---|---|---|---|---|---|---|---|
| `beforeinstallprompt` | No | Si (Chrome, Samsung) (B) | Solo Chromium; en iOS la unica via es Compartir > Anadir a pantalla de inicio (B) | Medio | Bajo | Bajo | **Adoptar despues**: boton propio "Instalar" en Android, guia con pasos en iOS |
| Guia "Anadir a pantalla de inicio" iOS | Obligatoria para push, para persistencia y para quitar la barra del navegador. Desde iOS 26 cualquier sitio anadido se abre como web app por defecto con interruptor "Abrir como web app" (F: busqueda, fuente secundaria https://www.gotechtor.com/apple-web-apps-update-ios-26/ ; NV oficial) | n/a | Muy util antes del viaje (expulsion, pantalla completa) | Alto | Bajo | Bajo | **Adoptar ya** (tarjeta de 3 pasos, descartable) |
| `display-mode: standalone` | Si (matchMedia) | Si | Permite ajustar la UI instalada (B) | Bajo | Bajo | Bajo | Adoptar con la guia |
| App shortcuts del manifest | Parcial/ignorado en iOS (NV) | Si | Ya hay 4 atajos (`manifest.json`) | Bajo | Hecho | Bajo | Anadir "Hoy" cuando exista la vista |
| Badging API | Solo PWA con permiso de notificaciones (B) | Solo PWA instalada | Sin caso de uso | Bajo | Bajo | Bajo | **Omitir** |
| Web Share Target (recibir) | **No** (F: busqueda 2026-11-13, https://bugs.webkit.org/show_bug.cgi?id=194593 abierto desde 2019; fuente secundaria https://firt.dev/notes/pwa-ios/) | Si, solo instalada (F: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target , 2026-11-13; "not Baseline", experimental) | Permitiria compartir un lugar de Google Maps hacia la app | Medio en Android, nulo en iOS | Medio | Medio | **Omitir** (reabrir si iOS lo adopta); alternativa: pegar enlace de Maps en "anadir lugar" |

### 2.3 Sensores y dispositivo

| Capacidad | iOS | Android | Hechos y limites | Valor | Esfuerzo | Riesgo | Veredicto |
|---|---|---|---|---|---|---|---|
| Geolocalizacion `getCurrentPosition` | Si (desde iOS 2; fuente secundaria F busqueda, NV de matiz PWA) | Si | MDN: solo HTTPS, requiere permiso explicito, bloqueable por Permissions-Policy (F: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition , 2026-11-13). Nuestro Caddy ya declara `geolocation=(self)` | Alto: distancia al siguiente lugar, "anadir aqui", enlace de ruta | Bajo | Medio (privacidad) | **Adoptar ya**, solo bajo gesto (boton "Donde estoy") |
| `watchPosition` | Si | Si | Opciones `enableHighAccuracy`, `timeout`, `maximumAge`; alta precision gasta mas bateria (F: MDN, mismo enlace). Los navegadores pueden pausar en segundo plano (MDN no lo cubre: NV). En iOS la PWA instalada y Safari pueden guardar el permiso por separado (sin fuente: NV, probar en dispositivo) | Medio: "estoy cerca" mientras la pantalla esta abierta | Medio | Medio (bateria, permiso) | **Adoptar despues**: baja precision, `maximumAge` 30 s, parar al cerrar la hoja o al ir a segundo plano, nunca en segundo plano |
| Wake Lock | Si desde 16.4; bug en modo standalone corregido hacia 18.4 (B) | Si | Evita que la pantalla se apague mientras se sigue una ruta; se libera al ocultar la pestana, hay que reclamarlo en `visibilitychange` | Medio | Bajo | Bajo (bateria: solo con la hoja "Ahora" abierta) | **Adoptar ya**, opt-in, con interruptor visible |
| Vibration | **No** en ninguna version (B) | Si | Nunca depender de ella | Bajo | Bajo | Bajo | **Omitir**; alternativas hapticas: ninguna fiable en web iOS (el truco de `<input type=checkbox switch>` en Safari 17.4+ es NV); usar confirmacion visual y sonido opcional |
| Screen Orientation | Parcial (`lock()` no en iOS) (NV) | Si (lock solo a pantalla completa) | No hace falta: el layout ya cubre landscape | Bajo | Bajo | Bajo | **Omitir** |
| Contact Picker | **No** (experimental, Android Chrome; F: https://developer.mozilla.org/en-US/docs/Web/API/Contact_Picker_API , 2026-11-13, "limited availability"; fuente secundaria lo marca "experimental desde 14.5" en iOS, contradictoria, NV) | Si | Pide gesto cada vez; sin persistencia | Bajo: invitar companeros ya se hace por correo/enlace | Medio | Medio | **Omitir** |
| Clipboard | Si (gesto requerido) | Si | Ya usado con respaldo `execCommand` (`share.ts`, B) | Medio | Hecho | Bajo | **Ya adoptado** |
| Web Share (enviar) | Si desde 12.1 (F busqueda; B) | Si | Ya en `share.ts` | Alto: pin y ruta al companero | Bajo | Bajo | **Adoptar ya** (ampliar a pin) |
| Compute Pressure | No (NV) | Chromium; experimental (F: https://developer.mozilla.org/en-US/docs/Web/API/Compute_Pressure_API , 2026-11-13; no en Service Workers) | Pensado para videollamadas; no aplica a una web de itinerario | Nulo | n/a | n/a | **Omitir** |
| Network Information (`navigator.connection`) | **No** (fuente secundaria F: https://firt.dev/notes/pwa-ios/ ; NV oficial) | Chromium (F: MDN, "limited availability", 2026-11-13) | Informa `effectiveType`; nunca fiable en tunel o tren. Mas fiable: medir nosotros (fallos reales del cliente API, ya hecho en `offlineBanner.ts`) | Bajo | Bajo | Bajo | **Omitir**; mantener la heuristica propia |

### 2.4 Plataforma de interfaz

| Capacidad | iOS | Android | Notas | Veredicto |
|---|---|---|---|---|
| View Transitions (mismo documento y entre documentos) | 18 / 18.2 (B) | Chrome 111 / 126 (B) | Ya con guard (`motion.ts`, `main.css`); respetar `prefers-reduced-motion` | **Mantener**; no ampliar |
| Navigation API | iOS 26 (~26.2) (B) | Chrome 102 (B) | Bajo el suelo iOS 16; sin necesidad | **Omitir** |
| Scroll-driven animations | iOS 26 (B) | Chrome 115 (B) | Decorativo; mal en bateria baja | **Omitir** |
| Popover / dialog / anchor positioning | Popover 17, dialog 16, anchor 26 (B) | Si (B) | `Sheet` sobre `<dialog>` ya existe; popover de busqueda ya usado | **Mantener**; anchor positioning solo con guard |
| Speculation Rules | No en iOS (B, caniuse 2026-11-07) | Chromium | Ya en prefetch; NUNCA en `/api` ni `/auth` | **Mantener**, sin ampliar |
| bfcache | Si (parcial en PWA) (B) | Si | Perf ya mide bfcache; evitar `unload` y `Cache-Control: no-store` en paginas con datos publicos | **Mantener** |
| `Intl` (fechas, moneda, zonas) | Si | Si | Imprescindible: `Intl.DateTimeFormat` con `timeZone: 'Asia/Tokyo'`, `Intl.NumberFormat` con `currency: 'JPY'`, `Intl.RelativeTimeFormat` ("en 25 min"). Cuidado con APIs mas nuevas que el suelo (p. ej. `Intl.DurationFormat`, prohibida en BROWSER-SUPPORT) | **Adoptar ya** |
| `prefers-reduced-motion` / `prefers-contrast` / `prefers-color-scheme` | Si | Si | Contraste: `prefers-contrast: more` soportado en iOS 14.5+ (NV de version) y Chromium; ofrecer tambien un interruptor propio "Alto contraste (sol)" | **Adoptar ya** |
| WebAuthn conditional UI / credenciales | iOS 16.4 (B) | Chrome 108 (B) | Ya en login; pendiente de dispositivo para iOS 26 | **Mantener** |
| Payment Request | Apple Pay solo; (NV) | Si | Solo nota: no se cobra nada en la app | **Omitir** |

## 3. Concepto de "modo en ruta" (explicado sin jerga)

Idea: una pantalla pensada para usar con una mano, de pie, con sol y sin senal. No es otra aplicacion: es una vista del mismo viaje, que se descarga antes de salir y funciona igual con o sin red.

### 3.1 Pantallas

1. **Hoy** (portada del modo). Cabecera con fecha y ciudad, hora local de Japon y diferencia con casa. Debajo, una tarjeta grande **Ahora / Siguiente**: nombre del lugar, hora si la hay, distancia si hay ubicacion, y tres botones al alcance del pulgar: "Abrir en Maps", "Como llegar", "Hecho". Despues la lista del resto del dia (pendiente/hecho). Reservas y notas del dia aparecen como chips encima de la lista ("Entrada 10:30", "Tren: ref. ABC123").
2. **Documentos y notas del dia**. Lo critico en el mostrador: reservas, QR, PDF de entradas (adjuntos locales, ver 5.4), notas. Letra grande, fondo de alto contraste, sin cargar nada de red.
3. **Anadir aqui** (hoja inferior de 2 toques). Nombre (teclado), "usar mi ubicacion" (opcional), dia = hoy. Se guarda en el telefono al instante y queda "pendiente de enviar".
4. **Gasto rapido** (hoja inferior). Importe, moneda (JPY por defecto), categoria. Convierte con las tasas guardadas del viaje y muestra el total del dia.
5. **Compartir pin**. Del lugar actual o de mi ubicacion: hoja de compartir del sistema con enlace de Google/Apple Maps y el nombre. No sube nada a nuestro servidor.
6. **Estado de sincronizacion** (una linea siempre visible): "Todo guardado", "3 cambios pendientes", "Hay 1 conflicto". Al tocarla: lista de pendientes con reintentar y descartar.

### 3.2 Que debe haber en el telefono antes de salir ("Guardar para el viaje")

Un boton explicito en la pagina del viaje que descarga y confirma: viaje completo (dias, actividades, hotel, tramos), notas y referencias, tasas de cambio y moneda base, gastos existentes, ultimo pronostico con su hora, adjuntos (si se adopta), y el cascaron de la app. Muestra "Listo para viajar: guardado hoy a las 21:40 (840 KB)". Pide instalar la app (iOS) y llama a `storage.persist()`.

### 3.3 Que pasa al sincronizar y en conflictos

- Cada cambio hecho sin red se guarda en una cola local con: tipo, datos, hora, version (ETag) de la fila que se vio. Se envia al volver la red, en orden.
- Alta nueva (lugar, gasto): nunca choca; el servidor la acepta y devuelve el id definitivo. El id temporal local se sustituye.
- Edicion o borrado de algo existente: se envia con `If-Match` (el backend ya lo exige en viajes con editores: 428 si falta, respuesta "stale" si cambio). Si la version coincide, se aplica.
- Si no coincide (un companero edito lo mismo): no se pisa nada. Se muestra la tarjeta "Cambio en conflicto" con las dos versiones y tres botones: "Quedarme con la del servidor", "Usar la mia", "Copiar la mia como nota". Regla por defecto para campos de texto largo: no fusionar automaticamente.
- Gastos: son por usuario (rutas `/expenses` del propio usuario), por tanto sin conflictos entre companeros; solo reintentos con clave de idempotencia (a anadir en el backend para no duplicar un gasto si la respuesta se pierde).
- Orden y borrado ya enviado: si el servidor devuelve 404 o 403 (lugar borrado, rol perdido), el cambio se mueve a "No enviado" con motivo, nunca se descarta en silencio.
- Sesion caducada (401) sin red: la cola se conserva en el telefono; al volver la red se pide iniciar sesion y luego se envia. Hoy `tripCache` se borra al cerrar sesion; la cola NO debe borrarse en 401, solo en cierre de sesion voluntario (con aviso "hay 2 cambios sin enviar").

## 4. Arquitectura offline minima

### 4.1 Piezas

1. **Almacen**: IndexedDB `travelmap-trip-cache` ampliado (o una segunda base) con tablas: `trips` (ya), `outbox` (cola), `meta` (tasas, ultimo clima con hora, ultima sincronizacion), `attachments` (si se adopta). Misma regla de privacidad que hoy: clave por sujeto Keycloak, un propietario a la vez, borrado en cierre de sesion voluntario.
2. **Lectura**: pintar primero desde IndexedDB y refrescar de la red (stale-while-revalidate en el CLIENTE). El SW sigue sin ver nunca la API ni el token (decision ya tomada en `sw.js` y `tripCache.ts`, y alineada con RFC 9111 apdo. 3.5).
3. **Escritura**: capa `api/client` con `outbox`: si no hay red o falla con error de red, se encola y la UI muestra el estado "pendiente". Se vacia en primer plano: al abrir la app, `visibilitychange` a visible, evento `online` y boton "Sincronizar ahora". En Chromium, ademas, registro opcional de Background Sync (etiqueta unica) que despierta al SW solo para avisar al cliente (no puede leer el token, que esta en memoria del cliente). Por eso el vaciado real sigue en el cliente y la mejora de Background Sync es limitada: se documenta como "adoptar despues" con esa salvedad.
4. **Version de filas**: guardar el ETag recibido con cada fila leida; enviarlo en `If-Match`. El backend ya resuelve esto.
5. **Idempotencia**: cabecera `Idempotency-Key` (UUID por elemento de cola) aceptada por `POST /expenses` y `POST .../activities`. Requiere cambio de backend, pequeno.
6. **Cascaron**: sin cambios grandes. Anadir al precache la nueva pagina "Hoy" y avisar de la version nueva sin recargar en medio de un uso (ahora `skipWaiting` + `claim` puede cambiar JS bajo una pestana abierta; en modo ruta mostrar "Hay una version nueva, aplicar al terminar").
7. **Mapa**: ver 4.3.
8. **Salud**: pruebas que simulan sin red, cola con 50 elementos, expulsion de IndexedDB (la app debe pedir "Volver a descargar" en lugar de romperse), y reloj del telefono desfasado.

### 4.2 Lo que NO se hace
- No cachear respuestas de la API en CacheStorage del SW (datos por usuario).
- No depender de Periodic Sync, Background Sync ni notificaciones push para que funcione lo esencial.
- No guardar coordenadas del usuario en el servidor sin una accion explicita de compartir.

### 4.3 El mapa sin red (el hueco mas visible)

Hoy: `tile.openstreetmap.org` esta en `NETWORK_ONLY_DOMAINS` por politica de uso de OSM (no precargar ni cachear en bloque) y los tiles son opacos. Sin red, el mapa se ve vacio.
Opciones, de menor a mayor esfuerzo:
- **A (ya)**: en modo ruta, la lista de lugares es la interfaz principal; el mapa es secundario. Mostrar "Mapa sin conexion" con los marcadores sobre fondo liso (Leaflet puede pintar marcadores sin tiles) y botones "Abrir en Maps" que usan los mapas offline del propio telefono (Google Maps permite descargar areas, ver 5; Apple Maps tambien desde iOS 17, NV).
- **B**: un mapa base vectorial propio en un solo archivo (formato PMTiles servido desde el servidor propio, con rangos de bytes) de las zonas del viaje, guardado por el usuario a peticion ("Descargar mapa de Kioto, ~40 MB"). Cumple la politica de OSM (no se usa su servidor de tiles) y evita proveedores con clave. Necesita decision del propietario (almacenamiento, atribucion, generacion con datos de OSM, el CSP `img-src`/`connect-src`). No verificado aqui: tamanos reales por region y rendimiento en iPhone antiguo.
- **C**: proveedor externo con clave: descartado (este producto no usa claves de terceros, CLAUDE.md).
Recomendacion: A ahora, B como paquete posterior si la prueba con viajeros demuestra que el mapa offline importa.

## 5. Comparacion con lideres (solo fuentes publicas; no probadas por nosotros)

| Producto | Offline segun fuentes publicas | Leccion |
|---|---|---|
| Google Maps | Mapas offline gratis, por areas descargadas (fuentes secundarias de 2026; sin limite confirmado, ver ayuda de Google) | Descarga explicita por area con tamano visible; es lo que el viajero ya espera |
| TripIt | Descarga todo el itinerario al abrir con red; sin mapas offline en ningun plan; sin actualizaciones en vivo offline (fuente secundaria, 2026) | Itinerario de solo lectura offline es el minimo aceptado; el valor esta en documentos y reservas a mano |
| Wanderlog | Las fuentes discrepan: unas dicen que el itinerario abre offline en gratis, otras que mapas y rutas offline son de pago (Pro) (fuentes secundarias, 2026; una entrada de 2020 del propio blog dice itinerario basico offline en gratis) | Mapas offline es la funcion que se monetiza; confirmar precios en la app antes de comparar |

Fuentes: https://wanderlog.com/blog/?p=1131 y busqueda del 2026-11-13 (terceros). Ninguno fue verificado con la app real; tratar como orientativo.

Implicacion para nosotros: itinerario + notas + reservas offline y editable (cola) ya diferencia al producto frente a TripIt; el mapa offline (B) lo igualaria a Google Maps/Wanderlog Pro. Los tres son aplicaciones nativas con segundo plano y almacenamiento fiable; nosotros no lo tenemos en iOS, por lo que el flujo "Guardar para el viaje" y la instalacion son obligatorios.

## 6. Lista de veredictos

Adoptar ya
1. Almacen IndexedDB ampliado + `outbox` con `If-Match` e idempotencia (backend: pequena adicion).
2. Vista "Hoy" (Ahora / Siguiente, hora local y de casa) y "Guardar para el viaje" con fecha de la copia.
3. Guia de instalacion iOS (3 pasos) y boton de instalar en Android; `persist()` ya hecho.
4. Geolocalizacion puntual bajo gesto ("Donde estoy", "Anadir aqui"); distancia calculada en el telefono.
5. Wake Lock opcional en la hoja "Ahora".
6. Enlaces de Google Maps (ya) y Apple Maps (nuevo, en iOS), ruta desde ubicacion actual.
7. Web Share de pin y de ruta (ampliar `share.ts`).
8. `Intl` con zona del destino, moneda JPY y fechas relativas; tema de alto contraste para sol; respeto de `prefers-reduced-motion`.
9. Ultimo pronostico guardado con su hora; tasas de cambio guardadas.

Adoptar despues
10. `watchPosition` de baja precision con permiso explicado y parada automatica.
11. Background Sync en Chromium como extra.
12. Declarative Web Push (iOS 18.4+) para cambios de companeros, con opt-in y sin datos sensibles en el payload.
13. Mapa offline propio (PMTiles) por area descargada.
14. Adjuntos locales (PDF/QR) cifrados o al menos solo en el dispositivo.
15. Atajo "Hoy" en el manifest.

Omitir
16. Compute Pressure, Network Information, Contact Picker, Payment Request, Periodic Sync, Badging, Web Share Target, Navigation API, scroll-driven animations, Screen Orientation lock, Vibration. Motivos: sin soporte en iOS o sin valor para este caso.

## 7. Notas de privacidad

- Ubicacion: se pide solo al tocar un boton que la usa, con una frase antes del aviso del sistema ("Solo para calcular la distancia en tu telefono. No se envia ni se guarda"). Si el usuario la niega, el producto funciona igual (distancia oculta). No se solicita al cargar la pagina.
- Las coordenadas del usuario no salen del telefono, salvo al compartir un pin: ahi las comparte el sistema (hoja de compartir) y el usuario elige el destino. No hay registro en servidor ni en los eventos de producto (`recordEvent`) ni en `clientErrors` (revisar que no incluyan coordenadas).
- Notificaciones: opt-in explicito dentro de ajustes, con descripcion de que se avisa y de que no; sin texto de reservas ni notas en el payload (viajan por servidores de Apple/Google); baja en un toque. Si el usuario pulsa "No permitir" en iOS, no se vuelve a preguntar (fuente secundaria).
- Almacenamiento en el dispositivo: notas con referencias de reserva son "dato de usuario" (ver comentario en `schema.ts`). La cola y la copia siguen la regla de `tripCache.ts`: un propietario a la vez, borrado al cerrar sesion voluntaria, aviso si hay cambios sin enviar. En dispositivos compartidos, ofrecer "Borrar datos de este telefono".
- Adjuntos (PDF/QR): quedan solo en el dispositivo en esta fase; subirlos al servidor requiere diseno propio (cifrado, retencion, borrado de cuenta y exportacion `account-export`).
- Compartir pin: el enlace de mapas lleva nombre y coordenadas; avisar antes de compartir si la ubicacion es la propia.
- Geolocalizacion en el IdP/CSP: `Permissions-Policy geolocation=(self)` ya esta; no ampliar a terceros.

## 8. Lo no verificado

- Tablas de compatibilidad de MDN/caniuse no se pudieron leer (cargan por JavaScript): el soporte de iOS para Background Sync, Share Target, Network Information y Contact Picker proviene de fuentes secundarias (firt.dev, foros de Apple, bugs de WebKit abiertos) y debe confirmarse en caniuse antes de decidir.
- Permiso de geolocalizacion en PWA instalada de iOS vs Safari: sin fuente; probar en dispositivo real (iOS 16, 18, 26).
- Declarative Web Push: solo fuentes secundarias para el detalle (formato, iOS 18.4).
- Comportamiento de `watchPosition` en segundo plano y consumo de bateria: sin medicion.
- Tamanos y rendimiento de un mapa vectorial por area: sin medicion.
- Precios y planes de Wanderlog, TripIt y Google Maps: terceros, 2026; confirmar en cada app.
- Nada se probo en dispositivos reales (sandbox sin WebKit ni Firefox, igual que el informe 03).
