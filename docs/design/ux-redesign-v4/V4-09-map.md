# V4-09 Mapa con identidad: mejora rapida en Leaflet y prototipo MapLibre + OpenFreeMap

Rama `wp/v4-09-map`. Contexto: `00-research-and-audit.md` secciones 3.7, 8 ("Mapa en produccion") y 10. Los tiles raster estandar de OSM, atenuados por filtro, eran lo mas ruidoso de la pantalla (etiquetas locales densas, numeros de ruta, simbolos) frente a ~40 marcadores cuadrados.

Resumen: (1) la mejora rapida con CSS se entrega, activa por defecto; (2) el prototipo vectorial existe y funciona, **apagado por defecto y con cero bytes en el bundle por defecto**; (3) medido: es mucho mas pesado y mas lento que el raster en este entorno. Recomendacion: **adoptar mas adelante, no ahora** (seccion 5).

Todas las capturas estan en `docs/design/ux-redesign-v4/V4-09/`. Tiles reales (OSM y OpenFreeMap alcanzables desde este sandbox, via proxy).

## 1. Mejora rapida (Leaflet, por defecto)

Solo CSS en `frontend/src/styles/map.css`, sobre el panel de tiles:

| Tema | Antes | Despues |
|---|---|---|
| Claro | `saturate(.22) contrast(.9) brightness(1.05) sepia(.12)` | `saturate(.05) contrast(.6) brightness(1.18) sepia(.12)` |
| Oscuro | `invert(1) hue-rotate(180deg) brightness(.92) contrast(.88) saturate(.7)` (core.css) | `invert(1) hue-rotate(180deg) brightness(.8) contrast(.7) saturate(.35)` (regla nueva en map.css, mas especifica; core.css no se toca) |

Efecto: contraste bajo y brillo alto empujan etiquetas y numeros de ruta hacia el tono del papel: siguen legibles al acercarse, pero ya no compiten con los marcadores. No se toca la paleta de marcadores, el foco de dia, los cuadrados ni la atribucion "© OpenStreetMap contributors" (visible). Siguen sin precarga ni cache de tiles en el service worker. Se probaron tres variantes (`saturate .1 / contrast .7`, la elegida, y `grayscale .9 / contrast .55`); la elegida es la mas calmada que mantiene legibles los nombres de distrito.

Capturas (Tokyo, 1280x800): `before-tokyo-desk-light.png` / `after-tokyo-desk-light.png`, `before-tokyo-desk-dark.png` / `after-tokyo-desk-dark.png`.

Coste en bundle por defecto (gzip nivel 9, `CSP_ALLOW_MISSING_ORIGINS=true`, HEAD contra rama): JS total 444 454 a 444 451 B (-3), CSS total 50 581 a 50 635 B (+54; techo 50 930). Paginas: tokyo JS 62 323 a 62 322, CSS 10 279 sin cambio. No se sube ningun techo.

**Tinte de marcador por ciudad: no implementado, a proposito.** Hoy ningun mapa mezcla ciudades: las paginas de ciudad y la vista de viaje por ciudad muestran una sola; el mapa de resumen muestra un marcador por ciudad. No hay "cluster de varias ciudades" que agrupar, y el color por dia ya agrupa (y esta atado a la lista). Cambiarlo seria tocar la paleta, que es decision del dueno. Ver decision D5.

## 2. Prototipo vectorial (apagado por defecto)

Piezas:

- `src/modules/vectorBasemap.ts`: capa de Leaflet que dibuja un canvas MapLibre GL **debajo** de la capa de marcadores y lo sincroniza con la vista de Leaflet (`move`, `zoomanim` con `easeTo` de 250 ms, `resize`). Asi **los marcadores, el declutter, el foco de dia, la ruta, los popups y los gestos son exactamente el codigo actual** (con sus tests); solo cambia el fondo. Sin WebGL, error de estilo o del primer tile: cae al raster (`attachVectorBasemap(map, onFallback)`).
- `src/modules/vectorStyle.ts`: estilo propio minimo y puro (probado sin WebGL). Tierra, agua, parques, edificios solo desde zoom 15, calles como lineas sin contorno (las principales con un poco de peso), **sin nombres de calle, numeros de ruta, escudos, POI, numeros de casa, aeropuertos ni picos**, solo 3 capas de etiquetas (ciudad, pueblo, distrito) en tono medio con halo del color de la tierra, nombre latino primero (`name_en`, `name:latin`, local al final). Los colores salen de los tokens (`--jp-bg`, `--jp-surface`, `--jp-text`, `--jp-accent`), mezclados en JS porque MapLibre no lee variables CSS; claro y oscuro; el cambio de tema usa `setStyle` con diff (sin repedir tiles). No usa sprite.
- `src/data/tiles.ts`: `VECTOR_TILE_PROVIDER` (TileJSON, glyphs, fuente de fuente, atribucion OpenFreeMap + OpenMapTiles + OpenStreetMap, host). Fuente unica, igual que el raster.
- CSP (`build/cspPlugin.ts`): el host `tiles.openfreemap.org` entra en **connect-src** (los tiles vectoriales y glyphs se piden con `fetch`, no `img-src`) **solo si la build se hizo con `VITE_MAP_VECTOR=1`**; sin la bandera la politica es identica byte a byte. El worker se sirve como archivo propio (`maplibre-gl-worker.mjs?url` + `setWorkerUrl`), asi que `worker-src 'self'` no cambia y no hace falta `blob:`. `public/sw.js`: el host se agrega a `NETWORK_ONLY_DOMAINS` (nunca se guarda). `OPTIONAL_ENV` declara `VITE_MAP_VECTOR`.
- Bandera doble: build (`VITE_MAP_VECTOR=1`) **y** runtime (`?map=vector`). El `import()` dinamico esta dentro de `if (import.meta.env.VITE_MAP_VECTOR === '1' && ...)`; sin la bandera la rama y el chunk desaparecen. Verificado: la build por defecto no contiene ningun archivo `maplibre`/`vectorBasemap` ni la cadena `openfreemap` en ningun HTML.
- No se importa `maplibre-gl.css` (71 KB sin comprimir): el canvas se posiciona en linea. CSS extra: 0 B.
- Tests (`frontend/tests/vector-map-flag.test.ts`, 14): CSP sin el host por defecto y solo en connect-src con la bandera, sin `blob:`; host sin clave; atribuciones; SW; ningun import estatico de MapLibre; el unico import dinamico detras de la constante; la build por defecto sin chunk; el estilo no contiene capas prohibidas, tiene <=4 etiquetas, solo place, nombre latino primero, ningun host fuera del proveedor. `map-look.test.ts` amplia con los filtros de la mejora rapida.

Capturas: `vector-tokyo-light|dark.png`, `vector-kyoto-light|dark.png`, `vector-lisbon-light|dark.png` (mismos marcadores y controles encima).

## 3. Mediciones

Entorno: Chromium headless 1243 con WebGL por software (SwiftShader), proxy del sandbox, perfil nuevo (cache frio) por corrida, 5 corridas (Tokyo) y 3 (Kyoto). Script reproducible: `V4-09/measure-map.mjs`. **No es un telefono ni datos de campo**; sirve para el orden de magnitud y la comparacion relativa.

### 3.1 Peso del chunk contra los techos (`frontend/build/bundle-budget.json`)

| Concepto | gzip nivel 9 | Techo / referencia |
|---|---|---|
| `vectorBasemap-*.js` (MapLibre GL 6.21 + capa + estilo), carga perezosa | **294 261 B** | `largestJs` 43 300 B: **6,8 veces** el techo del chunk mayor |
| `maplibre-gl-worker-*.mjs` (worker, archivo propio) | **150 384 B** | no lo cuenta la herramienta (extension `.mjs`); se descarga en paralelo |
| Total perezoso al usar el mapa vectorial | **~444 645 B** | 3,2 veces todo el JS que descarga hoy una pagina de ciudad con mapa raster (140 675 B medidos) |
| `totalJs` de la build con bandera | 739 350 B | techo 453 022 B: **no pasaria** el presupuesto estricto (+294 898 B) |
| JS up-front por pagina con bandera | tokyo 62 322 a 62 592 (+270 B), trip 95 185 a 95 462 (+277 B) | techos 135 000 B: pasa |
| Build por defecto | sin cambio (ver 1) | pasa en modo estricto (`BUNDLE_BUDGET_REQUIRE=1`) |

Las paginas que no usan el mapa vectorial (y todas con la bandera apagada) pagan **0 B**. No se sube ningun techo; una build con la bandera encendida exigiria una clase de presupuesto "perezoso" (decision D1).

### 3.2 Primer pintado del mapa y bytes (Tokyo, 1280x800, mediana de 5)

| | Raster (actual) | Vectorial |
|---|---|---|
| Primer pintado de mapa (mediana; rango) | **826 ms** (390 a 993) | **2448 ms** (1923 a 3431) |
| Kyoto (mediana de 3) | 787 ms | 2367 ms |
| Peticiones de mapa, primera vista | 12 tiles PNG, 541 KB | 7 (TileJSON + 6 tiles .pbf), 548 KB, + 2 rangos de glifos 99 KB |
| JS descargado en la pagina (comprimido en el cable) | 141 KB | 437 KB |
| Tras el recorrido de prueba (90 pasos de pan + 4 zooms) | 58 tiles, 1,55 MB | 15 peticiones, 1,61 MB |
| Kyoto, primera vista | 9 tiles, 290 KB | 5 peticiones, 232 KB + 99 KB glifos |

Lectura: el vectorial pide menos peticiones y casi los mismos bytes de mapa por vista, pero el coste fijo (JS 3 veces mayor + glifos) lo hace 3 veces mas lento al primer pintado aqui. El tile vectorial de Tokyo es denso (~80 KB por tile de 512 px).

### 3.3 Fluidez de la interaccion

Recorrido por el mapa real de la app (`window.currentMap`): 90 `panBy` de un fotograma y 4 cambios de zoom (20 fotogramas cada uno), 850 fotogramas por modo.

| | Raster | Vectorial (WebGL por software) |
|---|---|---|
| Fotograma p50 / p95 | 16,7 / 50 ms | 33,3 / 116,6 ms |
| Fotogramas > 50 ms | 24 de 850 | 130 de 850 |
| Kyoto p50 / p95 | 16,7 / 33,4 | 33,3 / 116,6 |

**El vectorial salio peor, pero la comparacion esta sesgada contra el**: SwiftShader dibuja GL en CPU. En un telefono con GPU el resultado puede ser muy distinto; esta sin verificar (D4). Un limite de diseno del prototipo, no de MapLibre: por convivir con Leaflet, el fondo sigue su zoom entero (`zoomSnap` 1), asi que no hay zoom fraccionado ni giro; la ganancia de fluidez de un mapa GL "nativo" solo se obtiene reescribiendo marcadores, declutter, foco de dia y gestos sobre MapLibre (ver 5).

### 3.4 Glifos CJK y etiquetas (Kyoto y Lisbon)

- Kyoto (`vector-kyoto-*.png`): se leen "Kamigyo Ward", "Nakagyo Ward", "Higashiyama" gracias al nombre latino primero. Solo se piden los rangos de glifos `0-255` y `256-511` (99 KB, los que traen las vocales con macron).
- Lisbon (`vector-lisbon-*.png`, mismo codigo, vista movida): "Santo Antonio", "Estrela", "Misericordia", "Madalena", "Graca" renderizan con sus diacriticos; mismos 2 rangos.
- Si una etiqueta no tuviera nombre latino se usaria el local, y **el servidor de glifos de OpenFreeMap si sirve CJK** (Noto Sans Regular; verificado por descarga directa), pero a un precio alto: cada rango de 256 caracteres pesa 108 a 146 KB comprimido (medidos 10 rangos de kana y kanji comunes: 1,29 MB en total). Una ciudad japonesa con etiquetas locales necesitaria del orden de 10 o mas rangos. Por eso el estilo prefiere latino y solo cae al local.
- No verificado: render real de un nombre en kanji dentro del estilo (no hay etiqueta sin `name_en` en las vistas probadas); la descarga de rangos CJK si esta verificada.

### 3.5 Offline

- Los tiles vectoriales de OpenFreeMap **no se guardan, por diseno** (`NETWORK_ONLY_DOMAINS`), igual que los de OSM; sin red el mapa cae al fondo plano que ya existe (modo "sin tiles", WP-10) y los marcadores siguen funcionando.
- Un "viaje guardado" con mapa de verdad sin conexion necesita **PMTiles propio**: un archivo `.pmtiles` extraido (Protomaps / `pmtiles extract`) para la region del viaje, alojado por el dueno y leido con range requests; para offline real hay que cachearlo en el service worker (fuente: docs de MapLibre y Protomaps, citadas en 00 3.7) mas los glifos y el estilo. Eso **contradice la regla actual de CLAUDE.md** "nunca precargar ni cachear tiles en el SW" (pensada para el servidor de OSM): hay que reescribirla distinguiendo tiles propios (D3).
- Tamano estimado (SIN VERIFICAR, no se descargo ninguna extraccion): un pais pequeno como Portugal, del orden de cientos de MB a z0-z14; Japon completo, del orden de 1 a 2 GB; una extraccion por ciudad (bbox de Kyoto o Tokyo, z0-z14) probablemente decenas a pocos cientos de MB. Hay que medirlo con `pmtiles extract` antes de decidir; el almacenamiento y el ancho de banda saldrian por Funnel (coste ya conocido del dueno).

### 3.6 Costo de mantenimiento

- Dependencia nueva de ~1,1 MB sin comprimir, version mayor 6.x con cambios de empaquetado (worker separado en `.mjs`), que obligo a `setWorkerUrl` y a un import `?url` para respetar la CSP. Cada subida de mayor puede romper eso.
- Estilo propio = esquema OpenMapTiles (capas y campos de OpenFreeMap) a mantener; OpenFreeMap fecha el set de tiles en el TileJSON (hoy `.../planet/20261122_124456_pt/...`), asi que los cambios de esquema son su decision.
- OpenFreeMap es un servicio publico "tal cual", sin SLA; atribucion triple obligatoria (ya implementada). Un servidor propio (PMTiles) cambia riesgo de terceros por operacion propia.
- Dos caminos de basemap (raster y vector) con la bandera: el doble de superficie de pruebas hasta que uno se retire.
- Requiere WebGL: hay caida a raster, pero es un camino mas que probar en dispositivos viejos.

## 4. Guardas

- `tsc --noEmit`: limpio.
- Vitest completo: 8276 pasan; **6 fallan por causas ajenas** a este trabajo: 5 son `workflows.test.ts` / `build-toolchain.test.ts` sobre `.github/workflows/qa-continuous-audit.yml` (el archivo viene en el commit base `cd00b8c`, no se toco); el sexto era un falso positivo del ratchet i18n sobre el id de fuente del servidor de glifos, corregido moviendo el identificador a `src/data/tiles.ts` (carpeta exenta por diseno).
- Tile guard, `tile-provider`, CSP (`csp-plugin`, `csp-html-output`), `vite-env-switches`, `map-look`, `vector-map-flag`: verdes. Presupuesto de bundle en modo estricto (`BUNDLE_BUDGET_REQUIRE=1`) sobre la build por defecto: verde, sin subir techos.
- No se corrieron las specs e2e de Playwright ni `npm run check:tiles`.

## 5. Recomendacion

**Adoptar mas adelante (no ahora). Dejar la mejora rapida en produccion y el prototipo apagado.**

Razones: la mejora rapida ya resta buena parte del ruido a coste cero de bytes. El vectorial da el mapa mas calmado y con identidad (ver capturas) y puede hacer el viaje guardado offline con PMTiles, pero hoy cuesta ~445 KB gzip perezosos (6,8 veces el techo del chunk mayor) y, en condiciones iguales de este entorno, 3 veces mas de tiempo al primer pintado; la fluidez en telefono real esta sin medir. Con la capa bajo Leaflet no se obtiene la fluidez propia de GL.

Si el dueno quiere seguir, el orden razonable es: (a) medir en telefono real y con datos de campo; (b) decidir si el vectorial se carga solo en la pagina de viaje guardado o tras un gesto "mapa detallado"; (c) PMTiles propio para offline; (d) solo entonces evaluar reescribir marcadores sobre MapLibre.

### Decisiones que necesito del dueno

- **D1** Presupuesto: aceptar una clase "perezoso" en `bundle-budget.json` (p. ej. ceiling ~450 KB gzip para el chunk del mapa vectorial + worker) o no adoptar. Sin esto la build con bandera no pasa el modo estricto.
- **D2** Proveedor: depender de OpenFreeMap (gratis, sin SLA, atribucion triple) o alojar PMTiles propio (operacion y almacenamiento por tu servidor).
- **D3** Reescribir la regla de CLAUDE.md "nunca precargar/cachear tiles en el SW" para permitir cachear tiles propios de un viaje guardado (la regla de OSM sigue igual).
- **D4** Medicion en un telefono real (modelo y red) para fluidez y primer pintado; con eso se cierra o no el caso.
- **D5** Tinte por ciudad: hoy ningun mapa mezcla ciudades. Si quieres un anillo o borde por ciudad en el mapa de resumen o en un futuro mapa multi-ciudad, hay que definirlo (no cambia la paleta de dias).
- **D6** Rango de alcance: si el mapa vectorial es solo para viaje guardado o tambien para las ciudades de demostracion.

### Decisiones tomadas (2026-12-07, el dueno delego en el criterio)

- **D1** No adoptar todavia: no se crea la clase "perezoso" en `bundle-budget.json`. El prototipo queda detras de la bandera, apagada.
- **D2** Si se adopta mas adelante, OpenFreeMap (gratis, sin operacion propia); PMTiles propio solo si falla el servicio.
- **D3** La regla de CLAUDE.md sobre tiles no cambia.
- **D4** Pendiente: la medicion en telefono real decide si se retoma.
- **D5** Sin tinte por ciudad: ningun mapa mezcla ciudades hoy.
- **D6** Si se retoma, solo para viajes guardados, no para las ciudades de demostracion.

## 6. Como probar el prototipo

```
VITE_MAP_VECTOR=1 CSP_ALLOW_MISSING_ORIGINS=true npx vite build --outDir /ruta/dist-vector --emptyOutDir
npx vite preview --outDir /ruta/dist-vector
# abrir /PruebaMapJapan/tokyo.html?map=vector
```
Con la bandera de build apagada (por defecto) `?map=vector` no hace nada.
