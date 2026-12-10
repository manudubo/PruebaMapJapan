# V4-05: fluidez, velocidad percibida y sin conexion

Paquete de trabajo del barrido UX v4 (rama `wp/v4-05-fluidity`). Fuentes del problema: `00-research-and-audit.md` (secciones 3.3, 5, 6 fase 1, 8) y `01-production-findings.md` (hallazgos 1, 2, 6, 11 y la tanda 2c). La regla permanente que sale de aqui esta en `docs/practices/fluidity.md`. Convencion de este documento: **medido** (con numeros reproducibles en el repo), **observado** (visto en produccion por la auditoria, no reproducido aqui) y **no verificado** (necesita dispositivo real o la pila real).

## 1. Errores de View Transition sin manejar

**Causa (medido en el codigo).** `frontend/src/pages/tripDetail.ts` (`showView`, cambio de ciudad dentro de un viaje) llamaba `document.startViewTransition` y descartaba el objeto devuelto: sus tres promesas (`ready`, `finished`, `updateCallbackDone`) se rechazan con `AbortError` / `InvalidStateError` ("Transition was skipped") cuando una transicion nueva empieza, la pestana se oculta o el documento se reemplaza, y sin `catch` aparecen en la consola como "Uncaught (in promise)". Las otras dos llamadas (`modules/motion.ts`, `reorderMode.ts`) ya las manejaban. Las transiciones entre documentos (`@view-transition { navigation: auto }` en `core.css`) no tienen promesas en JS: no son la fuente.

**Cambio.** `runViewTransition(update)` en `modules/motion.ts` (mismo contrato que `withStageTransition`: `update` corre exactamente una vez, y las tres promesas se manejan); `tripDetail.ts` lo usa. Comportamiento visual identico.

**Pruebas.** `frontend/tests/view-transition-rejections.test.ts`: (a) rechaza las tres promesas y falla ante cualquier `unhandledRejection` de proceso; (b) `update` corre una vez si `startViewTransition` lanza y sin la API; (c) escanea `src/` y exige que todo llamador adjunte `ready.catch`, `finished` y `updateCallbackDone.catch`. `tests/e2e/no-unhandled-rejections.spec.ts`: navega entre ciudades, atras y adelante, y falla ante `pageerror` o `unhandledrejection` (**no ejecutado aqui**: el e2e necesita Playwright con navegadores; escrito contra los mismos fixtures que `city-pages.spec.ts`).

## 2. Busqueda de lugares

**Estado previo (medido en el codigo).** Ya existian espera de 650 ms, minimo 3 caracteres, cache por alcance y descarte de respuestas viejas; el proxy ya aplicaba 1 req/s al upstream, cache de 24 h y 20 busquedas/min/usuario (SEC-18, sin tocar). Faltaban: cancelar la peticion vieja, idioma (el cliente enviaba `Accept-Language: es,en` fijo, causa de los resultados mezclados), duplicados, y feedback antes de la respuesta.

**Cambios.**
- Idioma: `geocoderLanguage()` envia `en` a un lector en ingles y `es,en;q=0.5` a uno en espanol (cabecera `Accept-Language`, que el proxy ya reenvia al geocodificador y ya incluye en la clave de cache).
- Cancelacion: `PlaceSearch` crea un `AbortController` por peticion y lo aborta al teclear, enviar, pegar un enlace o limpiar; `fetchBounded` acepta la `signal` del llamador y distingue su aborto de un timeout. Una peticion abortada no es un estado de error.
- Deduplicacion: mismo nombre corto (sin mayusculas, acentos ni puntuacion) a menos de 150 m es un solo lugar; `modules/placeDedupe.ts` en el cliente (cubre el build demo) y `dedupeResults` en `backend/src/routes/geocode.ts` antes de cachear. Dos "Springfield" lejanos se conservan.
- Progresivo: al teclear aparece al instante un estado de carga (esqueleto estatico de tres filas, sin brillo animado), y si ya hay una busqueda mas corta del mismo alcance cuyas filas siguen coincidiendo ("Kinkaku" y luego "Kinkaku-ji") esas filas se muestran de inmediato como vista previa mientras llega la respuesta exacta.
- Error: boton "Try again / Reintentar" junto al mensaje; el texto escrito se conserva.
- Calentamiento: al enfocar el cuadro se cargan por adelantado el cliente de API y el token (`warmGeocoder`), para que la primera busqueda no pague los imports perezosos.
- Espera: 650 ms a 450 ms. Con 20 busquedas/min/usuario, 450 ms sigue sin superar el limite tecleando de forma normal (una busqueda por pausa); no se baja mas. El limite de 1 req/s del proxy y la politica de uso de Nominatim (UA identificable, cache, sin autocompletado agresivo) no cambian.

**Medicion (tiempo virtual, geocodificador simulado con 1500 ms; `frontend/tests/place-search-timing.test.ts`, 120 ms por tecla).**

| Escenario | Antes | Despues |
|---|---|---|
| A: ultima tecla de "Kinkaku-ji" hasta primeros resultados | 2150 ms (650 + 1500) | 1950 ms (450 + 1500) |
| B: refinar "Kinkaku" a "Kinkaku-ji", primeras filas en pantalla | 2390 ms desde la primera tecla (nada hasta la respuesta) | 0 ms (vista previa en la tecla); respuesta exacta a los 450 + 1500 ms |
| Espera sin ningun cambio en pantalla tras teclear | hasta 2150 ms | 0 ms (estado de carga en la tecla) |

El 1500 ms simulado es una cifra de modelo (los ~2,3 s de produccion menos la espera de 650 ms), **no** una medicion de red. **No verificado**: la latencia real del proxy y de Nominatim, y el efecto del calentamiento (depende de cuanto tardan los imports y el token en un dispositivo real). La reduccion real del tiempo de red solo puede venir del cache del proxy (24 h, ya existente) y de un geocodificador mas rapido; esto no lo cambia.

**Pruebas.** `tests/place-search-v4.test.ts` (aborto, vista previa, estado de carga en la tecla, duplicados, cache de sesion, idioma, `fetchBounded` con signal), ajustes en `trip-edit-placeSearch.test.ts` y `geocoder.test.ts`, y en el backend `tests/adversarial/geocode.test.ts` (duplicados dentro de 150 m, `Accept-Language`).

## 3. Crear un viaje (optimista)

**Antes (observado en produccion):** unos 5 s con el boton deshabilitado en el panel.

**Ahora.** El panel valida igual que antes, guarda los valores en `sessionStorage` (`modules/pendingTrip.ts`, sin dependencias para no engordar el panel) y navega de inmediato a `trip-edit.html?pending=1`. El editor (`pages/trip-edit/pendingCreate.ts`) muestra "Creating your trip" con el nombre y las fechas, llama a `POST /trips`, y al responder cambia la direccion a `?tripId=N` sin recargar y abre el editor con el viaje que respondio la API (se ahorra el `GET` que antes seguia a la navegacion). Si falla: frase de su tipo (`failureText`, la misma de todo el producto), "What you typed is kept.", Try again y Back to dashboard; los valores siguen guardados. Si la pagina se recarga con la peticion en vuelo, no crea otro viaje sin pedirlo: dice que no puede saber si se creo. Si el almacenamiento esta bloqueado, el panel crea el viaje como antes. Interruptor de compilacion `VITE_FEATURE_OPTIMISTIC_CREATE=off` (listado en `build/optionalEnv.ts`) para volver al camino anterior.

**Tiempo.** El cambio de pantalla es inmediato (una navegacion a una pagina estatica); el trabajo de red es el mismo POST, pero la persona ve su viaje en vez de un boton congelado. **No medido** en produccion: el tiempo hasta el editor utilizable sigue acotado por la inicializacion de sesion de esa pagina (sesion por pagina; fuera de este paquete) mas el POST.

**Pruebas.** `tests/optimistic-create.test.ts` (stash, expiracion, almacenamiento bloqueado, flag, pantalla de creacion, fallo con reintento una sola vez, volver, recarga con peticion enviada) y un caso nuevo en `dashboard-create-trip.test.ts`. La configuracion de vitest fija el flag en `off` por defecto para los tests heredados del camino de espera; los nuevos lo encienden.

**e2e (no ejecutado).** `tests/e2e/mobile-unified-errors.spec.ts`: los cuatro casos de error de crear ahora esperan la frase en la pantalla de creacion del editor; el caso de sesion expirada queda `test.fixme` porque el 401 ahora ocurre en el editor (hay que regrabarlo). Los demas e2e que esperan `trip-edit.html?tripId=` siguen validos porque la direccion se reemplaza al terminar.

## 4. Sin conexion

- **Estado util.** Sin conexion, `dashboard.html`, `trip-edit.html` y `profile.html` (estado compartido `showAuthUnavailableState`) dicen "You're offline" (antes "Can't reach the sign-in service"), mantienen Retry y Back to home y listan "Saved on this device": un enlace por viaje guardado a `trip.html?tripId=N` (que abre desde IndexedDB sin red) con cuando se guardo. Modulo cargado a pedido (`modules/offlineTrip/savedList.ts`, usa `listSavedTrips`, que ya existia sin uso); sin viajes guardados no se muestra nada.
- **Guardado "Save for the trip".** Causa del >10 s (por lectura del codigo): los cuatro pasos eran secuenciales y los archivos de la app (docenas de peticiones del service worker) iban al final. Ahora el worker arranca de inmediato en paralelo con el itinerario, y tarifas y clima corren a la vez. Progreso real: el worker envia `{ progress, done, total }` por el canal despues de cada archivo; la linea dice "Downloading the app files (23 of 40)" y la barra avanza con cada archivo. Al terminar: "Saved for offline: today at 21:40 (840 KB)" (antes "Ready to travel: ..."; en espanol "Guardado para usar sin conexion: ...").
- **Medicion.** No hay medicion de tiempo en produccion de este cambio: el orden (archivos antes del itinerario) y el paralelismo estan fijados por `tests/offline-v4-05.test.ts`; la duracion total ahora es aproximadamente el maximo de (archivos, itinerario + clima) en vez de su suma. **No verificado** en dispositivo real ni contra el worker real (los e2e `mobile-offline-trip` cambiaron solo el texto "Ready to travel" por "Saved for offline" y no se ejecutaron).
- **Pruebas.** `tests/offline-v4-05.test.ts`, `auth-status-ui.test.ts` (titulo offline y online-con-servicio-caido), `offline-trip-files.test.ts` y `offline-trip-panel.test.ts` ajustados.

## 5. Movimiento y tacto

- **Tokens.** Ya existian `--jp-dur-fast`, `--jp-dur`, `--jp-ease`; se anade `--jp-dur-press: 80ms`. No se agregaron `--jp-dur-slow` ni un resorte con `linear()` (sin uso hoy; el presupuesto de CSS compartido es estricto).
- **`:active`.** `.btn` baja a opacidad 0,85 al presionar (siempre: no es movimiento) y, bajo `prefers-reduced-motion: no-preference`, `scale: 0.97` en `.btn` y `.place-option` con `--jp-dur-press`; las filas de resultados de lugares tienen fondo de acento al presionar tambien sin hover (tactil). Esquinas cuadradas, sin sombras.
- **`@starting-style` / View Transitions con elemento compartido:** ya hay `@starting-style` para dialogos y toasts, y `site-nav`/`site-map` nombrados; no se anadio nada mas por no ser barato ni medible aqui.
- **Speculation Rules: omitido, con razon.** Ya existen (`build/speculationRules.ts`): prefetch `moderate` solo de paginas publicas, sin prerender, nada bajo `Save-Data`, con el CSP por hash. Extenderlas a `dashboard.html`/`trip.html` invierte una decision fijada por `tests/speculation-rules.test.ts` ("nunca una pagina con sesion") y el prerender ejecutaria mapa, tiles y la comprobacion de sesion en segundo plano, que es justo lo que ese test prohibe. Sin dispositivo real ni red de usuario no se puede medir si ayudaria; queda como decision del dueno (ver "no verificado").

## 6. Guardas

- Presupuesto de bundle: el JS de `index.html` sube **21 B gzip** por el titulo offline y el enlace perezoso (medido con dos builds en este entorno, `CSP_ALLOW_MISSING_ORIGINS=true`). En este sandbox el build esta incompleto (solo se emite `index.html`; `baseMap` pesa 98 KB) y el test ya excede el techo de `index.html` (64919 B antes de este paquete contra 63929), asi que **no pude confirmar el margen real: hay que correr `bundle-budget` en CI**. No se subio ningun techo. CSS: unos 150 B en el CSS compartido (`core.css`), el resto va en CSS de pagina.
- Tests fallando por causas ajenas a este paquete (presentes en la rama base): `workflows.test.ts` (4), `build-toolchain.test.ts` (1), `ui-square-corners.test.ts` (leaflet.css no instalado), y los que leen `dist/` completo (`build-target`, `csp-html-output`, `speculation-rules` "the build exists", `bundle-budget`) porque el build de este sandbox emite una sola pagina.

## 7. No verificado

Dispositivos reales (iOS Safari, PWA instalada, Android); tiempos reales del proxy de geocodificacion y de `POST /trips` en produccion; el efecto del calentamiento y de la espera de 450 ms sobre el limite de 20 busquedas/min con usuarios reales; todos los specs e2e (no ejecutados en esta sesion); el guardado con el service worker real y su progreso; el margen del presupuesto de bundle en CI; el caso de sesion expirada al crear un viaje (ahora en el editor, `test.fixme`); que Speculation Rules sobre paginas con sesion ayuden (decision del dueno).
