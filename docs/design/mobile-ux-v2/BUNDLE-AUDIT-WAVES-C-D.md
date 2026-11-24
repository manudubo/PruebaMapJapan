# Auditoria de bundle, olas C y D (WP-10 a WP-17) y latencia de borrado en escritorio

Hecha el 2026-11-24 sobre `main` en `43bf3306` (merge de WP-16, #191), rama `perf/bundle-audit`. Pregunta del dueno: si el crecimiento de gzip JS de 396357 B a 417462 B (+5.3 %) y de CSS de 40422 a 42996 B esta justificado y si se puede recortar sin cambiar comportamiento. Segunda pregunta: por que borrar un lugar en escritorio con el mapa de la vista previa visible pasa de los 150 ms del plan (WP-08).

Etiquetas: **[medido]** = salida de una build o de un test en esta maquina; **[estimado]** = calculo a partir de otra medida (se dice cual); **[no verificado]** = no se pudo comprobar aqui.

## Veredicto

1. **El crecimiento esta justificado.** De los +21105 B de JS desde `dff9b4f3` (WP-11, la cifra 396357), casi todo es codigo de funciones nuevas que vive en chunks perezosos detras de interruptores de build (modo Reordenar, anadir lugar, colaboracion, planificador con IA, cola de cambios). Lo que paga cada visita (JS y CSS que declara el HTML de cada pagina) se movio poco: las 9 paginas de ciudad -111 B, dashboard +575 B, trip +406 B, profile -129 B, recover -131 B, privacy -114 B **[medido, seccion 2]**. La unica pagina con crecimiento real es el editor: `trip-edit.html` +3995 B (+2.6 %), de WP-13, WP-14 y WP-16. Los techos de `bundle-budget.json` se subieron porque `totalJs` cuenta los chunks perezosos, no porque las paginas pesen mas.
2. **No hay codigo duplicado entre chunks ni dependencias pesadas de mas** **[medido]**: con mapas de fuentes, cada modulo fuente aparece en un solo chunk (el unico texto repetido son fragmentos de cola de 100 a 270 B, ver 3.3). Las dependencias son tres (Leaflet 42.8 KB, DOMPurify 11.4 KB, keycloak-js 8.0 KB, gzip), sin plugins de Leaflet ni librerias de fechas (se usa `Intl`).
3. **Recorte seguro enviado en esta rama: -2403 B de gzip JS (0 de CSS)** **[medido]**, mas -656 B en cada pagina de ciudad/indice, -995 B en dashboard, -1022 B en `trip-edit.html`. Queda algo por debajo del umbral de 3 KB que se fijo para decidir si valia la pena: se envia porque es mecanico, no cambia comportamiento (lo prueban los tests y los e2e de abajo) y porque baja el peso de cada visita, que es lo que mas vale (seccion 4). Techos ajustados a medida +1 %.
4. **Lo mas grande que queda y no se toco**: los textos en espanol de `authMessages.ts` (unos 2.2 KB gzip **[estimado]**: gzip del bloque `es` del fuente) viajan en el chunk `toast`, que carga todas las paginas aunque el idioma sea ingles. Es la unica excepcion al reparto perezoso por idioma. Arreglarlo exige migrar esos textos al catalogo I18N-01 (sin llamadas sincronas a `authText(key, 'es')`), cambio con riesgo de comportamiento: decision del dueno, no se hace aqui.
5. **Borrado en escritorio**: de 226 ms a 161 ms, y reordenar de 159 a 131 ms, mediana de cuatro rondas de cinco, 20 filas, CPU 6x, ventana ancha, A/B intercalado contra `main` **[medido, maquina ruidosa]**. Las mutaciones de DOM por clic bajan de 475 a 206 al borrar **[medido, determinista]**. El 150 ms se cumple en 2 de 4 rondas en esta maquina, que mide `main` unas 1.2 veces mas lento que la cifra del dueno (186 ms): ver seccion 5. No se toca el objetivo.

## 1. De donde viene el crecimiento (por paquete)

Cada fila es una build CI-like (`VITE_API_URL`, `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID`, `CI=true`) del commit indicado, medida con `measureDist` (gzip nivel 9). Los commits son la cadena lineal de `main`; WP-15 no existe. Los chunks se comparan por nombre (los hashes cambian); donde hay dos chunks con el mismo nombre (texto en y es) se suman.

| Commit | Paquete | JS total | delta | CSS total | delta |
|---|---|---:|---:|---:|---:|
| `b829b3a4` | WP-07 (#184), referencia anterior | 367525 | | 38309 | |
| `61e0162b` | WP-10 guardar para el viaje (#185) | 379585 | +12060 | 39252 | +943 |
| `dff9b4f3` | WP-11 cola de cambios (#186), **inicio de la cifra 396357** | 396357 | +16772 | 40422 | +1170 |
| `1879b958` | WP-17 planificador con IA en movil (#187) | 398685 | +2328 | 40550 | +128 |
| `24f1d97e` | panel de guardado al final (#188) | 398711 | +26 | 40550 | 0 |
| `073cd82a` | WP-14 modo Reordenar (#190, incluye `placeScope`) | 402765 | +4054 | 41483 | +933 |
| `bf9225b0` | WP-13 anadir lugar con dia por defecto (#189) | 407718 | +4953 | 42012 | +529 |
| `43bf3306` | WP-16 colaboracion visible (#191) = `main` | 417462 | +9744 | 42996 | +984 |

Suma desde `dff9b4f3`: +21105 B JS (+5.3 %) y +2574 B CSS (+6.4 %), igual que las cifras del dueno **[medido]**. Las olas anteriores (WP-10 y WP-11) pesaron mas (+28832 B) pero ya estaban en el techo de entonces.

Que chunks explican cada salto **[medido, diferencias por nombre de chunk, gzip]**:

- **WP-10**: `panel` +3882, `countries` +3687 (lista ISO, compartida con el editor), `savedTrip` +2723, `store` +1577, `trip` +1438, `mapNote` +731, `offline-trip.css` +727, `tripWeather` +410, `weatherPort` +365, `budgetApi` +315; `mapsLink` -3525 (se partio).
- **WP-11**: `mount` +9254 y `queue` +4350 (cola de cambios, perezosos), `maps` +2099 y `money` +1433 (modulos que antes iban dentro de otros chunks), `preload-helper` +1427 (ver 3.4), `mount.css` +1170, `budgetSummary` +498, `age` +427; compensado por `activityFocus` -2096, `budgetPrefill` -1248, `i18n` -1183.
- **WP-17**: `aiPlanner` +2029, `ai` (catalogo es) +566, `aiPlanner.css` +128. Todo perezoso.
- **WP-14**: `placeScope` +1888, `reorderMode` +1681 y su CSS +849, `trip-edit` +1455 (asa etiquetada, teclado, diff de marcadores), `slideRows` +388, `reorder` +245; `motion` -1805 (se partio).
- **WP-13**: `addPlace` +3355 y CSS +529, `addplace` (texto) +445, `geo` +385, `trip-edit` +936.
- **WP-16**: `collab` +4399 (texto en y es), `tripActions` +2534, `shareSheet` +2361, `collaboratorsPanel` +2124 y CSS +871, `deleteTripDialog` +1179, `share-sheet.css` +913; compensado por `transferDialog` -2295, `shareView` -1683. El texto del editor se saco de `trip-edit` (-8282) a su propio chunk `editor` (el chunk en nuevo pesa 8184, mas 170 B de cambios en el es) porque el dialogo de borrado del dashboard lo carga tambien: neto casi cero, pero esos 8.2 KB pasan a contar en lo que carga `trip-edit.html`.

Texto i18n **[medido]**: 20 chunks de catalogo es suman 43555 B gzip; ninguno aparece en el HTML de ninguna pagina; una pagina en ingles no pide ninguno y una en espanol pide solo los de su area (tokyo.html en `es-ES` pidio `core`, `site`, `mapText` en espanol). Los catalogos en viajan dentro del chunk de su pagina (p. ej. 8184 B de texto del editor, 8231 B del planificador dentro de `aiPlanner`).

## 2. Lo que carga cada pagina de arriba (HTML: script, modulepreload, stylesheet)

Mismo criterio que `bundle-budget.test.ts`. Gzip, JS / CSS **[medido]**:

| Pagina | `b829b3a4` | `dff9b4f3` | `main` | Esta rama | techo JS antes -> ahora |
|---|---:|---:|---:|---:|---|
| index.html | 60213 / 8240 | 60940 / 8240 | 60829 / 8240 | 60173 / 8240 | 61600 -> 60900 |
| 8 paginas de ciudad (tokyo...) | 59787 / 8688 | 60547 / 8688 | 60436 / 8688 | 59773 / 8688 | tokyo 61200 -> 60500; las otras 7: 135000 generico |
| dashboard.html | 63374 / 14195 | 64100 / 14195 | 64675 / 14227 | 63680 / 14227 | 68800 -> 64400 |
| trip.html | 88593 / 14643 | 92171 / 14859 | 92577 / 14891 | 91383 / 14891 | 135000 generico |
| trip-edit.html | 152594 / 23295 | 153898 / 23295 | 157893 / 23418 | 156871 / 23418 | 159500 -> 158600 |
| profile.html | 53005 / 11500 | 53715 / 11500 | 53586 / 11500 | 52702 / 11500 | 54300 -> 53300 |
| recover.html | 46770 / 10567 | 47464 / 10567 | 47333 / 10567 | 46726 / 10567 | 48000 -> 47300 |
| privacy.html | 45057 / 10090 | 45738 / 10090 | 45624 / 10090 | 45025 / 10090 | 135000 generico |
| account-deleted.html | 42144 / 9508 | 42819 / 9508 | 42707 / 9508 | 42112 / 9508 | 135000 generico |

Comprobado en el navegador (Chromium, red inactiva, 390 px, API y Keycloak cortados) **[medido]**: el HTML no declara nada que luego no se use, pero lo declarado no es todo lo que baja una pagina de ciudad: `tokyo.html` pide ademas, al cargar, `leaflet` (42801), `purify.es` (11381), `map`, `baseMap`, `leaflet.css` y otros (66865 B gzip en total), asi que una pagina de ciudad cuesta unos 127 KB de JS reales, no los 60 KB que ve el presupuesto. Es perezoso pero ocurre en cada carga: el presupuesto por pagina no lo mide. `index`, `dashboard`, `trip` y `recover` pidieron ademas `keycloak` (8000 B) en esta sonda; la especificacion `auth-lazy-anon` garantiza que un visitante anonimo con Keycloak simulado no lo pide, y no se aislo por que mi sonda (sin simular el IdP) si lo hizo: **[no verificado]**, no lo cuento como hallazgo.

Techos sin override (`pageJs` 135000 y `pageCss` 20000) cubren `trip.html`, `privacy`, `account-deleted` y 7 de las paginas de ciudad con 43 a 93 KB de holgura. Recomendacion (no hecha, ver 6): fijar overrides tambien para esas paginas.

## 3. Hallazgos

### 3.1 Texto de entorno copiado en 19 chunks (arreglado, -1961 B JS) **[medido]**

Trece interruptores de build se leian como `import.meta.env['VITE_X']` (forma con corchetes). Vite solo sustituye la forma con punto; con corchetes, y tambien con punto si la variable no esta definida, deja una copia del objeto de entorno entero (`{BASE_URL:...,VITE_API_URL:...,VITE_KEYCLOAK_CLIENT_ID:...}`) en cada chunk que la lee: 19 copias, unos 120 B gzip cada una (`trip`, `trip-edit`, `todayFlag`, `toast`, `profile`, `preload-helper`, `placeScope`, `passkeyCampaign`, `collabVisibleFlag`, `authStatusUI`, `authSession`, `aiPlanner`, `Navbar`...). Ahora se leen con punto y `build/optionalEnv.ts` define como `undefined` las que el build no recibe (las que si recibe las sustituye Vite como antes). Total JS 417599 -> 415638, bajando tambien cada pagina (index -709). Un test (`vite-env-switches.test.ts`) impide volver a la forma con corchetes y mantiene la lista igual a los nombres usados.

### 3.2 Hash de 8 caracteres en los nombres (arreglado, -579 B JS) **[medido]**

Los nombres `assets/<nombre>-<hash>.js` aparecen unas 870 veces en listas de import y mapas de precarga (`__vite__mapDeps`), y el hash no comprime. Bajar a 7 caracteres (el minimo que Rolldown acepta para este numero de chunks; con 6 la build falla con un mensaje explicito) ahorra 579 B. No cambia comportamiento ni caches.

### 3.3 Duplicacion **[medido]**

- Codigo: ningun modulo fuente esta en dos chunks (atribucion por mapa de fuentes de los 151 chunks JS). Texto repetido entre chunks con ventanas de 80 caracteres: el objeto de entorno (3.1), fragmentos de SVG de iconos (Navbar/theme/searchPanel/SearchBar/map/weatherIcons, 160 a 240 B cada uno), un bloque de `createElement` en `authStatusUI`/`passwordChangeDialog`/`recover` (156 B) y la cabecera de import de `privacy`/`account-deleted`. Juntos son unos centenares de bytes gzip: **no se tocan** (unificar iconos anade un chunk y un import por cada uno).
- CSS: 4 reglas repetidas entre chunks (199 B en bruto, menos de 100 B gzip). No se toca. `Navbar.css` (7655 B) lo cargan las 16 paginas y es un solo archivo compartido; no hay CSS repetido por pagina.
- "Pegamento" de chunks: unos 9.8 KB gzip **[estimado]** (bytes de la atribucion sin fuente, 129 chunks) son las listas `import{..}from"./x-hash.js"`, los `export{..}` y los mapas de precarga. Es el precio de tener 151 chunks; no se reagrupa (habria que reabrir el reparto de carga de cada pagina).

### 3.4 `preload-helper` como chunk propio **[medido]**

Desde WP-11 (`dff9b4f3`) el ayudante de precarga de Vite es un chunk compartido de 1427 B (1314 ahora) que cargan las 16 paginas; antes estaba dentro del primer chunk que lo usaba. Ese chunk incluye ademas `i18n/locale.ts` (444 B) y el registro de catalogos (28 B), que salieron de `i18n.js` (-1183 B). Neto de ese reparto en el HTML de cada pagina entre `b829b3a4` y `dff9b4f3`: preload-helper + i18n + Navbar pasaron de 11158 B a 11606 B (+448 B, no los +650 B de la nota original). Es un archivo mas por pagina (una peticion HTTP/2 mas); se queda: quitarlo exigiria que cada chunk con `import()` llevase su copia del ayudante (817 B cada una).

### 3.5 Idioma **[medido]**

- El catalogo es esta partido por area y cargado solo si el idioma resuelto es espanol (20 chunks, 43.5 KB gzip, 0 en el HTML). Bien.
- Excepcion: `src/auth/authMessages.ts` guarda `en` y `es` en el mismo modulo, dentro del chunk `toast` (6000 B gzip), que cargan las 16 paginas. El bloque `es` pesa unos 2.2 KB gzip **[estimado]**. Candidato a migrar a catalogo (hay 7 modulos que llaman `authText`, y `authText(key, 'es')` es sincrono con otro idioma que el de la app); riesgo de comportamiento, decision del dueno.
- El dialogo de borrado del dashboard carga el area de texto del editor completa (8184 B en ingles, 8866 B en espanol) solo para unas pocas frases; partirla en un area `deleteTrip` ahorraria unos 7 KB en esa interaccion **[estimado]** pero anade un chunk (+0.5 KB al total). No es ahorro de presupuesto, es de ancho de banda del dialogo; no se hace.

### 3.6 Dependencias y codigo muerto **[medido]**

Tres dependencias de runtime: Leaflet (un chunk, 42801 B; lo carga `trip-edit.html` de arriba y las paginas de ciudad al cargar), DOMPurify (11381 B; `trip.html` de arriba, paginas de ciudad al cargar), keycloak-js (8000 B, perezoso). Sin plugins de Leaflet, sin libreria de fechas (se usa `Intl`). Rolldown elimina las exportaciones sin uso; la atribucion por fuente no mostro modulos accesibles pero sin uso. No se midio un recuento de exportaciones muertas del codigo fuente que el bundler ya elimina.

### 3.7 Precarga **[medido]**

Los `modulepreload` del HTML son exactamente la clausura de imports estaticos de cada entrada (el test del presupuesto cuenta lo mismo). Ningun chunk perezoso esta declarado en el HTML. Lo perezoso que se pide al cargar (Leaflet y DOMPurify en las paginas de ciudad) se pide por `import()` desde el codigo de la pagina; no es una pista de precarga.

### 3.8 Tabla completa de chunks de `main` (`43bf3306`) **[medido]**

Gzip nivel 9 de cada archivo emitido (151 JS y 24 CSS; las 8 fuentes woff2 no cuentan). "inicio fase" = `dff9b4f3`; "PR" = esta rama. Un `-` es chunk nuevo o con nombre repetido (ingles y espanol, o dos modulos con el mismo nombre; el sufijo `(#1)` es por tamano). "Carga" = paginas cuyo HTML lo declara; `lazy, por X` = solo se importa con `import()` desde X.

#### JS

| Chunk | Contenido principal | gzip main | gzip inicio fase | gzip PR | Carga |
|---|---|---:|---:|---:|---|
| leaflet.js (#1) | nm/leaflet/dist/leaflet-src.js | 42801 | - | - | trip-edit |
| aiPlanner | pages/aiPlanner.ts, i18n/catalog/en/ai.ts | 42165 | 40118 | 41974 | lazy, por dashboard |
| trip-edit | pages/trip-edit/views/cityView.ts, pages/trip-edit/store.ts | 39158 | 45063 | 39045 | trip-edit |
| trip | pages/tripDetail.ts, i18n/catalog/en/trip.ts | 18323 | 18115 | 18064 | trip |
| purify.es | nm/dompurify/dist/purify.es.mjs | 11381 | 11381 | 11381 | trip |
| authStatusUI | auth/authStatusUI.ts, api/client.ts | 9425 | 9425 | 9280 | all 16 pages |
| ai.es | i18n/catalog/es/ai.ts | 9125 | 8559 | 9125 | lazy, por aiPlanner |
| mount | modules/changeQueue/sheets.ts, modules/changeQueue/ui.ts | 9021 | 9254 | 9001 | lazy, por trip |
| editor.es | i18n/catalog/es/editor.ts | 8866 | 8577 | 8866 | lazy, por editor |
| editor.js (#1) | i18n/catalog/en/editor.ts, i18n/areas/editor.ts | 8184 | - | - | trip-edit |
| keycloak | nm/keycloak-js/lib/keycloak.js | 8000 | 8000 | 8000 | lazy, por authSession |
| dashboard | pages/dashboard.ts, i18n/catalog/en/dashboard.ts | 7335 | 7032 | 7271 | dashboard |
| budgetView | pages/trip-edit/views/budgetView.ts, pages/trip-edit/ui/budgetChart.ts | 7066 | 7066 | 7054 | lazy, por trip-edit |
| Navbar | components/Navbar.ts, components/BottomNav.ts | 7052 | 7068 | 6881 | all 16 pages |
| authSession.js (#1) | auth/keycloak.ts, modules/tripCache.ts | 6945 | - | - | all 16 pages |
| profile | pages/profile.ts, i18n/catalog/en/profile.ts | 6266 | 6284 | 6108 | profile |
| toast | auth/authMessages.ts, modules/clientErrors.ts | 6000 | 6000 | 5864 | all 16 pages |
| main.js (#1) | modules/widgets.ts, i18n/catalog/en/site.ts | 5413 | - | - | 9 city pages |
| searchPanel | components/searchPanel.ts, modules/highlight.ts | 5139 | 5138 | 5132 | lazy, por SearchBar |
| search.js (#1) | modules/userSearchIndex.ts, modules/search.ts | 4137 | - | - | lazy, por otro chunk lazy |
| SearchBar.js (#1) | components/SearchBar.ts, components/searchBarStyles.ts | 3979 | - | - | 9 city pages, account-deleted, dashboard, privacy, profile, recover, trip |
| panel | modules/offlineTrip/panel.ts, modules/offlineTrip/save.ts | 3897 | 3895 | 3887 | lazy, por trip |
| countries | data/countries.ts, modules/countries.ts | 3710 | 3710 | 3703 | trip-edit, trip |
| trip.es | i18n/catalog/es/trip.ts | 3608 | 3547 | 3608 | lazy, por trip |
| model | pages/trip-edit/model.ts | 3558 | 3558 | 3551 | dashboard, trip-edit |
| collab.es | i18n/catalog/es/collab.ts | 3495 | 2454 | 3495 | lazy, por collab |
| collab | i18n/catalog/en/collab.ts, i18n/areas/collab.ts | 3358 | - | 3356 | lazy, por otro chunk lazy |
| addPlace | pages/trip-edit/addPlace.ts, modules/googleMapsLink.ts | 3356 | - | 3346 | lazy, por trip-edit |
| recover | pages/recoverView.ts, pages/recover.ts | 3327 | 3345 | 3311 | recover |
| privacy | i18n/catalog/en/privacy.ts, pages/privacy.ts | 3267 | 3268 | 3259 | privacy |
| demoLabels | data/itinerary.ts, modules/demoLabels.ts | 3218 | 3218 | 3215 | 9 city pages |
| privacy.es | i18n/catalog/es/privacy.ts | 3155 | 3155 | 3155 | lazy, por privacy |
| i18n | i18n/catalog/en/core.ts, i18n/index.ts | 3111 | 3111 | 3102 | all 16 pages |
| sharedTrips | pages/sharedTrips.ts | 2921 | 2848 | 2906 | lazy, por dashboard |
| passwordChangeDialog | modules/passwordChangeDialog.ts | 2683 | 2682 | 2678 | lazy, por profile |
| tripWeather.js (#1) | modules/tripWeather.ts | 2655 | - | - | lazy, por otro chunk lazy |
| map | modules/map.ts, modules/mapExpand.ts | 2593 | 2593 | 2581 | lazy, por main, mapEarly |
| tripActions | modules/tripActions.ts, modules/tripDuplicate.ts | 2534 | - | 2499 | lazy, por dashboard |
| calendarPanel | modules/calendarPanel.ts, modules/calendarLink.ts | 2379 | 2379 | 2376 | lazy, por trip |
| shareView | pages/trip-edit/views/shareView.ts, pages/trip-edit/sharePreview.ts | 2370 | 4053 | 2363 | lazy, por trip-edit |
| shareSheet | modules/shareSheet.ts | 2361 | - | 2352 | lazy, por tripActions |
| icsExport | modules/icsExport.ts | 2342 | 2342 | 2340 | lazy, por trip |
| accountDeleteDialog | modules/accountDeleteDialog.ts, modules/accountDeleteMessages.ts | 2317 | 2316 | 2309 | lazy, por profile |
| nav | modules/cityPage.ts, modules/nav.ts | 2315 | 2315 | 2306 | 9 city pages |
| tripCards | pages/tripCards.ts | 2245 | 2171 | 2236 | dashboard |
| queue.es | i18n/catalog/es/queue.ts | 2183 | 2183 | 2183 | lazy, por queue |
| collaboratorsPanel | pages/trip-edit/views/collaboratorsPanel.ts | 2124 | - | 2116 | lazy, por otro chunk lazy |
| tripView | modules/tripView.ts | 2121 | 2123 | 2111 | dashboard, trip |
| queue.js (#1) | i18n/catalog/en/queue.ts, i18n/areas/queue.ts | 2119 | - | - | lazy, por otro chunk lazy |
| maps | data/maps.ts | 2099 | 2099 | 2099 | 9 city pages, trip |
| cityFeed | modules/cityFeed.ts | 2087 | 2086 | 2078 | lazy, por trip |
| passkeyCampaign.js (#1) | modules/passkeyCampaign.ts | 2085 | - | - | profile |
| profile.es | i18n/catalog/es/profile.ts | 1947 | 1947 | 1947 | lazy, por profile |
| overviewMap | modules/overviewMap.ts | 1919 | 1919 | 1910 | lazy, por main, trip |
| core.es | i18n/catalog/es/core.ts | 1907 | 1907 | 1907 | lazy, por i18n |
| placeScope | modules/geocoder.ts, modules/placeScope.ts | 1890 | - | 1751 | trip-edit |
| trips.es | i18n/catalog/es/trips.ts | 1821 | 1821 | 1821 | lazy, por trips |
| dateShortcuts.js (#1) | modules/dateShortcuts.ts, i18n/catalog/en/quick.ts | 1814 | - | - | trip-edit |
| trips | i18n/catalog/en/trips.ts, i18n/areas/trips.ts | 1710 | 1710 | 1706 | dashboard, trip-edit, trip |
| reorderMode | pages/trip-edit/views/reorderMode.ts, i18n/catalog/en/reorder.ts | 1681 | - | 1674 | lazy, por trip-edit |
| baseMap.js (#1) | modules/mapGestures.ts, modules/baseMap.ts | 1466 | - | - | trip-edit |
| sheet.js (#1) | modules/sheet.ts | 1458 | - | - | profile, trip-edit |
| transits | modules/transits.ts | 1445 | 1445 | 1441 | dashboard, trip-edit, trip |
| money | modules/money.ts | 1433 | 1433 | 1429 | trip-edit |
| preload-helper | i18n/locale.ts, i18n/registry.ts | 1427 | 1427 | 1270 | all 16 pages |
| site.es | i18n/catalog/es/site.ts | 1419 | 1419 | 1419 | lazy, por main |
| store | modules/offlineTrip/store.ts | 1412 | 1412 | 1412 | lazy, por otro chunk lazy |
| failure.js (#1) | modules/failure.ts, i18n/catalog/en/failure.ts | 1386 | - | - | dashboard, trip |
| dashboard.es | i18n/catalog/es/dashboard.ts | 1374 | 1350 | 1374 | lazy, por dashboard |
| savedTrip | i18n/catalog/en/savedTrip.ts, i18n/areas/savedTrip.ts | 1370 | 1370 | 1366 | lazy, por otro chunk lazy |
| savedTrip.es | i18n/catalog/es/savedTrip.ts | 1357 | 1357 | 1357 | lazy, por savedTrip |
| inAppBanner | modules/inAppBanner.ts, i18n/catalog/en/inapp.ts | 1240 | 1240 | 1233 | lazy, por authStatusUI, trip-edit |
| h | pages/trip-edit/ui/h.ts | 1226 | 1226 | 1226 | trip-edit |
| passwordToggle | modules/passwordToggle.ts, auth/passwordRules.ts | 1128 | 1128 | 1128 | recover |
| utils | modules/utils.ts | 1046 | 1046 | 1038 | all 16 pages |
| deleteTripDialog.js (#1) | modules/deleteTripDialog.ts | 1045 | - | - | trip-edit |
| account-deleted | i18n/catalog/en/deleted.ts, pages/accountDeleted.ts | 1042 | 1041 | 1034 | account-deleted |
| theme | modules/theme.ts, data/tiles.ts | 1027 | 1027 | 1026 | all 16 pages |
| mapsLink | modules/mapsLink.ts | 980 | 980 | 980 | trip-edit, trip |
| tripAdapter | modules/tripAdapter.ts | 936 | 897 | 935 | dashboard, trip-edit, trip |
| main.js (#2) | pages/landing.ts, pages/landingHero.ts | 935 | - | - | 1 city page |
| mapText | i18n/catalog/en/mapText.ts, i18n/areas/mapText.ts | 893 | 893 | 890 | 9 city pages, trip-edit, trip |
| activityFocus | modules/activityFocus.ts | 881 | 881 | 877 | 9 city pages, trip |
| mapText.es | i18n/catalog/es/mapText.ts | 864 | 864 | 864 | lazy, por mapText |
| transferDialog | pages/transferDialog.ts | 804 | 3099 | 798 | lazy, por otro chunk lazy |
| declutter.js (#1) | modules/declutter.ts | 760 | - | - | lazy, por otro chunk lazy |
| budgetPrefill | pages/trip-edit/ui/fields.ts, pages/trip-edit/formHelpers.ts | 752 | 752 | 746 | trip-edit |
| authSession.js (#2) |  | 741 | - | - | lazy, por placeScope, recover, trip-edit |
| mapNote | modules/offlineTrip/mapNote.ts | 728 | 728 | 726 | lazy, por trip |
| countdown | modules/countdown.ts | 727 | 727 | 722 | 9 city pages, trip |
| focusBar.js (#1) | modules/focusBar.ts | 692 | - | - | privacy, recover |
| deleted.es | i18n/catalog/es/deleted.ts | 688 | 688 | 688 | lazy, por account-deleted |
| dates | modules/dates.ts | 646 | 646 | 834 | all 16 pages |
| inAppBrowser | modules/inAppBrowser.ts | 601 | 601 | 601 | all 16 pages |
| focusTarget | modules/focusTarget.ts | 550 | 550 | 550 | 9 city pages, dashboard, trip |
| mapEarly | modules/mapEarly.ts | 542 | 542 | 526 | 8 city pages |
| modalFocus | modules/modalFocus.ts | 522 | 522 | 522 | profile, trip-edit |
| formNormalizationInit | modules/formNormalization.ts, modules/formNormalizationInit.ts | 521 | 521 | 521 | 9 city pages, dashboard, profile, recover, trip-edit, trip |
| weatherIcons | modules/weatherIcons.ts | 503 | 503 | 504 | 9 city pages |
| budgetSummary | modules/budgetSummary.ts | 498 | 498 | 496 | lazy, por otro chunk lazy |
| client |  | 497 | 494 | 492 | lazy, por aiPlanner, dashboard, placeScope |
| accountDelete | modules/accountDelete.ts | 497 | 497 | 497 | profile |
| share | modules/share.ts | 452 | 452 | 452 | trip-edit, trip |
| age | modules/offlineTrip/age.ts | 451 | 427 | 446 | lazy, por otro chunk lazy |
| addplace.es | i18n/catalog/es/addplace.ts | 445 | - | 445 | lazy, por addPlace |
| motion | modules/motion.ts | 424 | 2249 | 424 | trip-edit |
| boundedFetch | modules/boundedFetch.ts | 422 | 422 | 421 | 9 city pages, trip-edit |
| quick.es | i18n/catalog/es/quick.ts | 419 | 419 | 419 | lazy, por dateShortcuts |
| markerColors | modules/markerColors.ts | 417 | 417 | 417 | 9 city pages, trip-edit, trip |
| collaboration | modules/collaboration.ts | 414 | 414 | 413 | trip-edit, trip |
| viewportKeyboard | modules/viewportKeyboard.ts | 389 | 389 | 389 | profile, trip-edit |
| slideRows | pages/trip-edit/ui/slideRows.ts | 388 | - | 410 | trip-edit |
| weatherPort | modules/offlineTrip/weatherPort.ts | 387 | 386 | 383 | lazy, por trip |
| geo | modules/changeQueue/geo.ts | 385 | - | 385 | lazy, por otro chunk lazy |
| rolldown-runtime |  | 368 | 368 | 368 | trip-edit, trip |
| destinationOrder | modules/destinationOrder.ts | 319 | 319 | 317 | dashboard, trip-edit, trip |
| budgetApi | api/budgetApi.ts | 317 | 314 | 313 | lazy, por otro chunk lazy |
| formAttrs | modules/formAttrs.ts | 311 | 311 | 311 | trip-edit |
| failure.es | i18n/catalog/es/failure.ts | 306 | 306 | 306 | lazy, por failure |
| activityLinks | modules/activityLinks.ts | 295 | 295 | 292 | trip |
| collabVisibleFlag | modules/collabVisibleFlag.ts | 274 | - | 119 | dashboard, trip-edit, trip |
| todayFlag | modules/todayFlag.ts | 266 | 266 | 119 | dashboard, trip |
| inapp.es | i18n/catalog/es/inapp.ts | 264 | 264 | 264 | lazy, por inAppBanner |
| read | modules/offlineTrip/read.ts | 262 | 263 | 260 | lazy, por trip |
| calendarApi | api/calendarApi.ts | 258 | 256 | 255 | lazy, por trip |
| tripDeletedNotice | modules/tripDeletedNotice.ts | 248 | 248 | 245 | dashboard, trip-edit |
| reorder.es | i18n/catalog/es/reorder.ts | 245 | - | 245 | lazy, por reorderMode |
| tripWeather.js (#2) |  | 228 | - | - | lazy, por trip |
| sheet.js (#2) | i18n/areas/sheet.ts, i18n/catalog/en/sheet.ts | 183 | - | - | profile, trip-edit |
| installCapture | modules/offlineTrip/installCapture.ts | 174 | 174 | 174 | trip |
| overviewLazy | modules/overviewLazy.ts | 174 | 174 | 174 | 9 city pages, trip |
| retryAfter | modules/retryAfter.ts | 163 | 163 | 163 | all 16 pages |
| dateShortcuts.js (#2) |  | 139 | - | - | lazy, por dashboard |
| deleteTripDialog.js (#2) |  | 134 | - | - | lazy, por tripActions |
| homeIntent | auth/homeIntent.ts | 133 | 133 | 133 | all 16 pages |
| passkeyCampaign.js (#2) |  | 120 | - | - | lazy, por dashboard |
| declutter.js (#2) |  | 116 | - | - | lazy, por trip |
| baseMap.js (#2) |  | 111 | - | - | lazy, por trip |
| tripsChanged | modules/tripsChanged.ts | 110 | 110 | 110 | all 16 pages |
| dom | modules/dom.ts | 96 | 96 | 96 | 9 city pages, dashboard, trip-edit, trip |
| failure.js (#2) |  | 93 | - | - | lazy, por main |
| sheet.js (#3) |  | 87 | - | - | lazy, por dashboard, profile |
| search.js (#2) |  | 85 | - | - | lazy, por dashboard |
| leaflet-src |  | 79 | 79 | 78 | lazy, por trip |
| SearchBar.js (#2) |  | 70 | - | - | lazy, por Navbar |
| focusBar.js (#2) |  | 69 | - | - | lazy, por authStatusUI |
| sheet.es | i18n/catalog/es/sheet.ts | 67 | 67 | 67 | lazy, por sheet |
| leaflet.js (#2) |  | 50 | - | - | lazy, por trip |
| editor.js (#2) |  | 49 | - | - | lazy, por tripActions |
| queue.js (#2) |  | 48 | - | - | lazy, por Navbar |
| print |  | 36 | 36 | 36 | lazy, por main |

#### CSS

| Chunk | Contenido principal | gzip main | gzip inicio fase | gzip PR | Carga |
|---|---|---:|---:|---:|---|
| Navbar |  | 7655 | 7655 | 7655 | all 16 pages |
| trip-edit |  | 6393 | 6270 | 6393 | trip-edit |
| leaflet |  | 6367 | 6367 | 6367 | trip-edit |
| todayFlag |  | 3776 | 3744 | 3776 | dashboard, trip |
| aiPlanner |  | 2986 | 2858 | 2986 | lazy, con su chunk JS |
| account |  | 1853 | 1853 | 1853 | account-deleted, privacy, profile, recover |
| budgetView |  | 1371 | 1371 | 1371 | lazy, con su chunk JS |
| mount |  | 1170 | 1170 | 1170 | lazy, con su chunk JS |
| auth-ui |  | 1059 | 1059 | 1059 | dashboard, profile, recover, trip-edit, trip |
| mapEarly |  | 1033 | 1033 | 1033 | 8 city pages |
| sheet |  | 933 | 933 | 933 | profile, trip-edit |
| share-sheet |  | 913 | - | 913 | lazy, con su chunk JS |
| trip |  | 894 | 894 | 894 | trip |
| collaboratorsPanel |  | 871 | - | 871 | lazy, con su chunk JS |
| reorderMode |  | 849 | - | 849 | lazy, con su chunk JS |
| dashboard |  | 815 | 815 | 815 | dashboard |
| offline-trip |  | 727 | 727 | 727 | lazy, con su chunk JS |
| landing |  | 585 | 585 | 585 | 1 city page, trip-edit, trip |
| print |  | 582 | 582 | 582 | dashboard, privacy, trip |
| addPlace |  | 529 | - | 529 | lazy, con su chunk JS |
| map |  | 526 | 526 | 526 | lazy, con su chunk JS |
| dateShortcuts |  | 426 | 426 | 426 | trip-edit |
| inAppBanner |  | 343 | 343 | 343 | lazy, con su chunk JS |
| failure |  | 340 | 340 | 340 | dashboard, trip |


## 4. Recortes enviados y techos

Solo cambios que quitan bytes medidos sin tocar comportamiento, con la suite existente como prueba (7770 tests de Vitest, mas los especificos de abajo). Medido con la misma build CI-like, antes y despues, gzip:

| Cambio | JS total | Detalle |
|---|---:|---|
| `main` (`43bf3306`) | 417462 | |
| Repintado del editor (seccion 5): codigo extra de las firmas | +137 | 417599 |
| Interruptores de build con la forma con punto (3.1) | -1961 | 415638 |
| Hash de 7 caracteres (3.2) | -579 | 415059 |
| **Esta rama** | **415059** | **-2403 B (-0.6 %)**, CSS 42996 sin cambio |

Por pagina (arriba, JS): index -656, ciudades -663, dashboard -995, profile -884, recover -607, privacy -599, trip -1194, trip-edit -1022.

Techos de `bundle-budget.json`, cada uno a medida + 65 B de CI + 1 %, al siguiente 100 (nota fechada en el propio archivo): `totalJs` 421700 -> 419300; `largestJs` 48000 -> 43300 (desde WP-16 el chunk mas grande vuelve a ser Leaflet, 42801); index 61600 -> 60900; tokyo 61200 -> 60500; dashboard 68800 -> 64400; trip-edit 159500 -> 158600; profile 54300 -> 53300; recover 48000 -> 47300. Holgura sobre lo medido: de 499 B (`largestJs`) a 4241 B (`totalJs`, que antes tenia 4238 B). Techos de CSS y de las demas paginas sin cambio.

## 5. Borrado y reordenacion en escritorio con la vista previa visible

Metodo: el de WP-08, sin inventar otro. `tests/e2e/perf-editor.spec.ts`, proyecto `perf`, `WIDE=1 N=20 RATES=6 RUNS=5 ... -g "custom grid"`: 20 lugares en un dia, CPU 6x por CDP, ventana de 1280 px (el mapa de la vista previa a la vista), latencia = `event.timeStamp` hasta un cuadro despues, mediana de 5 repeticiones, pagina nueva por repeticion. Para comparar: `main` y esta rama servidas a la vez (puertos 5198 y 5197), 4 rondas intercaladas, mediana de las medianas.

Maquina: 4 nucleos compartidos con otros trabajos, **muy ruidosa** (la misma configuracion dio de 133 a 276 ms en borrar entre rondas); por eso la cifra fiable es el recuento de mutaciones, y los milisegundos son una confirmacion.

### Que dominaba tras el diff de marcadores de WP-14 **[medido]**

Trazas de CDP (`Tracing`, `Profiler`) del clic de borrar a 6x: el mapa en si ya era barato (`PreviewMap.render` casi sin JS; ocultar el panel de la vista previa quitaba unos 45 ms, de los cuales el JS de `renderPreview` era unos 10). Lo caro era **rehacer listas enteras con lo mismo que ya tenian**:

1. **Cada fila del plan se repintaba al borrar o anadir un lugar**: la firma de la fila (`rowSig`) incluia el tamano del dia, que la fila solo usa para apagar "Mover abajo" en la ultima. Borrar uno repintaba 19 filas en vez de las ~8 renumeradas. Ahora la firma lleva "es la ultima".
2. **Las fichas de dia (chips) se reconstruian en cada pintado**, igual que **las filas de la leyenda de la vista previa**, que reescribian su texto y construian de nuevo dos enlaces con icono SVG por lugar. Ahora omiten el repintado cuando todo lo que muestran es igual (la firma incluye el idioma).
3. **`slideRows` alternaba lectura de layout y `animate()` por fila** (un layout forzado por cada fila que se movia; en la traza, 6 a 14 `Layout` seguidos de 1.5 a 3 ms a 6x). Ahora lee todas las posiciones y despues arranca los deslizamientos.
4. **`formatIsoDate` creaba un `Intl.DateTimeFormat` nuevo por llamada** (`toLocaleDateString(locale, options)` lo hace): unas 20 llamadas por repintado (chips del plan y de la vista previa). Ahora se guarda uno por idioma y opciones, solo cuando las opciones nombran una parte de fecha (el resto sigue por la ruta original), y se descarta si cambia el desfase horario del dispositivo (un vuelo con la pagina abierta). Un test lo prueba en dos husos 25 horas aparte.

### Resultado

| Medida (20 lugares, 6x, escritorio) | `main` | Esta rama |
|---|---:|---:|
| Mutaciones de DOM al borrar **[determinista]** | 475 | 194 |
| Mutaciones al reordenar | 212 | 74 |
| Mutaciones al deshacer | 496 | 215 |
| Borrar, ms (mediana de 4 rondas x 5; rondas) | 226 (205, 213, 239, 276) | 161 (135, 144, 177, 183) |
| Reordenar, ms | 159 (132, 148, 169, 188) | 131 (121, 130, 131, 140) |
| Deshacer, ms | 258 (160, 254, 263, 264) | 128 (124, 124, 133, 200) |
| Mutaciones por tecla (sin cambio) | 14 | 14 |

Borrar queda por debajo de 150 ms en 2 de 4 rondas. `main` mide aqui 226 ms frente a los 186 ms del dueno (esta maquina es unas 1.2 veces mas lenta); a esa escala la rama daria unos 133 ms, pero eso es una conversion, **[estimado]**, no una medida. En movil (<= 640 px) la vista previa es otra pestana y no se pinta; se benefician las filas y las fichas del plan, pero no se midio ni en mutaciones ni en milisegundos.

### Suelo que queda

En las trazas de `main` (antes de este cambio, a 6x) el manejador del clic duraba 98 a 144 ms (JS del plan, layouts forzados, `focus()`), el temporizador de la vista previa 28 a 45 ms (renumerar marcadores, leyenda, hotel que se recrea) y el resto eran cuadros de pintura y composicion, incluida la animacion FLIP: con `prefers-reduced-motion` el borrado bajaba unos 45 ms mas, pero eso quita la animacion (cambio de comportamiento, no se hace). **No se repitio la traza con la rama**, asi que no afirmo como se reparte ahora el tiempo. Quedan sin tocar, por pequenos o por tener riesgo: el marcador del hotel se recrea en cada pintado (un marcador), `centreActiveChip` fuerza un layout (~7 ms a 6x) y `paintFields` reescribe `aria-label` aunque no cambien. El objetivo (150 ms) no se modifica.

## 6. Que recomiendo no tocar, y que dejar para decidir

No tocar:

- **Los chunks perezosos de funciones** (`mount`, `queue`, `aiPlanner`, `collab*`, `addPlace`, `reorderMode`): son el crecimiento y no cuestan nada hasta que se usan.
- **Los mapas de precarga `__vite__mapDeps`** (unos 9 KB gzip sumados en 20 chunks, **[medido]** por chunk): son lo que permite que un `import()` baje sus dependencias en paralelo; quitarlos serializa cargas.
- **Reagrupar chunks pequenos** para ahorrar "pegamento" (~9.8 KB **[estimado]**): cambia lo que carga cada pagina y no se puede demostrar sin recorrer todas con e2e; el ahorro real seria una fraccion.
- **Unificar iconos SVG y los 4 bloques de CSS repetidos**: menos de 0.5 KB.
- **`preload-helper` como chunk propio** (3.4).

Para decidir (con estimacion, no hechos aqui):

1. Migrar `authMessages.ts` a catalogo con area `auth` en y es: ~2.2 KB menos en las 16 paginas **[estimado]**; riesgo en las llamadas sincronas con idioma explicito y en `i18n-voseo.test.ts`/`auth-messages.test.ts`.
2. Overrides de techo para `trip.html`, `privacy`, `account-deleted` y las 7 ciudades sin override (hoy 135000 / 20000 genericos, hasta 93 KB de holgura invisible).
3. Una medicion que incluya lo que las paginas de ciudad piden al cargar (Leaflet, DOMPurify): hoy el presupuesto ve 60 KB y la pagina baja unos 127 KB.
4. Area de texto `deleteTrip` para el dialogo de borrado del dashboard (~7 KB menos al abrirlo **[estimado]**, +0.5 KB al total).

## 7. Reproducir

```
# build CI-like (de frontend/; usar el Vite del workspace, no npx vite)
VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 VITE_KEYCLOAK_REALM=japan-trip \
  VITE_KEYCLOAK_CLIENT_ID=japan-trip-frontend CI=true node node_modules/vite/bin/vite.js build
BUNDLE_BUDGET_REQUIRE=1 npx vitest run tests/bundle-budget.test.ts      # tabla del presupuesto en GITHUB_STEP_SUMMARY
node node_modules/vite/bin/vite.js build --sourcemap --outDir /tmp/dist-sm   # atribucion por fuente (decodificando los mapas)
# latencia (build servida con vite preview; local: playwright.config con globalSetup undefined y executablePath propio)
cd tests && WIDE=1 N=20 RATES=6 RUNS=5 PERF_OUT=/tmp/perf.json SKIP_REAL_AUTH=1 CI=true PW_NO_WEBSERVER=1 \
  npx playwright test -c <config local> perf-editor -g "custom grid" --project=perf
```

Builds de comparacion: `git archive <commit>` de cada commit de la tabla 1 en un directorio aparte con los `node_modules` enlazados.

## 8. No verificado

- Las especificaciones de pila real (`real-stack-*`, `idp-*`, las que importan `kc-admin`) necesitan Keycloak y no se pudieron correr; no tocan selectores del editor ni de los chunks cambiados (se busco en ellas).
- Las mediciones en milisegundos vienen de una maquina compartida y ruidosa; son orientativas. La cifra determinista es el recuento de mutaciones.
- Movil real y WebKit: no se midio el borrado en telefono en milisegundos tras el cambio.
- Que el bloque `es` de `authMessages.ts` pese ~2.2 KB gzip en el bundle: estimado del fuente, no de un build sin el.
- Por que mi sonda de red cargo `keycloak-js` en paginas publicas sin simular el IdP (la especificacion `auth-lazy-anon`, con el IdP simulado, dice que no).

