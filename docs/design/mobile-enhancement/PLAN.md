# Plan consolidado: modernizacion y optimizacion mobile

Fecha: 2026-11-07. Base: los cinco informes de `research/` (01 frameworks, 02 UI/UX, 03 cross-browser, 04 IdP/auth, 05 performance/PWA/a11y). Este plan los fusiona: los informes se solapaban en varios archivos y usaban nombres distintos para lo mismo, asi que aqui hay un solo dueno por archivo y por ola.

## 1. Decisiones de arquitectura (cerradas por la investigacion)

1. **Sin framework de UI ni kit CSS.** Se mantiene TypeScript vanilla, Web Components y Leaflet. Peso medido y riesgo frente a 5 996 tests: no compensa Preact, Lit, Svelte, Solid, Astro, Qwik, htmx, Alpine, MapLibre, Tailwind, Pico ni Open Props. Reservas con disparador en `research/01-frameworks.md` seccion 7.
2. **Plataforma primero:** `<dialog>`, `visualViewport`, `dvh/svh`, `color-scheme`, `@media (hover:hover)`, View Transitions MPA, Speculation Rules (solo prefetch), `content-visibility`.
3. **Estetica intocable:** `--jp-radius: 0`, sin emojis, estado nunca solo por color. Los tests `ui-square-corners` y `ui-no-emoji` deben seguir verdes en cada paquete.
4. **Navegacion:** barra inferior (BottomNav) para pulgar. La cabecera superior queda estatica; no se arregla el sticky del shadow DOM (decision del informe 02).
5. **Variables compartidas (contrato):** `--jp-kb` (alto del teclado virtual), `--jp-bottomnav-h`, `--jp-safe-top/right/bottom/left`. Se usan siempre con fallback (`var(--jp-kb, 0px)`), asi cualquier orden de merge es seguro. El nombre `--jp-kb-inset` del informe 03 queda descartado.
6. **Piso de navegadores:** iOS 16+, Chrome 100+, Firefox 115+, Samsung 20+; `build.target` explicito.

## 2. Pendiente del dueno (NO se ejecuta sin su decision)

| Item | Origen | Motivo |
|---|---|---|
| Contraste de marcadores numerados 2-5 (1.51 a 2.22:1): cambiar color o poner texto oscuro | 02 | Cambia la identidad visual. Los paquetes dejan los colores de marcador intactos |
| Subir Keycloak 26.8.1 a 26.8.2 (el informe 04 lo describe como parche de un XSS; **no lo verifique contra fuente primaria**) | 04 WP-01 | Despliegue de seguridad |
| Auditoria `?no_esc`/`kcSanitize` en plantillas FTL | 04 WP-03 | Seguridad |
| Tema claro/oscuro compartido app/IdP via `localStorage` | 04 WP-02 | CSP y same-origin |
| SameSite de cookies del IdP, conditional create de passkey, handoff PWA | 04 | Seguridad |
| Reemplazar proxies de noticias allorigins/corsproxy | 05 P1.7 | Decision de producto |
| Retirar JPG del hero | 05 P4 | Decision de producto |
| Mover cabecera a sticky en vez de bottom nav | 02 | Alternativa de diseno |

## 3. Reglas de ejecucion para todos los paquetes

- Cada agente trabaja en su propio **git worktree** (rama propia). El orquestador integra en `claude/lucid-newton-m2eley` y es el unico que hace push.
- Maximo **5 agentes a la vez** (4 CPU). Cada agente corre tests dirigidos mientras trabaja y, antes de su commit final, `npm run typecheck && npm run test:run` (frontend) mas los specs que toque.
- Un archivo pertenece a **un solo paquete por ola**. Si hace falta cambiar un archivo ajeno, se anota en el reporte final; no se edita.
- Nadie edita `frontend/tests/design-tokens.json` ni `frontend/build/bundle-budget.json` (los toca Integracion). Un paquete que suba CSS/JS lo declara en su reporte.
- Commits pequenos, primera linea imperativa y el por que en el cuerpo. No hay emojis ni `border-radius` distinto de 0.
- Cada paquete anade sus tests en archivos nuevos y propios.

## 4. Olas y paquetes

Siglas `[0x-WPn]` apuntan al paquete del informe de origen.

### Ola 1 (5 en paralelo): cimientos

| Pkg | Contenido | Archivos propios | Origen |
|---|---|---|---|
| **A Fundacion CSS** | Tokens (espacio, targets, safe-area, `--jp-kb`, `--jp-bottomnav-h`, `-fg/-text`), `color-scheme`, `dvh` con fallback, `overscroll-behavior`, hover solo con `(hover:hover)`, `text-size-adjust`, suelo tipografico 12px, `prefers-contrast`, endurecer View Transitions. **Sin tocar colores de marcador.** | `src/styles/main.css`, `src/styles/account.css`, `src/modules/motion.ts`, `docs/design/DESIGN-TOKENS.md`, tests `ui-hover-gating`, `ui-color-scheme`, `ui-contrast-tokens` | 02 WP-01, 03 WP3, 01 PW-4 |
| **B Shell PWA y build target** | Plugin Vite que inyecta en todas las paginas `viewport-fit=cover`, `interactive-widget`, `theme-color` claro/oscuro, `color-scheme`, metas apple; manifest alineado; icono maskable real; `browserslist` y `build.target`/`cssTarget`; test de piso con esbuild | `frontend/build/mobileMetaPlugin.ts`, `frontend/vite.config.ts`, `frontend/package.json` (solo `browserslist`), `frontend/public/manifest.json`, `frontend/public/icons/*`, tests nuevos | 02 WP-07, 03 WP1+WP2, 05 P3.6 |
| **C Navegacion** | `BottomNav`, nav superior compacto, `aria-current`, atajo de busqueda | `src/components/Navbar.ts`, `src/components/BottomNav.ts`, `src/main.ts` (una linea), i18n `core` | 02 WP-02 |
| **D Sheet y teclado** | Primitivo `Sheet` sobre `<dialog>` con fallback; modulo `viewportKeyboard` que publica `--jp-kb` | `src/modules/sheet.ts`, `src/styles/sheet.css`, `src/modules/viewportKeyboard.ts`, i18n area `sheet`, `i18n/registry.ts` | 02 WP-03a, 03 WP5 |
| **K Guardarrailes de prueba** | Auditoria mobile ampliada (24px, contraste computado, overflow, CLS), proyecto Firefox movil, specs de ausencia de APIs, `perf-cls` y `bfcache`, scripts de medicion; umbrales nuevos detras de variable de entorno hasta el final | `tests/e2e/fixtures/*`, `tests/e2e/mobile-*.spec.ts` existentes, `tests/playwright.config.ts`, nuevos `perf-cls.spec.ts`, `bfcache.spec.ts`, `mobile-compat.spec.ts`, `scripts/perf/`, `docs/design/MOBILE-COVERAGE.md` | 02 WP-09, 03 WP6, 05 P8 |

Orden de merge: A, B, C, D, K. `viewport-fit=cover` solo es seguro con los `--jp-safe-*` de A ya integrados, por eso A entra primero.

### Ola 2 (5 en paralelo): pantallas y runtime

Arranca cuando A, B, C, D estan integrados (consumen sus tokens reales).

| Pkg | Contenido | Archivos propios | Origen |
|---|---|---|---|
| **E Editor** | Dos paneles en landscape, filas compactas con menu "Mas" (alternativa por boton conservada, WCAG 2.5.7), `svh/dvh`, snackbar y banners con `--jp-kb`/`--jp-bottomnav-h`, atributos de teclado en campos | `src/styles/trip-edit*.css`, `budget.css`, `src/pages/trip-edit*`, `src/pages/trip-edit/**`, `trip-edit.html`, `src/modules/formAttrs.ts`, i18n `editor` | 02 WP-05 |
| **F Busqueda e IA** | Busqueda como hoja a pantalla completa en phones, atributos de teclado, `100vh` residual de `searchBarStyles.ts`, planificador IA con pie fijo y safe-area | `src/components/SearchBar.ts`, `searchBarStyles.ts`, `searchPanel.ts` (salvo la linea `initKeycloak`), `searchPanelStyles.ts`, `src/pages/aiPlanner*.ts`, `src/styles/ai-planner.css`, i18n `ai` | 02 WP-06, 05 P6 |
| **G Dashboard y trip** | Densidad y tipografia de tarjetas y vista de viaje, reserva de altura (CLS), carga diferida de Leaflet y `icsExport/calendarPanel/tripWeather`, menos peticiones | `src/styles/dashboard.css`, `trip-view.css`, `src/pages/tripCards.ts`, `tripDetail.ts`, `sharedTrips.ts`, `src/modules/tripView.ts`, `trip.html`, `dashboard.html`, `src/pages/dashboard.ts`, i18n `trips`/`trip` | 02 WP-08, 05 P5 |
| **H Service Worker y offline** | Precache en dos niveles (605 KB a <=200 KB), registro en todas las paginas, navegacion con tope de espera, actualizacion sin romper chunks lazy, `storage.persist()`, tiles OSM siguen sin cachearse | `public/sw.js`, `build/swVersionPlugin.ts`, `src/modules/swRegister.ts`, `offlineBanner.ts`, `storagePersist.ts` | 05 P3, 03 WP4 |
| **I Tema IdP movil** | Ergonomia del paso usuario/contrasena (`enterkeyhint`, sin autofocus tactil, orden de enlaces), tokens del IdP desde una fuente, cobertura movil/WebKit del login, email en dark mode | `keycloak/themes/**`, `config/design-tokens.json`, `scripts/gen-idp-tokens.mjs`, `tests/e2e/idp-*` | 04 WP-06, 07, 08, 11 |

### Ola 3 (4 en paralelo): estructura y flujos delicados

| Pkg | Contenido | Archivos propios | Origen |
|---|---|---|---|
| **L Mapa y ciudades** | Partir `main.css` en nucleo + `city.css` + `landing.css` + `auth-ui.css`; reservar altura de selector de dia, leyenda y widgets (CLS 0.30 a <=0.05); `modulepreload` y `preconnect` (nunca precargar tiles); mapa `clamp()` con modo expandir; leyenda compacta; `content-visibility`; `role="group"` en `#map`; afinado tactil de Leaflet | `src/styles/main.css` y hojas nuevas, `src/modules/map.ts`, `baseMap.ts`, `mapGestures.ts`, `overviewMap.ts`, `activityFocus.ts`, `declutter.ts`, `widgets.ts`, `src/main.ts` (imports CSS), las 9 HTML de ciudad | 02 WP-04, 05 P1, 01 PW-5 |
| **N Auth fuera del camino critico** | Diferir `initKeycloak` y cargar `keycloak-js` dinamico en paginas anonimas sin pista de sesion; riesgo alto, suite auth completa debe pasar | `src/auth/keycloak.ts`, `Navbar.ts` (bloque init), `searchPanel.ts` (linea init) | 05 P2 |
| **O Dialogos nativos** | Migrar los 8 dialogos a `Sheet`; `aiPlanner` queda fuera | `deleteTripDialog.ts`, `transferDialog.ts`, `accountDeleteDialog.ts`, `passwordChangeDialog.ts`, `passkeyCampaign.ts`, `profile.ts`, `profile.html`, partes de dialogo de `dashboard.ts/html` | 02 WP-03b |
| **J Navegadores in-app y compartir** | Deteccion de WebView con banner informativo (nunca bloquea), `navigator.share` con respaldo | `src/modules/inAppBrowser.ts`, `share.ts`, i18n `inapp`, integracion minima en `tripDetail.ts`, `dashboard.ts`, `auth/keycloak.ts:login()` | 03 WP5, 04 WP-04 |

N y J tocan `keycloak.ts`; se ejecutan con N primero y J rebaseado, o J limita su cambio a un modulo y una linea de integracion.

### Ola 4 (secuencial): entrega e integracion

1. **Q Build y entrega** (un agente): Vite 5 a 8 (`manualChunks` a funcion, `engines`, hashes CSP y SW), Vitest 5, Node en CI, brotli precomprimido y `Caddyfile`, Speculation Rules (prefetch moderado solo a paginas publicas), presupuestos nuevos. Medido: Vite 8 sube el gzip 2-5 %, los techos se ajustan con justificacion. Origen 01 PW-1/2/3, 05 P7.
2. **Integracion** (un agente): ratchets de `design-tokens.json`, `bundle-budget.json`, activar umbrales de K, suite completa, suite mobile de Playwright, autoreview del diff conjunto, `docs/design/BROWSER-SUPPORT.md`.

## 5. Metas medibles (de `research/05`)

| Metrica | Hoy | Meta |
|---|---|---|
| CLS ciudad / trip | 0.302 / 0.125 | <= 0.05 |
| LCP ciudad | 4.3 s | <= 2.8 s |
| Lighthouse performance ciudad | 67 | >= 90 |
| JS inicial ciudad (gz) | 50.6 KB | <= 45 KB |
| JS inicial trip (gz) | 134.5 KB | <= 110 KB |
| Precache del SW | 605 KB | <= 200 KB |
| Altura de `tokyo.html` a 390x844 | 4626 px | <= 3200 px |
| Objetivos tactiles < 24 px | 0 | 0 (no regresar) |

## 6. Riesgos

- `viewport-fit=cover` sin safe-area deja contenido bajo el notch: A antes que B.
- Presupuesto CSS (30 600 B gz): hojas lazy y borrar reglas muertas.
- Service Worker critico: no cambiar `CACHE_PREFIX` ni `CORE_ASSETS`; probar offline.
- WebKit no corre en este sandbox: solo el job de CI `e2e-webkit` lo valida. iOS real (teclado, `dvh`, standalone, passkeys, ITP) se confirma en dispositivo.
- Concurrencia: 4 CPU, de ahi las olas de 5 y los worktrees separados.
