# 05 - Rendimiento mobile, PWA y accesibilidad (diagnóstico y paquetes de trabajo)

Fecha: 2026-11-07. Base: `b8e4f4e` (main). Solo análisis: no se tocó código ni se hizo commit.

Etiquetas: **MEASURED** (comando/script indicado), **SOURCED** (link + fecha de acceso 2026-11-07), **ASSUMED** (estimación mía, no comprobada), **UNVERIFIED** (lo intenté y no pude confirmarlo).

Artefactos de medición (scratchpad, no van al repo): `/tmp/claude-0/-home-user-PruebaMapJapan/1ff9e1ee-4f5e-5bf0-b4e8-fa7107aa7a88/scratchpad/p05/` (`perf.mts`, `audit.mts`, `server.mjs`, `sizes.mjs`, `*.json`, `lh-index.json`, `lh-tokyo.json`).

## 0. Resumen ejecutivo

1. **Mayor problema medido: CLS en páginas de ciudad.** Lighthouse mobile da CLS 0.302 y LCP 4.3 s en `tokyo.html` (performance 67). Con red lenta la mía da CLS 0.71. Causa: `#day-selector` llega vacío en el HTML y lo rellena `map.ts` cuando termina de cargar el chunk de Leaflet (empuja 94 px el mapa y la leyenda); además el footer y la sección de widgets se insertan tarde. (MEASURED, sección 3.)
2. **El Service Worker precachea 78 archivos = 605 KB de transferencia (1,39 MB crudos) en la primera visita**, desde el `DOMContentLoaded`, incluyendo 4 fuentes latin-ext (143 KB) que un usuario en inglés/español nunca usa, el planner de IA (41 KB gz) y el editor (42 KB gz). Compite con el LCP en redes lentas. (MEASURED, `sw.js:27`, `swVersionPlugin.ts:36-45`.)
3. **keycloak-js y el check-sso corren en TODAS las páginas, también las públicas** (`Navbar.ts:45` -> `keycloak.ts:begin()` sin consultar `hasSessionHint`). Cuesta un iframe oculto y peticiones a Keycloak por cada carga anónima. (Código leído; el coste en red real es ASSUMED porque Keycloak estaba mockeado.)
4. Lo que ya está bien: landing (Lighthouse 97, CLS 0.001, hero AVIF precargado), a11y Lighthouse 100 en ambas, bfcache restaura las 5 páginas probadas, reflow a 320 px sin scroll horizontal, `@view-transition` ya existe, tiles OSM excluidos del SW, ningún destino táctil por debajo de 24 px.
5. Compresión: Caddy sirve `encode zstd gzip`, sin brotli ni precompresión. Brotli q11 ahorra 13-14 % sobre gzip en el JS inicial (MEASURED). Safari no soporta zstd según mi conocimiento (ASSUMED), así que esos usuarios reciben gzip.

## 1. Metodología y límites

| Qué | Cómo | Etiqueta |
|---|---|---|
| Build | `cd frontend && CSP_ALLOW_MISSING_ORIGINS=true npx vite build --outDir <scratchpad>/p05/dist` (base por defecto `/PruebaMapJapan/`). `npm run build` falló una vez en `tsc` con TS5101 (`baseUrl` deprecado, mensaje de TypeScript 6) porque otro proceso del entorno tocó `node_modules` transitoriamente; `npm run typecheck` pasa después con TS 5.9.3. Ruido de entorno, no del repo. | MEASURED |
| Servidor | `server.mjs` imita `deploy/selfhost/caddy/frontend-selfhost.caddy`: gzip nivel 6, `/assets/*` immutable 1 año, `icons`/`demo-hero*` 1 día, resto `no-cache` + ETag | MEASURED |
| Perfil | Chromium 1243 headless `--no-sandbox`, descriptor Pixel 7 (412x915, DPR 2.625, táctil). CDP: CPU 4x; perfil `slow4g` = 1,6 Mbps bajada / 750 kbps subida / 150 ms latencia (valores de Lighthouse); perfil `cpuonly` = solo CPU 4x | MEASURED |
| Límite de la red simulada | El TTFB medido fue 5-12 ms: en localhost el efecto de la latencia de CDP es parcial, así que los tiempos `slow4g` son cotas inferiores. El ancho de banda sí se aplicó. La velocidad real del host respecto a un Moto G Power no se calibró para mi script (Lighthouse sí: `benchmarkIndex` 2139, CPU 4x). | MEASURED / ASSUMED |
| Mocks | Keycloak, API y Open-Meteo/allorigins/tiles respondidos al instante con los fixtures de `tests/e2e/fixtures` (por eso dashboard y trip miden solo coste del frontend). Los bytes del SW (precache) NO entran en la medición de la página: se calculan aparte, estáticamente. | MEASURED |
| Métricas | `PerformanceObserver` (paint, LCP, layout-shift con ventana de sesión, longtask, event timing). TBT = suma de (tarea larga - 50 ms) desde FCP, hasta 3,5 s tras `load`. INP = mayor interacción de un único toque (no es INP de campo). | MEASURED |
| Lighthouse | `lighthouse@12` (instalado en el scratchpad), `--form-factor=mobile` (emula "moto g power (2022)"), throttling simulado por defecto, sin mocks, contra mi servidor. Los tiles OSM y Keycloak:8080 fueron red real o error (de ahí "errors-in-console" en ambos). | MEASURED |
| Repeticiones | 3 en frío, 2 en caliente (mediana). Dashboard en `slow4g`: la primera tanda dio FCP 0 por una lectura prematura; se repitió con espera de 12 s (1 repetición). | MEASURED |

## 2. Métricas base por página

### 2.1 Tamaño del build (carga inicial = scripts de `<head>` + sus imports estáticos + CSS; sin chunks lazy)

`node p05/sizes.mjs` sobre el `dist/` propio. Tamaños en bytes crudo / gzip -9 / brotli q11.

| Página | HTML gz | JS inicial raw / gz / br (n) | CSS inicial raw / gz / br |
|---|---|---|---|
| index | 4.547 | 155.005 / 51.546 / 44.648 (9) | 40.302 / 7.999 / 7.146 |
| tokyo (= las otras 7 ciudades, idéntico) | 1.462 | 152.997 / 50.561 / 43.822 (8) | 40.302 / 7.999 / 7.146 |
| dashboard | 3.157 | 199.945 / 68.273 / 59.949 (15) | 56.438 / 11.839 / 10.435 |
| trip | 3.542 | 406.201 / 134.501 / 118.030 (20) | 70.990 / 17.832 / 15.811 |
| trip-edit | 2.445 | 448.193 / 141.057 / 123.199 (15) | 81.535 / 19.804 / 17.626 |
| profile | 2.109 | 148.845 / 48.918 / 42.549 (5) | 47.500 / 9.826 / 8.705 |
| recover | 1.577 | 136.700 / 45.526 / 39.452 (6) | 47.500 / 9.826 / 8.705 |
| privacy | 4.449 | 133.009 / 43.741 / 37.722 (4) | 47.500 / 9.826 / 8.705 |
| account-deleted | 1.921 | 125.305 / 40.824 / 35.321 (3) | 47.500 / 9.826 / 8.705 |

Los valores gzip coinciden con `frontend/build/bundle-budget.json` (index 51.546 de 52.100; tokyo 50.561 de 51.100; trip 134.501 de 135.000). El presupuesto actual **no cubre fuentes, imágenes, ni el chunk de Leaflet que una ciudad descarga justo después** (43.350 B gz de `leaflet-*.js` + 6.460 de `baseMap-*.css` + `map-*.js` 2.980 + `baseMap-*.js` 1.250).

Fuentes: 8 woff2 (latin 400/500/600/700 = 23,7 a 24,5 KB c/u; latin-ext = 35 a 36 KB c/u), `font-display: swap`, fallback con `size-adjust` (`main.css:5-12`), **sin `<link rel="preload">` de fuente** en ninguna página. Una página en frío descarga 4 woff2 = 97.664 B (MEASURED en ciudad y en trip). Hero: `demo-hero-640.avif` 7,7 KB (landing móvil), jpg de respaldo 76,9 KB.

### 2.2 Ejecución en Pixel 7 emulado, CPU 4x + 4G lenta (mediana)

`npx tsx p05/perf.mts <out.json> slow4g 3` desde la raíz del repo. "Caliente" = segunda visita con SW instalado.

| Escenario | FCP ms | LCP ms | CLS | TBT ms | tarea más larga ms | INP (toque) ms | KB red | Peticiones |
|---|---|---|---|---|---|---|---|---|
| landing frío | 740 | 740 (hero AVIF) | 0,0006 | 44 | 105 | sin dato (no se encontró destino táctil) | 169 | 19 |
| landing caliente | 236 | 236 | 0,0017 | 0 | 66 | sin dato | 0,1 | 20 |
| ciudad (tokyo) frío | 544 | 1.408 (h3 de widgets) | **0,708** | 202 | 245 | 80 | 231 | 39 |
| ciudad caliente | 108 | 240 | **0,299** | 40 | 90 | 88 | 1,4 | 36 |
| dashboard frío (1 rep, espera 12 s) | 740 | 1.156 (h1) | 0 | 0 | 0 | sin dato | 421 | 70 |
| trip frío | 752 | 2.508 (p descripción) | **0,125** | 293 | 208 | sin dato | 270 | 43 |
| trip caliente\* | 748 | 2.344 | 0,125 | 110 | 138 | sin dato | 270 | 43 |

\* En dashboard y trip la "visita caliente" no usa el SW: ni `dashboard.ts` ni `tripDetail.ts` lo registran (solo `main.ts:86`), y mi primera visita fue a esa misma página. Los bytes son idénticos al frío. Ver hallazgo S3.

Perfil solo-CPU (4x, red sin limitar, 2 repeticiones): landing FCP 192-220; ciudad FCP 152-160, LCP 260-268, **TBT 223-230**, CLS 0,001 (la red rápida oculta el CLS); dashboard FCP 380-500 / LCP 572-592 / 461 KB / 86-90 peticiones; trip FCP 148-164, **LCP 712-848, TBT 218-253**.

### 2.3 Lighthouse 12 mobile (simulado, moto g power 2022, sin mocks)

`lighthouse <url> --form-factor=mobile --only-categories=performance,accessibility,best-practices,pwa` en `lh-index.json`, `lh-tokyo.json`.

| Página | Perf | A11y | Best practices | FCP | LCP | TBT | CLS | SI |
|---|---|---|---|---|---|---|---|---|
| index | 97 | 100 | 96 | 1,9 s | 2,3 s | 30 ms | 0,001 | 1,9 s |
| tokyo | **67** | 100 | 93 | 1,8 s | **4,3 s** | 190 ms | **0,302** | 1,8 s |

Detalle de tokyo: el elemento LCP es **un tile PNG de OSM** (`tile.openstreetmap.org/12/3637/1612.png`), con 247 ms de "resource load delay" y 334 ms de duración tras la cadena HTML -> main.js -> chunk map -> leaflet; Lighthouse marca `lcp-discovery`, `render-blocking` (ahorro estimado 300 ms: `main.css` 40 KB bloquea el render), `unused-javascript` (50 KiB), `layout-shifts` y `cls-culprits` con `#map` (top 300 -> 650) como culpable. `errors-in-console` en ambos: Keycloak :8080 inexistente en mi entorno (no es un fallo del repo). No hay Lighthouse "PWA" categoría en v12, así que la instalabilidad se revisó a mano (sección 5).

### 2.4 Umbrales vigentes (Core Web Vitals)

- INP: bueno <= 200 ms, malo > 500 ms, percentil 75, mismo umbral en móvil y escritorio. LCP <= 2,5 s, CLS <= 0,1 (valores estables). SOURCED: <https://web.dev/articles/defining-core-web-vitals-thresholds> (última actualización 2025-05-07, acceso 2026-11-07). No encontré revisión 2026 de estos umbrales. Un blog secundario que daba umbrales separados por dispositivo contradice la fuente oficial y lo descarto.
- WCAG 2.2 AA añade 2.5.8 (destino mínimo 24x24 CSS px, con excepciones de espaciado/enlaces en línea), 2.4.11 (el foco no puede quedar totalmente oculto por contenido del autor) y 2.5.7 (toda acción de arrastre necesita alternativa de un solo puntero). SOURCED: <https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/> y guías secundarias (Deque, WebAIM), acceso 2026-11-07.
- Speculation Rules: reglas de documento con `eagerness` (Chrome 121-122), límites de concurrencia (eager hasta 10 prerenders; moderate/conservative 2), entrega por cabecera `Speculation-Rules`, y `Cache-Control: no-store` en el destino impide el prerender. SOURCED: <https://developer.chrome.com/blog/speculation-rules-improvements> y <https://specification.website/spec/performance/speculation-rules/> (secundaria, "updated" 2026-05-30), acceso 2026-11-07. No encontré notas de versión de Chrome de 2026 ni datos de bfcache para páginas prerenderizadas (UNVERIFIED).

## 3. Cuellos de botella ordenados por impacto

| # | Cuello de botella | Impacto medido | Paquete |
|---|---|---|---|
| 1 | CLS de ciudad: botones de día creados por JS tras el chunk de Leaflet; footer y `widgets-section` insertados tarde | CLS 0,302 (Lighthouse) / 0,708 (4G lenta) / 0,299 en caliente; "malo" > 0,25 | P1 |
| 2 | LCP de ciudad = tile OSM, tras cadena de 4 saltos de JS | LCP 4,3 s Lighthouse; preload/modulepreload ausentes | P1 |
| 3 | Precache del SW de 78 archivos al instalar (605 KB transferidos, 1,39 MB crudos) desde DCL | ~440 KB extra en la primera visita tras descontar lo ya cargado (ASSUMED: lo ya cacheado en HTTP no se vuelve a pedir); compite con LCP en red lenta | P3 |
| 4 | keycloak-js + check-sso eager en páginas anónimas | keycloak-js 26,1 KB min / 8,2 KB gz (esbuild aislado, MEASURED) dentro del chunk `Navbar` de 36,9 KB gz que va en toda página; iframe y peticiones por carga | P2 |
| 5 | `main.css` único de 40 KB (8 KB gz) bloquea el render en todas las páginas; cobertura inicial 13-34 % | Lighthouse: 300 ms de ahorro por render-blocking | P1 |
| 6 | trip: 134,5 KB gz de JS inicial, LCP 2,5 s (4G lenta), TBT 293 ms, CLS 0,125 (H1 y footer) | trip es la página más cara del flujo móvil | P5 |
| 7 | Fuentes: 4 woff2 estáticos (97,7 KB) sin preload, y 8 en el precache | FOUT/ajuste de layout mitigado por `size-adjust`; coste de red sin preload | P1 + P3 |
| 8 | Sin brotli; sin precompresión; `encode` dinámico | -13 % de JS inicial posible (51,5 -> 44,6 KB en index) | P7 |
| 9 | Terceros en ciudad: Open-Meteo (1), proxies públicos allorigins.win (2) y corsproxy.io (fallback) para el RSS de noticias | 3 orígenes de terceros sin preconnect; los proxies públicos son frágiles y exponen el consulta al tercero | P1 |
| 10 | TBT 200-230 ms (CPU 4x) en ciudad | sin perfil de CPU por función (no medido) | P1 |

## 4. Hallazgos con archivo:línea

### Carga y CSS
- **L1** `frontend/src/modules/map.ts:81-96`: `#day-selector` vacío en el HTML (`tokyo.html`, `<div class="day-selector" id="day-selector" ...>`) y rellenado dentro del módulo lazy; es la fuente del CLS 0,3-0,7. La misma lógica de datos (`ITINERARY`) está disponible sin Leaflet en el chunk `itinerary`. (MEASURED: `layout-shift` con `previousRect` 206 -> `currentRect` 300 para `.leaflet-container`, `.legend` +94 px.)
- **L2** `frontend/src/modules/widgets.ts:15-19`: `pageCard.appendChild(section)` añade el bloque de widgets después de pintar; el footer (`.site-footer`, `main.css:2616`) salta de y=720 a 0 (MEASURED: 0,09 de CLS en visita caliente). Reservar altura mínima.
- **L3** `frontend/src/main.ts:107` (`initializeMap` -> `import('@/modules/map')`): el chunk de Leaflet (43 KB gz) solo se pide cuando `main.js` ejecuta; sin `<link rel="modulepreload">` en las ciudades. (MEASURED: LCP = tile OSM.)
- **L4** `frontend/src/styles/main.css:5-88`: 8 `@font-face`; sin preload. `main.css:90-2655` es una sola hoja de 2.655 líneas. Secciones que una página pública no usa en el primer pintado: ciudad (`750-1359`: header, day-selector, map, legend, widgets), landing (`220-330`), impresión (`1910-2130`), estado de auth y código OTP y passkey (`2132-2551`). ~1.300 de 2.655 líneas son específicas de página (ASSUMED por inspección de cabeceras de sección; la cobertura real al cargar es 13 % landing, 34 % ciudad, 16 % dashboard, 19 % trip, 13 % profile, MEASURED con `page.coverage.startCSSCoverage`, y subestima reglas de estados/diálogos que sí se usan después).
- **L5** `frontend/vite.config.ts:36-40`: `manualChunks` solo separa `leaflet`; `target: 'esnext'`. No hay `build.cssCodeSplit` ajustado ni plugin de compresión. Los chunks `Navbar-*.js` (114 KB crudos) agrupan i18n core, auth y el componente; todo página lo carga.
- **L6** `frontend/index.html:13-15,70-79`: el hero está bien resuelto (preload AVIF por `media`, `image-set` AVIF/WebP/JPG, `fetchpriority="high"`); mantenerlo como patrón.

### Auth en el camino crítico
- **A1** `frontend/src/components/Navbar.ts:45` y `frontend/src/auth/keycloak.ts:begin()` (`~line 735`): `initKeycloak()` se llama en cada `connectedCallback` y `begin()` siempre llama a `startAttempt()` (check-sso con iframe oculto, `keycloak.ts:596-609`), sin comprobar `hasSessionHint()` (`keycloak.ts:174`). El tope es `AUTH_INIT_TIMEOUT_MS = 4000` (`keycloak.ts:56`); el comentario del propio mock cita que keycloak-js espera 10 s al iframe de cookies de terceros (`tests/e2e/fixtures/mockKeycloak.ts:11-17`).
- **A2** `frontend/src/components/searchPanel.ts:282`: `initKeycloak()` en el panel de búsqueda también. Mismo gate.

### Service Worker (`frontend/public/sw.js`)
- **S1** `sw.js:27` + `frontend/build/swVersionPlugin.ts:36-45`: `BUILD_ASSETS` lista TODO `dist/assets/` (78 archivos: 61 JS = 334 KB gz, 9 CSS = 30 KB gz, 8 woff2 = 240 KB). `sw.js:67-68` los pide todos en paralelo en `install`. MEASURED con script Node sobre `dist/sw.js`.
- **S2** `frontend/src/main.ts:80-95`: el registro ocurre en `init()` (DCL), no en `load`/idle. En redes lentas la instalación compite con el render inicial.
- **S3** El registro vive solo en `main.ts` (landing y ciudades). `dashboard.ts`, `tripDetail.ts`, `profile.ts`, `recover.ts`, `privacy.ts` no registran; quien llega directo a `dashboard.html` (retorno de login) no instala el SW. Además `PRECACHE_ASSETS` (`sw.js:7-22`) solo incluye las 9 páginas públicas: sin `dashboard.html`, `trip.html`, `trip-edit.html`, `profile.html`; offline cae a `index.html` para esas URLs (`sw.js:124-127`).
- **S4** `sw.js:114-130`: navegación network-first sin tiempo límite ni navigation preload. En "lie-fi" la página espera al fetch completo antes de caer a la caché. Una estrategia stale-while-revalidate o network-first con tope de 2-3 s mejora el offline percibido sin romper la política de redeploy.
- **S5** `sw.js:80,99`: `skipWaiting()` + `clients.claim()` y borrado de cachés viejas en `activate` (`sw.js:94-101`): una pestaña abierta con el JS de la versión N puede pedir un chunk lazy cuyo hash ya no existe en el servidor y que acaba de borrarse de la caché. `clientErrors.ts` ya ignora el aborto por navegación; falta una pantalla "nueva versión disponible, recargar".
- **S6** Tiles: `sw.js:32-37` deja `tile.openstreetmap.org` en red solamente (cumple la política del dueño). Nominatim (`nominatim.openstreetmap.org`, geocodificador en el editor) y `api.allorigins.win`/`corsproxy.io` están en la lista de CSP; Nominatim NO está en `NETWORK_ONLY_DOMAINS`, pero al ser cross-origin y no `basic` no se guarda (`sw.js:140`); aun así conviene añadirlo por claridad. (Código leído.)
- **S7** Bien hecho, mantener: filtro por `Authorization` (`sw.js:110`), exclusión de `/api` y `/auth` same-origin (`sw.js:48-55`), `ignoreVary` (`sw.js:137`), precache por `Promise.allSettled` con fallo solo si ninguno cachea (`sw.js:63-78`), prefijo de caché (`sw.js:5`).

### Manifest (`frontend/public/manifest.json`)
- **M1** El icono `maskable` apunta al MISMO `icon-512.png` que `any` (líneas de `icons`): un icono maskable necesita zona segura (80 % central) o el sistema lo recortará. Faltan iconos maskable propios.
- **M2** Sin `id`, sin `screenshots` (no hay UI de instalación enriquecida en Chrome Android), `shortcuts` sin `icons`, solo 3 atajos fijos (Tokyo, Kyoto, Osaka) en vez de "Mis viajes". `theme_color` `#0071e3` difiere del `<meta name="theme-color" content="#f5f5f7">` de las páginas (hay que decidir y alinear; en modo oscuro tampoco hay variante con `media`). `lang` solo `en` aunque hay UI en español. `manifest.json` precacheado pero `start_url ./index.html` bien con `scope ./`.
- **M3** Instalabilidad: cumple los criterios de Chrome (manifest con `name`, iconos 192 y 512, `start_url`, `display: standalone`, SW con `fetch`). Verificado a mano por inspección (no hay categoría PWA en Lighthouse 12). (ASSUMED: sin ejecutar el flujo `beforeinstallprompt`.)

### Navegación MPA, bfcache, hints
- **N1** `frontend/src/styles/main.css:2120-2122`: `@view-transition { navigation: auto; }` bajo `prefers-reduced-motion: no-preference`; ya hecho. MEASURED por lectura; no se midió su coste.
- **N2** Speculation Rules: ausentes (`grep` en `frontend/*.html` y `src`). Las ciudades se enlazan entre sí desde la barra de navegación (HTML de 1,4 KB gz y chunks ya en caché), así que un `prefetch`/`prerender` de las páginas hermanas es casi gratis en bytes. **Condición del dueño**: un prerender de una ciudad ejecutaría `initializeMap` y pediría tiles OSM en segundo plano (prefetch masivo prohibido), `initWidgets` y el check-sso. Requiere `document.prerendering` -> esperar `prerenderingchange` antes de crear el mapa y de llamar a terceros.
- **N3** bfcache: MEASURED restaurado en landing, ciudad, dashboard, trip y profile (Chromium con bfcache habilitado y `--disable-back-forward-cache` quitado; marcador `window.__bf` persiste y `notRestoredExplanations` vacío). Sin `unload`/`beforeunload` en `src` (grep); `crossTab.ts` cierra el `BroadcastChannel` en `pagehide`. `Cache-Control: no-cache` de HTML (Caddy) no impide bfcache; `no-store` sí, y no aparece. Mantener con una prueba de regresión (P8). WebKit/Firefox no medidos (UNVERIFIED).
- **N4** Caddy (`deploy/selfhost/caddy/frontend-selfhost.caddy:19`): `encode zstd gzip`; sin `precompressed`, sin brotli (la imagen `caddy:2.11-alpine` no trae brotli en el módulo estándar, ASSUMED), sin `Link: rel=preload` ni 103 Early Hints. El tráfico real pasa por Caddy directo (INGRESS=caddy) o por Cloudflare Tunnel/Funnel (`docker-compose.prod.yml:246-270`); `terraform/cloudflare/main.tf` solo gestiona un secreto de Worker (Resend), no ajustes de rendimiento ni Early Hints. Early Hints es una opción de zona de Cloudflare y en un túnel no es seguro que se aplique (UNVERIFIED).
- **N5** Sin `preconnect` en ningún HTML para los orígenes de terceros que la ciudad usa casi seguro (`tile.openstreetmap.org`, `api.open-meteo.com`). El preconnect a tiles es legítimo (no es prefetch de tiles).
- **N6** Sin `content-visibility: auto` en `main.css` (grep). Candidatos: `.legend` y `.widgets-section` bajo el pliegue, tarjetas de `trip-view.css` largas.

### Accesibilidad móvil (WCAG 2.2 AA)
Medido con `audit.mts` en Pixel 7 emulado y toque, 5 páginas.

| Criterio | Resultado | Etiqueta |
|---|---|---|
| 2.5.8 destino 24x24 | 0 destinos interactivos por debajo de 24 px en landing, ciudad, dashboard, trip, profile. Por debajo de 44 px (AAA 2.5.5): 0 landing, **36 de 105 ciudad**, 5 de 28 trip, 0 dashboard/profile. Las reglas "touch ergonomics" de `main.css:2551` funcionan en el resto | MEASURED |
| 1.4.4 / 1.4.10 reflow | a 320x568 CSS px (equiv. 400 % de zoom en 1280) `scrollWidth == innerWidth` en las 5 páginas; solo desbordan los tiles de Leaflet (esperado) | MEASURED |
| Zoom 200 %/400 % | El `<meta viewport>` no bloquea el zoom (`user-scalable`/`maximum-scale` ausentes) en las 5 páginas | MEASURED |
| 1.4.12 espaciado de texto | Con `line-height 1.5`, `letter-spacing .12em`, `word-spacing .16em`, `p{margin-bottom 2em}`: sin scroll horizontal; elementos con `overflow:hidden` recortados: `.page-card` en ciudad (revisar a mano), el resto son `.sr-only`, el hero y el contenedor de Leaflet (esperado) | MEASURED, revisión visual pendiente |
| 2.4.11 foco no oculto | **Resultado dudoso**: mi sonda de `elementFromPoint` (con descenso a shadow roots) marca el foco "cubierto" por `INPUT.search-input` / `A.search-result` en ciudad (botones de día, marcadores) y por `.scope-bar` en trip. Probable falso positivo parcial (el campo de búsqueda vive en un shadow root con `slot`), pero el caso de ciudad indica que el panel de resultados de búsqueda se queda abierto mientras el foco avanza a otros controles. No hay cabecera sticky que cubra el foco: `Navbar.ts:127` es `position: sticky` y no se midió `scroll-padding-top`. | UNVERIFIED: confirmar con Tab manual |
| 2.5.7 arrastre | `mapGestures.ts:12-13` documenta botones +/- y teclado como alternativa; arrastre de pin en el editor no se probó | código leído |
| Roles y puntos de referencia | main = 1, nav >= 1, h1 = 1, skip-link y `lang` presentes, 0 `img` sin `alt`, 0 botones sin nombre en las 5 páginas. **`#map` tiene `role="application"`** (`tokyo.html`, mapa de ciudad y trip): desactiva el modo exploración de los lectores y hace al mapa un único bloque; sustituir por `role="group"` + `aria-label`/`aria-describedby` y mantener la lista de actividades (`#legend-grid`, `role="list"`) como vía accesible | MEASURED (rol) + criterio WAI-ARIA (SOURCED, ARIA APG: application role) |
| VoiceOver/TalkBack | No se pudo ejecutar un lector de pantalla en este entorno (UNVERIFIED). Lista de verificación en P6 | UNVERIFIED |
| `prefers-reduced-motion` | Reglas en `main.css:1789,1881,2120,2478,2508`, `ai-planner.css:312,327`, `trip-edit*.css`; `@view-transition` solo bajo `no-preference` | código leído |
| Contraste claro/oscuro | Lighthouse a11y 100 (incluye `color-contrast`) en index y tokyo, solo tema claro; **oscuro no medido** (la regla del tile oscuro es un filtro CSS sobre `.leaflet-tile-pane`, `main.css:1473`) | MEASURED (claro) / UNVERIFIED (oscuro) |

## 5. Presupuestos propuestos

Actual: `bundle-budget.json` solo mide JS/CSS gzip. Se propone ampliar sin subir los topes de JS actuales.

| Métrica | Hoy (MEASURED) | Presupuesto propuesto |
|---|---|---|
| CLS ciudad / trip (Lighthouse y perfil lento propio) | 0,302 / 0,125 | <= 0,05 / <= 0,05 (umbral oficial 0,1) |
| LCP ciudad (Lighthouse mobile simulado) | 4,3 s | <= 2,8 s (umbral oficial 2,5 s) |
| LCP landing | 2,3 s | <= 2,5 s (mantener) |
| TBT ciudad (Lighthouse) | 190 ms | <= 150 ms |
| Lighthouse performance ciudad | 67 | >= 90 |
| JS inicial ciudad gz / br | 50,6 / 43,8 KB | <= 45 KB gz (tras P2) |
| JS inicial trip gz | 134,5 KB | <= 110 KB (tras P5) |
| CSS inicial ciudad gz | 8,0 KB | <= 5 KB (tras P1) |
| Bytes de precache SW (transferencia) | 605 KB | <= 200 KB: núcleo (páginas, JS/CSS del arranque, fuentes latin 400/600/700) |
| Fuentes en frío | 97,7 KB, 4 archivos, sin preload | <= 75 KB, preload de 1-2 pesos latin con `crossorigin` |
| Compresión | gzip/zstd dinámico | brotli precomprimido, JS inicial index <= 45 KB br |
| INP de toque (sintético) | 56-104 ms | <= 200 ms (umbral oficial); alarma a 150 ms |
| bfcache | restaura 5/5 | 5/5 (prueba de regresión) |
| Tiles/SW | 0 bytes de tiles en el SW | 0 (sin cambios; restricción del dueño) |

## 6. Paquetes de trabajo

Reglas: cada paquete es dueño exclusivo de sus archivos, no hay solape entre paquetes y se pueden ejecutar en paralelo. Cada uno debe seguir las reglas del dueño: bordes cuadrados (`--jp-radius: 0`), sin emojis, no SW-cachear tiles, no prefetch masivo de tiles. `bundle-budget.json` solo lo toca P7: los otros paquetes devuelven sus nuevos tamaños en el PR y P7 los registra al final (o el PR que mueva el tamaño anota el motivo, como pide el propio archivo). Medición común: `CSP_ALLOW_MISSING_ORIGINS=true npx vite build --outDir <dir>` + `sizes.mjs` + `perf.mts` + `audit.mts` + Lighthouse (comandos en la sección 1; los scripts del scratchpad se pueden promover a `scripts/perf/` dentro de P8).

### P1 - Ciudades y landing: estabilidad de layout, CSS y fuentes (L, riesgo medio)
- **Archivos**: `frontend/src/styles/main.css` (y nuevos `city.css`, `landing.css`, `auth-ui.css`), `frontend/src/modules/map.ts`, `frontend/src/modules/widgets.ts`, `frontend/src/main.ts` (solo las líneas de import de CSS; **P3 no toca `main.ts`**), las 9 páginas de ciudad (`index.html`, `tokyo.html`, `nagoya.html`, `takayama.html`, `kyoto.html`, `osaka.html`, `naoshima.html`, `hakone.html`, `tokyo2.html`).
- **Tareas**:
  1. Pintar los botones de día en el HTML (o antes de cargar Leaflet, desde `ITINERARY`) y fijar `min-height` de `#day-selector`, de la leyenda y de `.widgets-section`; reservar altura del footer. Objetivo: sin saltos al llegar el chunk del mapa.
  2. `<link rel="modulepreload">` del chunk de `map` y de `leaflet` en las ciudades, y `<link rel="preconnect" href="https://tile.openstreetmap.org" crossorigin>` y `https://api.open-meteo.com`. No precargar tiles.
  3. Partir `main.css`: núcleo (tokens, base, layout, componentes compartidos, footer, táctil) + `city.css` (`main.css:750-1359`) + `landing.css` (`220-330`) + `auth-ui.css` (`2132-2551`) + impresión como `<link media="print">`. Con `fonts` fuera de la ruta crítica de otras páginas.
  4. `<link rel="preload" as="font" type="font/woff2" crossorigin>` para latin 400 y 600 (los pesos que usa el texto de cabecera); evaluar fuente variable (ASSUMED: un Inter variable latin ronda 45-50 KB, no medido) frente a 4 estáticos (97,7 KB). Eliminar los latin-ext del cargador si no se declaran en `unicode-range` usado (ya son opcionales por `unicode-range`, el coste es el precache: P3).
  5. `content-visibility: auto` con `contain-intrinsic-size` en `.legend` y `.widgets-section`.
  6. `role="application"` -> `role="group"` en `#map` de las 9 páginas (coordinar texto con `aria-label`), y `aria-describedby` hacia la lista de actividades.
  7. Noticias: sustituir los proxies públicos allorigins/corsproxy por un endpoint propio (`/api/city-feed` ya existe en el editor: `mockCityFeed.ts`, `cityFeed.ts`) o cargar noticias solo bajo demanda. (Decisión de producto; marcar como opcional.)
- **Aceptación (antes -> después)**: CLS ciudad Lighthouse 0,302 -> <= 0,05 y perfil lento propio 0,708 -> <= 0,05; CLS ciudad en caliente 0,299 -> <= 0,05; LCP ciudad 4,3 s -> <= 2,8 s; render-blocking de `main.css` (Lighthouse 300 ms) -> <= 100 ms; CSS inicial ciudad gz 8,0 KB -> <= 5 KB; Lighthouse performance ciudad 67 -> >= 90; `npm run typecheck && npm run test:run` y los tests `ui-square-corners`/`ui-no-emoji` verdes; capturas de `tests/e2e/mobile-screens.spec.ts` sin diferencias de píxeles fuera de las alturas reservadas.

### P2 - Keycloak fuera del camino crítico en páginas anónimas (M, riesgo alto)
- **Archivos**: `frontend/src/auth/keycloak.ts`, `frontend/src/components/Navbar.ts`, `frontend/src/components/searchPanel.ts` (solo la línea de `initKeycloak`, `searchPanel.ts:282`).
- **Tareas**: (1) retrasar `initKeycloak()` de la Navbar a `requestIdleCallback`/`load` + 1 s; (2) si no hay `hasSessionHint()` y la página es pública, saltarse el check-sso silencioso (la sesión se detecta al pulsar "Sign in"); mantener el comportamiento actual con pista, en `trip`/`dashboard`/`profile` y en retorno de login (`code`/`state` en la URL); (3) importar `keycloak-js` dinámicamente solo cuando hace falta (login, check-sso con pista) para sacar ~8,2 KB gz del chunk inicial de toda página.
- **Riesgos**: un usuario con cookie SSO viva pero sin `hasSessionHint` (otro navegador, almacenamiento borrado) verá "Sign in" hasta pulsar; documentar en `docs/design/SESSION-ARCHITECTURE-DECISION.md`. Comprobar `tests/e2e/auth*.spec.ts`, `home-session-recovery.spec.ts`, `session-*.spec.ts`.
- **Aceptación**: peticiones a Keycloak en una carga anónima fría de ciudad: N actual (contar en `perf.mts` con host `:8080`) -> 0 sin pista de sesión; JS inicial ciudad gz 50,6 KB -> <= 45 KB; TBT ciudad (Lighthouse) 190 ms -> <= 150 ms; todas las specs de auth y sesión pasan.

### P3 - Service Worker, precache, offline y manifest (M, riesgo medio)
- **Archivos**: `frontend/public/sw.js`, `frontend/build/swVersionPlugin.ts`, `frontend/public/manifest.json`, `frontend/public/icons/*` (nuevos iconos maskable), nuevo `frontend/src/modules/swRegister.ts`, `frontend/src/modules/offlineBanner.ts` (invoca el registro desde `initOfflineBanner`, que ya cargan todas las páginas; `main.ts` pertenece a P1: su `registerServiceWorker` queda como segundo registro idempotente y se elimina en un PR posterior de una línea).
- **Tareas**:
  1. Registrar en `load` + `requestIdleCallback` en TODAS las páginas (S2, S3).
  2. Precache en dos niveles: núcleo (páginas públicas + `dashboard`, `trip`, `trip-edit`, `profile`; CSS y JS de arranque; fuentes latin 400/600) en `install`; resto (chunks lazy: aiPlanner, budgetView, shareView, catálogos `es`) con caché en tiempo de ejecución (cache-first al primer uso). Excluir latin-ext del precache. Objetivo <= 200 KB (S1).
  3. Navegación: network-first con tope (`AbortSignal.timeout(3000)`) y `navigationPreload`; o stale-while-revalidate para las páginas públicas (S4).
  4. Actualización: sustituir el `skipWaiting` incondicional por aviso "Nueva versión, recargar" (evento `controllerchange`) o conservar los chunks de la versión anterior una vuelta más (S5).
  5. Añadir `nominatim.openstreetmap.org` a `NETWORK_ONLY_DOMAINS` (S6); mantener tiles fuera.
  6. Manifest: `id`, iconos `maskable` propios con zona segura, `screenshots` (mobile 540x720 y wide), atajo "Mis viajes" (`dashboard.html`), `theme_color`/`background_color` alineados con el `<meta theme-color>` (y variante oscura), `lang`, iconos en `shortcuts`.
- **Aceptación**: bytes de precache 605 KB -> <= 200 KB (script Node del apartado 4, S1); un usuario que entra directo a `dashboard.html` tiene SW activo (`navigator.serviceWorker.controller` no nulo tras la segunda carga); offline: `trip.html?tripId=1` y `dashboard.html` abren su shell sin caer a `index.html`; en modo avión, `/PruebaMapJapan/tokyo.html` vuelve en < 1 s; no aparece ninguna petición a `tile.openstreetmap.org` en la caché (`caches.keys()` + `cache.keys()`); Lighthouse "installable" y manifest sin avisos; tests del SW existentes verdes (`frontend/tests/` y `tests/e2e/offline*`/`pwa*` si existen).

### P4 - (reservado: sin trabajo pendiente tras el análisis)
No se abre un paquete de imágenes: el hero ya usa AVIF/WebP con `image-set`, preload por `media` y tamaños de 7,7 / 32 / 69 KB. Único retoque posible en P1: retirar el JPG de 76,9 KB del `image-set` si el 100 % del tráfico de interés soporta AVIF/WebP (decisión de producto).

### P5 - Trip y dashboard (L, riesgo medio)
- **Archivos**: `frontend/src/pages/tripDetail.ts`, `frontend/src/modules/tripView.ts`, `frontend/src/styles/trip-view.css`, `frontend/trip.html`, `frontend/src/pages/dashboard.ts`, `frontend/dashboard.html`, `frontend/src/styles/dashboard.css`.
- **Tareas**: (1) reservar la altura de `h1`, descripción y footer en `trip.html` mientras llega el trip (CLS 0,125 por `H1` +85 px y footer); (2) esqueleto del mapa; (3) diferir carga de Leaflet en trip hasta que el mapa entre en pantalla (`IntersectionObserver`) o hasta idle; (4) partir los 134,5 KB gz iniciales de trip (`trip-CIOl4wDz.js` 15,7 KB gz, `declutter` 12,4 KB, `Navbar`...): lazy de `icsExport`, `calendarPanel`, `tripWeather` (ya hay patrón en budget/share views); (5) dashboard: 70 peticiones y 421 KB en frío: agrupar y cargar bajo demanda lo que no se ve (sharedTrips, passkeyCampaign).
- **Aceptación**: CLS trip 0,125 -> <= 0,05; JS inicial trip gz 134,5 -> <= 110 KB; LCP trip (4G lenta propia) 2,5 s -> <= 1,8 s; TBT trip 293 -> <= 150 ms; peticiones dashboard 70 -> <= 50 y KB 421 -> <= 300; specs `trip-view`, `dashboard-trips` verdes.

### P6 - Accesibilidad WCAG 2.2 (M, riesgo bajo)
- **Archivos**: `frontend/src/components/searchPanel.ts` (distinto bloque que P2: solo comportamiento de cierre/foco, no la línea de `initKeycloak`; si hay choque, P2 entrega primero), `frontend/src/components/SearchBar.ts`, `frontend/src/modules/mapGestures.ts`, nuevo `tests/e2e/a11y-wcag22.spec.ts`, `docs/design/MOBILE-COVERAGE.md` (anexo de resultados).
- **Tareas**: (1) confirmar a mano (Tab en móvil emulado) si el panel de resultados de búsqueda queda abierto al mover el foco y cerrarlo en `blur`/Escape (2.4.11); añadir `scroll-padding-top` por la barra sticky si se confirma (la regla CSS la lleva P1 en `main.css`; dejar la petición en el PR); (2) subir a 44 px los 36 destinos < 44 px de la ciudad (los marcadores del mapa y los botones de día) si se decide ir a AAA 2.5.5; (3) prueba automatizada: 24 px mínimo (2.5.8), reflow a 320 px, espaciado de texto, foco visible y no oculto, en las 5 páginas, en tema claro y oscuro; (4) verificación manual con TalkBack y VoiceOver del flujo: landing -> ciudad -> lista de actividades -> trip; documentar resultado (sin ejecutar aquí); (5) medir contraste de tokens oscuros (`docs/design/DESIGN-TOKENS.md`) y añadir al test.
- **Aceptación**: 0 destinos < 24 px (hoy 0, no regresar); 2.4.11 sin elementos cubiertos en la sonda de `a11y-wcag22.spec.ts` (hoy sonda dudosa: confirmar y fijar la línea base); Lighthouse a11y 100 en claro y oscuro; checklist TalkBack/VoiceOver firmada en el anexo.

### P7 - Entrega, compresión, hints y presupuestos (M, riesgo bajo)
- **Archivos**: `deploy/selfhost/caddy/frontend-selfhost.caddy`, `deploy/selfhost/frontend/Dockerfile`, `frontend/vite.config.ts`, `frontend/build/bundle-budget.json`, `frontend/build/bundleBudget.ts`, `frontend/build/cspPlugin.ts`, nuevo `frontend/public/speculationrules.json`.
- **Tareas**: (1) precomprimir `dist` (brotli q11 y gzip, p. ej. `vite-plugin-compression2` o un paso de Docker) y servir con `file_server { precompressed br zstd gzip }`; (2) cabecera `Speculation-Rules: "/speculationrules.json"` con reglas de documento `prefetch` `eagerness: moderate` para enlaces a las ciudades (nunca a `/api`, `/auth`, ni login); el JSON se sirve como `application/speculationrules+json`. `prerender` solo cuando P1 haya protegido el mapa con `document.prerendering` (ver N2); (3) `Link: </assets/...woff2>; rel=preload` en cabecera de HTML si se quiere 103; probar Early Hints en Caddy 2.11 y, si falla, descartar (UNVERIFIED); (4) ampliar `bundle-budget.json` con las filas de la sección 5 (CLS, fuentes, precache SW, br) y hacer que `bundleBudget.ts` mida brotli y falle si se supera; (5) Cloudflare/túnel: dejar documentado en `docs/` qué ajustes de zona (Brotli, Early Hints, HTTP/3) son responsabilidad del dueño, porque `terraform/cloudflare/main.tf` solo gestiona un secreto.
- **Aceptación**: `curl -sI -H 'Accept-Encoding: br' <url>/assets/Navbar-*.js` devuelve `content-encoding: br`; JS inicial index medido en red 51,5 KB gz -> <= 45 KB br (-13 %); `npm run build` falla si un presupuesto se supera (prueba negativa incluida); las reglas de especulación no generan peticiones a `/api` ni a `/auth` (Playwright, `page.on('request')`); sin regresión de bfcache (P8).

### P8 - Puerta de rendimiento en CI y regresión bfcache (S, riesgo bajo)
- **Archivos nuevos**: `tests/e2e/perf-cls.spec.ts`, `tests/e2e/bfcache.spec.ts`, `scripts/perf/` (promover `perf.mts`, `audit.mts`, `server.mjs`, `sizes.mjs` del scratchpad); no modifica archivos existentes. Respetar `docs/CI-COST.md`: solo en la ejecución semanal o con `workflow_dispatch` para no gastar minutos por PR, salvo la prueba de CLS (rápida, 1 página, mockeada) que sí puede ir en `ui`.
- **Aceptación**: `perf-cls.spec.ts` falla si CLS ciudad > 0,1 con la red lenta emulada (hoy falla con 0,7: debe fallar antes de P1 y pasar después); `bfcache.spec.ts` verifica 5/5 páginas restauradas y que no haya `unload`/`no-store`; el job semanal publica el JSON de métricas como artefacto.

### Orden y dependencias
Sin colisión de archivos: P1 (CSS/city/main.ts), P2 (auth/Navbar), P3 (SW/manifest/offlineBanner), P5 (trip/dashboard), P6 (search/mapGestures/tests), P7 (deploy/vite/budget), P8 (nuevos). Dependencias de contenido, no de archivos: P7 (`prerender`) depende de P1 (`document.prerendering` en el mapa); P7 registra en `bundle-budget.json` los números finales de P1, P2, P3, P5; P6 pide a P1 el `scroll-padding-top`. Prioridad por impacto: P1, P3, P2, P5, P7, P6, P8.

## 7. No verificado / siguientes mediciones
- VoiceOver, TalkBack y WebKit/Firefox (bfcache, zstd): no hay dispositivos ni motores aquí. Pasar por BrowserStack o un teléfono real y comparar con la sección 2.
- Tiempos reales de Keycloak, API y Open-Meteo (todo mockeado). Repetir con `idp`/stack real del CI (`docs/design/REAL-STACK-COVERAGE.md`).
- TBT/long tasks por función: no se hizo traza de CPU; hacerlo en P1/P2 con `Tracing` de CDP antes de optimizar.
- Contraste en tema oscuro y 2.4.11: ver P6.
- Medir la contención real SW-versus-LCP con un perfil de red aplicado también al SW (Playwright no limita las peticiones del SW con el CDP de la página): usar `Network.emulateNetworkConditions` en el target del worker o un proxy de throttling.
