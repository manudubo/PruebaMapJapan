# 02 - Auditoria UI/UX mobile (320-430 px, landscape, tablet pequena)

Fecha: 2026-11-07. Alcance: solo investigacion; no se modifico codigo ni se hizo commit.
Restricciones DURAS del dueno aplicadas a toda propuesta: bordes siempre cuadrados (`--jp-radius: 0`, tambien en Leaflet y en cualquier hoja/sheet nueva), sin emojis (solo SVG inline 24 viewBox, `stroke="currentColor"`, o palabras), estado nunca solo por color o glifo, estetica moderna y simple.

## 0. Etiquetas de evidencia y metodo

| Etiqueta | Significado |
|---|---|
| MEASURED | Medido por mi con Playwright (Chromium headless, `isMobile`, `hasTouch`, DPR 2) sobre `vite build` (`CSP_ALLOW_MISSING_ORIGINS=true VITE_BASE=/`) servido en local, o calculado con la formula WCAG sobre los tokens reales. |
| SOURCED | Fuente externa con URL y fecha de consulta (2026-11-07). Las busquedas devolvieron sobre todo fuentes secundarias; se indica cuando no pude confirmar con fuente primaria. |
| ASSUMED | Inferencia desde el codigo o la practica habitual; necesita dispositivo real o un mock de sesion. |

Metodo MEASURED: viewports 360x740, 390x844, 430x932, 320x568 y 740x360 (landscape) sobre `index.html`, `index.html#demo`, `tokyo.html`, `kyoto.html`, `recover.html`, `privacy.html`. Scripts y capturas en `/tmp/claude-0/-home-user-PruebaMapJapan/1ff9e1ee-4f5e-5bf0-b4e8-fa7107aa7a88/scratchpad/` (`measure.js`, `measure.json`, `sticky.js`, `dark.js`, `*-360x740.png`, `tokyo-scrolled-390.png`, `tokyo-dark-390.png`).

Limites declarados:
- Dashboard, trip view, editor, profile y Keycloak exigen sesion/API; no pude levantar backend. Para ellos uso las capturas del repo (`docs/design/mobile-screens/*.png`), el CSS y el codigo. **Las capturas del repo son anteriores al header de una fila** (el `bundle-budget.json` registra "one-row header" y "lazy search" el 2026-11-06): muestran 3 filas de cabecera (dashboard-360-dark, editor-city-390-light) que hoy son 1 fila en las paginas publicas. Hay que re-capturar antes de dar por buenos los hallazgos de esas pantallas (WP-09).
- El sandbox bloquea los tiles de OSM, asi que los mapas se midieron sin teselas (marcadores, controles y layout si son reales).
- `hover: none` y `any-hover: none` se confirmaron en emulacion touch (MEASURED), lo que valida las reglas `:hover` pegajosas como riesgo real.
- CLS en las 6 paginas x 5 viewports: 0.000 (MEASURED). No hay desbordamiento horizontal en ninguna combinacion (MEASURED). Estos dos puntos estan bien y no se tocan.

## 1. Lo que ya esta bien (no regresionar)

- Objetivos tactiles: 0 controles interactivos por debajo de 44 px en landing y recover; en city pages solo marcadores (28 px visuales, hit-area ampliada con `::after`, `main.css` bloque `pointer: coarse`) y enlaces de atribucion de Leaflet (MEASURED).
- Inputs a 16 px bajo `pointer: coarse` (main.css:2557+); OTP con `autocomplete=one-time-code`, `inputmode`, `enterkeyhint` (`otpInput.ts:45-47`, OTP-ERGONOMICS.md).
- Mapa cooperativo (`mapGestures.ts`, MAP-INTERACTION.md): `touch-action: pan-x pan-y` en `#map` (MEASURED), una mano hace scroll de pagina.
- `100dvh` en body y `.modal` (main.css:662-663, 2544-2548); safe-area en snackbar y dialogo de borrado.
- Reduced motion global (main.css:1881-1887) y animaciones solo opacity/transform; `@view-transition { navigation: auto }` (main.css:2121); `@starting-style` en el snackbar.
- Modo oscuro por tokens (`[data-theme="dark"]`), `meta theme-color` actualizado por JS (`theme.ts:81-84`, MEASURED `#1c1c1e` en dark); `prefers-contrast: high` presente (main.css:1870).
- Cumple el piso WCAG 2.5.8 (24 px) en todo salvo atribucion de Leaflet (ver M-06). SOURCED: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html (2026-11-07): 24x24 CSS px para punteros; excepciones spacing, equivalent, inline, user-agent, essential.

## 2. Hallazgos por pantalla

Severidad: **P0** bloquea o degrada la tarea principal en mobile o incumple un criterio AA; **P1** friccion o incumplimiento claro con alternativa; **P2** pulido/consistencia. Cada fila: ID, severidad, evidencia, referencia.

### 2.1 Shell global (navbar, tokens, comportamiento transversal)

| ID | Sev | Hallazgo | Evidencia | Referencia |
|---|---|---|---|---|
| G-01 | **P0** | **La barra de navegacion no es sticky.** El `<nav>` es `position: sticky` pero vive dentro del shadow root de `<travel-nav>`, cuyo host es `display:block` de 57 px de alto: un sticky no puede salir de su contenedor. Con scrollY=1500 el nav esta en top=-1488. `tokyo.html` mide 4626 px de alto a 390x844, asi que para buscar, cambiar de ciudad o volver a Mis viajes hay que hacer scroll hasta arriba. `DESIGN-TOKENS.md` documenta `--jp-z-nav` y el comentario de Navbar dice "above Leaflet's panes": hoy es codigo inerte. | MEASURED (`sticky.js`: navTop -1488, hostH 57, docH 4626) | `components/Navbar.ts:114-116` (`:host display:block`), `:127-134` (`nav sticky top:0`); `main.css:106` `--jp-z-nav` |
| G-02 | **P1** | Toda la navegacion y acciones de cuenta (inicio, Mis viajes, buscar, tema, sesion) estan en la fila superior de 56 px, la zona menos alcanzable con una mano. No hay navegacion inferior. Con G-01 el usuario tampoco la tiene al hacer scroll. | MEASURED (capturas 360/390) + ASSUMED (zona del pulgar; SOURCED parcial: https://uxplanet.org/bottom-tab-bar-navigation-design-best-practices-48d46a3b0c36 y https://shop.smashingmagazine.com/2016/11/the-golden-rules-of-mobile-navigation-design/, 2026-11-07, fuentes secundarias; la busqueda no devolvio NN/g) | `Navbar.ts:411-428` |
| G-03 | **P1** | En <=440 px los enlaces son solo iconos (casa, maletin) con el texto oculto (`.nav-link-text` clip). El icono de maletin para "Mis viajes" no es autoexplicativo; solo tiene `title`/texto SR. Regla del dueno: no comunicar solo por glifo. | MEASURED (captura `index_html-360x740.png`) | `Navbar.ts:15` (MY_TRIPS_ICON), `:358-370` |
| G-04 | **P1** | Contraste de texto sobre marcadores numerados: blanco sobre `#ffcc00` = 1.51:1, `#5ac8fa` = 1.90:1, `#ff9500` (tambien "H" de hotel) = 2.20:1, `#34c759` = 2.22:1, `#ff3b30` = 3.55:1, `#ff2d55` = 3.65:1, `#007aff` = 4.02:1, `#af52de` = 4.13:1. Texto de 12 px/600: exige 4.5:1 (1.4.3). Solo los marcadores 6 y 7 pasan 3:1 de "texto grande", y 12 px no es texto grande. | MEASURED (calculo WCAG sobre `:root`) | `main.css:166-173` (`--jp-marker-*`), `:1664-1690` (`.numbered-marker`, `.hotel-marker`) |
| G-05 | **P1** | Texto de estado verde sobre su tinte: `--jp-success` (#34c759) sobre `rgba(52,199,89,.1)` = 2.04:1 en claro (toast y status-msg de exito). En oscuro pasa (6.51:1). `.toast--info` accent sobre su tinte: 4.22:1 claro, 3.90:1 oscuro (<4.5). | MEASURED | `main.css:715-719` (`.status-msg--success`), `:2075-2085` (`.toast--success/info`), `:144` |
| G-06 | **P1** | Icono "Como llegar" verde (#34c759) sobre blanco = 2.22:1; componente de UI debe llegar a 3:1 (1.4.11). Ademas es icono sin etiqueta visible (solo `aria-label`/`title`). | MEASURED + codigo | `main.css:1063-1071` |
| G-07 | **P1** | **No hay `color-scheme`.** En dark, `getComputedStyle(html).colorScheme` = `normal`: los pickers nativos de fecha/hora (se usan en editor, dashboard, AI planner), `<select>`, scrollbars y barra de autofill salen claros sobre fondo oscuro. | MEASURED (`dark.js`) | `main.css:100-195` (sin la propiedad) |
| G-08 | **P2** | Ninguna regla `:hover` esta protegida con `@media (hover: hover)` (40 reglas `:hover` en 8 hojas, 0 guardas). En touch el hover queda "pegado" tras el tap; `.legend-action-btn:hover` ademas hace `scale(1.05)`. | MEASURED (conteo; emulacion `hover:none`) | `main.css:1056-1061` y 23 mas |
| G-09 | **P2** | Suelo tipografico bajo: literales de 10 y 11 px (`main.css:935,1210,1290,1403`, `ai-planner.css:161`, `trip-edit-activity.css:120,175`, `trip-edit.css:241`, `trip-view.css:253,285`); Leaflet attribution a 10.4 px; 83 nodos de texto a 12 px en `tokyo.html` (notas, chips). Cuerpo 16 px, nombre de actividad 14 px. Cuenta con el ratchet de `design-tokens.json`: los literales solo pueden bajar. | MEASURED (`measure.json` fonts) | citas arriba |
| G-10 | **P2** | Faltan utilidades mobile ya estandar: `overscroll-behavior`, `-webkit-tap-highlight-color`, `scroll-padding-top`/`scroll-margin` (solo 1 uso, `account.css:318`), `text-wrap: balance/pretty`, `interpolate-size`. Sin `scroll-padding`, los saltos a ancla/`scrollIntoView` (`activityFocus.ts:40,101`, `tripDetail.ts:867`) quedan pegados al borde. | grep 0 resultados | `src/styles/*.css` |
| G-11 | **P1** | Meta del documento: sin `viewport-fit=cover` (los modos standalone no pintan bajo notch/home indicator; ver MOBILE-COVERAGE R), sin `interactive-widget`, `theme-color` unico por HTML (el JS lo corrige, pero hay flash al cargar en oscuro) y `manifest.json` `theme_color #0071e3` distinto del `#f5f5f7` de los HTML. `maskable` reutiliza el icono `any` (zona segura sin verificar). | MEASURED (`viewport` content) + codigo | `frontend/*.html:5-6`, `public/manifest.json` |
| G-12 | **P1** | **Cada dialogo es artesanal.** 8 implementaciones (`deleteTripDialog.ts`, `transferDialog.ts`, `accountDeleteDialog.ts`, `passwordChangeDialog.ts`, `passkeyCampaign.ts`, `dashboard.ts:426`, `profile.ts:241`, `aiPlanner.ts:1455`), 0 `<dialog>`; cada una reimplementa foco/Escape (`modalFocus.ts`). Todos son tarjeta centrada (`.overlay` flex center, `.modal` padding 28 px). Con teclado abierto en iOS el layout viewport no se redimensiona (SOURCED: https://bugs.webkit.org/show_bug.cgi?id=230225 y MDN https://developer.mozilla.org/en-us/docs/Web/HTML/Guides/Viewport_meta_element, 2026-11-07: `interactive-widget` solo Chrome 108+/Firefox 132+; Safari sin soporte confirmado), asi que un campo del pie de una tarjeta centrada queda tapado. Solo el dialogo de borrado cuida el safe-area inferior. | codigo + SOURCED | `main.css:643-668` y `:2439-2455`; `account.css:152,258` |
| G-13 | **P2** | Sin `visualViewport` en todo el codigo: ni el snackbar `position:fixed` ni ningun campo reacciona al teclado de iOS. MOBILE-COVERAGE solo lo prueba con viewport reducido en Chromium. | grep 0 | `trip-edit.css:79-97` |
| G-14 | **P2** | `100vh`/`vh` residuales en layout: `main.css:352` (el `dvh` de 2544 lo corrige), `trip-edit.css:142` (`60vh`), `:203` y `:479` (`calc(100vh - ...)`), `:96` snackbar `max-width: calc(100vw - 32px)`. Usar `svh/dvh`. | codigo | citas |
| G-15 | **P2** | Hoja de tokens incompleta: `--jp-space-*` esta "Planned" en DESIGN-TOKENS.md pero `trip-edit.css` ya lo consume con fallback (`var(--jp-space-3, 12px)`), y `account.css`/`trip-edit` usan 14px/13px literales. No hay tokens de tamano de objetivo, safe-area ni altura de navegacion. | codigo | `trip-edit.css` (`.te-readonly-note`), DESIGN-TOKENS.md |
| G-16 | **P2** | Sin retroalimentacion haptica (`navigator.vibrate` 0 usos). iOS Safari no la soporta; la unica alternativa fiable es visual/auditiva. No es un hallazgo a "arreglar" con vibracion; si se agrega, solo Android y opcional. | grep + ASSUMED (soporte iOS) | n/a |
| G-17 | **P2** | Entradas escalonadas `.day-group:nth-child(n)` con retrasos hasta 0.4 s + `fadeInUp` (`main.css:1789-1815`): en una ciudad de 8 dias el ultimo bloque aparece a ~0.7 s. Es decorativo y solo bajo `no-preference`, pero retrasa la lectura. | codigo | `main.css:1793-1805` |

### 2.2 Landing (`index.html`, `#demo`)

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| L-01 | P2 | Hero limpio, CTA primario 44+ px, 0 objetivos <44 px, CLS 0, sin overflow en 320-430 ni landscape. Sin hallazgos bloqueantes. | MEASURED | `landingHero.ts`, `index.html` |
| L-02 | P2 | Cabecera de la landing con solo iconos (G-03) y dos botones cuadrados "buscar"/"tema" sin texto visible en <480 px; el boton de tema pierde el borde derecho a 360 px (se ve recortado en la captura; el borde queda en el limite del contenedor de 12 px). | MEASURED (captura 360) | `Navbar.ts:340-352` |
| L-03 | P2 | Demo (`#demo`): 8 marcadores de hotel de 32 px y atribucion de 10.4 px (ver M-06). | MEASURED | `main.css:1678` |

### 2.3 Paginas de ciudad (`tokyo.html` y 7 mas) y demo

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| C-01 | **P1** | Longitud y densidad: 4626 px de alto a 390x844 para una ciudad. Cada actividad con enlaces ocupa una fila propia con dos botones de 44 px a todo el ancho (iconos sin texto) bajo el nombre (captura `city-tokyo-430-light.png`). El nombre llega a 14 px y las notas a 12 px. La informacion (hora, nota) queda visualmente subordinada a los botones. | MEASURED (docH, fuentes) | `main.css:951-1076` (`.legend-item`, `.legend-action-btn`), `modules/map.ts:274-323` |
| C-02 | **P1** | El mapa no acompana a la lista: es un bloque de 350 px en la parte alta, sin sticky ni peek. Tocar una actividad hace `scrollIntoView(block:'nearest')` del mapa (`activityFocus.ts:101`), arrancando al usuario de su lugar de lectura. El patron actual de Material 3/Google Maps/Apple Maps en phones es mapa + hoja arrastrable con la lista (SOURCED parcial: https://9to5google.com/2025/05/14/material-3-expressive-navigation/ , 2026-11-07, no cubre bottom sheets; confirmar en m3.material.io antes de citar como norma). | MEASURED (350 px) + codigo | `main.css:1767` (`#map{height:350px}`), `activityFocus.ts:40,101` |
| C-03 | **P1** | Altura de mapa fija en px: 350 px en <=480. En landscape 740x360 el encabezado (titulo, fechas, chips) consume ~270 px y el mapa empieza en el borde inferior; con altura fija 350 > viewport, el mapa ocupa mas que la pantalla. | MEASURED (captura `tokyo_html-740x360.png`) | `main.css:837,1708,1767` |
| C-04 | **P1** | Pan a un dedo desactivado (`dragging` off con `pointer: coarse`): coherente con el scroll de pagina pero el usuario no puede explorar el mapa sin dos dedos; no existe modo "mapa a pantalla completa" con gestos completos. Alternativa moderna: boton "Expandir mapa" que abre el mapa a pantalla completa (dvh) con todos los gestos y cierre explicito. | MEASURED (`touch-action: pan-x pan-y`) + MAP-INTERACTION.md | `modules/baseMap.ts`, `mapGestures.ts` |
| C-05 | P2 | Chips de dia (`.day-btn`, 62x44 px, 12 px) se parten en dos filas y no son sticky; en 4600 px el filtro de dia desaparece. Un scroller horizontal sticky con `scroll-snap` y texto 14 px seria mas legible. | MEASURED | `main.css:788,1721` |
| C-06 | P2 | Marcadores: 28 px visuales con hit-area de 44 px por `::after`; los marcadores del mismo dia se solapan en la captura (clusters del centro de Tokio), de modo que el hit-area de 44 px de vecinos se pisa. `declutter.ts` mitiga pero no a 360. | MEASURED (captura) | `main.css` bloque `pointer: coarse` |
| C-07 | P2 | Atribucion de Leaflet: enlaces de 34x13 y 77x13 px, fuente 10.4 px. Incumple 2.5.8 (24 px) salvo excepcion de espaciado; el repo la exime en su auditoria (`fixtures/mobile.ts`). Debe seguir visible (regla OSM de CLAUDE.md), asi que no se compacta a "i": aumentar el padding vertical hasta 24 px sin cambiar el texto. | MEASURED | `main.css:1480-1520` |
| C-08 | P2 | Aviso "Map imagery could not load" (`.map-tile-notice`) es correcto (texto, no solo color) pero a 12 px y sobre el control de zoom a 360 px casi se tocan (captura). | MEASURED | `main.css:1614-1632` |

### 2.4 Dashboard

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| D-01 | P1 | Captura 360 oscuro muestra cabecera de 3 filas (~210 px antes del contenido); hoy la fila es una. Re-capturar con sesion mock. | capturas del repo, ASSUMED vigencia | `docs/design/mobile-screens/dashboard-360-dark.png` |
| D-02 | P1 | Tarjeta de viaje: la unica accion visible es "Edit" (boton ~50x44) al pie; el resto de la tarjeta es un enlace estirado. Faltan acciones frecuentes en el pulgar (ver, compartir, duplicar) y gesto de menu; "Public" y "In 40 days" son etiquetas con texto (bien) pero a 12 px sobre degradado (contraste ASSUMED; medir con la tarjeta real). | captura | `tripCards.ts`, `dashboard.css` |
| D-03 | P1 | Dialogo "Nuevo viaje" (`dashboard.html:140-170`): tarjeta centrada con `textarea rows=2` fija, `input[type=date]` x2 y sin `enterkeyhint` (`dashboard.html:147`: solo `autocomplete=off`). A 360x640 con teclado: nombre arriba, fechas debajo, boton Crear fuera de vista (ASSUMED). | codigo | `dashboard.html:147-163`, `dashboard.ts:426` |
| D-04 | P2 | No hay estado de carga medido en mobile (skeleton cubierto por e2e desktop, MOBILE-COVERAGE "gap"). | doc existente | MOBILE-COVERAGE.md |

### 2.5 Vista de viaje (`trip.html`)

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| V-01 | P1 | Mismo patron que C-01/C-02 (misma CSS de leyenda) mas 1020 lineas propias en `trip-view.css`; literales de 11 px en `:253` y `:285`. | codigo | `trip-view.css` |
| V-02 | P2 | Tap-through de las tarjetas de ciudad no cubierto por e2e ("gap" en MOBILE-COVERAGE). | doc | MOBILE-COVERAGE.md |

### 2.6 Editor de viaje (`trip-edit.html`)

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| E-01 | **P1** | En <960 px el editor alterna `Plan | Map & preview` como pestanas exclusivas: nunca se ve el mapa mientras se edita. Tablets en vertical (768-834 px) y phones en landscape tambien quedan en modo pestana. El propio doc admite "Landscape editor is still cramped" y propone dos paneles. Alternativa: mapa fijo arriba (o a la izquierda en landscape) + lista en hoja con tres posiciones (peek/medio/completo). | codigo + MOBILE-COVERAGE "Found, not fixed" | `trip-edit.css:128-146,177-205` |
| E-02 | **P1** | Fila de lugar muy alta: cada fila (captura 390) ~165 px: nombre (truncado "teamLab Planets with a rather lo"), hora, etiqueta Note/Option A/General area, y 4 botones (Details, subir, bajar, borrar) de 44 px. El asa de arrastre mide ~12 px de glifo. Menu "mas" (kebab) o swipe reducirian la fila a ~72 px sin perder alternativa por boton (WCAG 2.5.7 exige alternativa a arrastre: ya existe). | captura `editor-city-390-light.png` (stale, ver 0) | `trip-edit-activity.css`, `views/activityRow.ts` |
| E-03 | P1 | Snackbar de deshacer: `position:fixed; bottom: max(20px, safe+12px)` centrado; si se agrega barra inferior (WP-02) quedara debajo/encima de ella; y bajo teclado iOS queda oculto (G-13). | codigo | `trip-edit.css:79-97` |
| E-04 | P1 | `.te-banners { position: sticky; top: 0; z-index: 60 }`: hoy funciona solo porque el nav no es sticky (G-01). Si el nav se vuelve sticky arriba, el banner de guardado/offline queda tapado (z 1500 > 60). Acoplamiento a coordinar con WP-02. | codigo | `trip-edit.css:58-59`, `Navbar.ts:127-134` |
| E-05 | P2 | Entradas sin `enterkeyhint`/`inputmode`/`autocapitalize` en nombre de viaje, nombre de actividad, hotel, etiqueta de dia y ciudad (`tripView.ts:21`, `activityRow.ts:46`, `cityView.ts:47,354,76`); solo `placeBox` y `countryPicker` los tienen. `type=url` ya da teclado URL pero sin `autocapitalize=off`/`spellcheck=false` (`activityRow.ts:156`). | grep | citas |
| E-06 | P2 | `type=time` muestra `--:-- --` en 12 h segun locale; es aceptable (picker nativo), pero con G-07 el picker es claro en dark. | captura + MEASURED (G-07) | `activityRow.ts:47` |
| E-07 | P2 | "Drop a pin" pide tocar el mapa (2 pasos: boton + toque) y la pista del tab Plan aun dice "Click the map ... Press Esc" (MOBILE-COVERAGE). | doc | `te-pick-banner`, `trip-edit.css:171-186` |

### 2.6b Formularios, OTP, recover, profile, Keycloak

| ID | Sev | Hallazgo | Evidencia | Ref |
|---|---|---|---|---|
| F-01 | P2 | OTP/recover: sin hallazgos de ergonomia (autocomplete, inputmode, 44 px, paste, auto-submit once). Mantener contrato. | MEASURED (0 <44, fuente min 13 en recover) + OTP-ERGONOMICS.md | `otpInput.ts` |
| F-02 | P2 | Profile: titulo pegado al borde de la tarjeta (documentado, no corregido). | MOBILE-COVERAGE | `account.css`, `profile.ts` |
| F-03 | P2 | `privacy.html` enlaces de 42 px de alto (8 enlaces del indice/pie): quedan 2 px bajo 44 px (cumplen 2.5.8, no el "ideal 44"). | MEASURED | `account.css`, `privacy.ts` |
| F-04 | P2 | Pantallas Keycloak: fuera de alcance (otro agente); siguen siendo "gap" en MOBILE-COVERAGE. | doc | n/a |

### 2.7 Estados de carga, vacio, error y offline

| ID | Sev | Hallazgo | Ref |
|---|---|---|---|
| S-01 | P2 | Hay banner offline (`offlineBanner.ts`), banners del editor (`te-banner--offline/error`: texto + borde + color, no solo color: bien) y aviso de teselas. Gap: banner de guardado/offline sin e2e mobile (MOBILE-COVERAGE fila "gap"). | `modules/offlineBanner.ts`, `trip-edit.css:58-72` |
| S-02 | P2 | `.save-dot` (8 px, cuadrado) cambia de color por estado pero acompana siempre texto ("Saving...", "Saved"): cumple "no solo color". Mantener. | `trip-edit.css:42-53` |
| S-03 | P2 | Skeleton/slow-3G en mobile no cubiertos. | MOBILE-COVERAGE |

## 3. Contraste con patrones actuales (que adoptar y que no)

Estado de las fuentes: las busquedas de 2026-11-07 devolvieron cobertura secundaria; lo normativo (WCAG, MDN dialog) se verifico en pagina primaria.

| Patron | Evidencia | Decision para esta app (con restricciones del dueno) |
|---|---|---|
| Barra de navegacion inferior (3-5 destinos) | M3 Expressive sigue recomendando navigation bar en paginas primarias y toolbar en subpaginas, y desaconseja mezclar toolbar con bottom nav (SOURCED parcial: https://9to5google.com/2025/05/14/material-3-expressive-navigation/ y https://9to5google.com/2025/05/18/material-3-expressive-toolbars/, 2026-11-07). iOS: 49 pt y 3-5 tabs (SOURCED secundario: https://uxplanet.org/bottom-tab-bar-navigation-design-best-practices-48d46a3b0c36). | **Adoptar** una barra inferior cuadrada para app-shell (Inicio, Mis viajes, Buscar, Cuenta) solo en `max-width: 640px`; reutilizar `<travel-nav>` arriba para marca/tema. No pill ni radios (restriccion). Indicador activo = barra de 3 px + texto en negrita + `aria-current`, nunca solo color. |
| Liquid Glass (iOS 26) | Apple permite reducir transparencia; la guia oficial HIG no se pudo recuperar (SOURCED secundario: https://heise.de/-10445465 ; https://www.tapsmart.com/news/reduce-liquid-glass/, 2026-11-07). | **No adoptar** blur/translucidez: `--jp-blur: 0` ya es decision del sistema; el contraste de texto sobre mapa se resuelve con superficies opacas. Si se quisiera "vidrio", detras de `prefers-reduced-transparency`. Si adoptar: jerarquia por contenido vs cromo y bordes de 1 px. |
| Bottom sheet con puntos de anclaje | Sin fuente primaria obtenida para M3 (ver C-02); patron universal en apps de mapas (ASSUMED). | **Adoptar** como primitivo `Sheet` sobre `<dialog>` (modal) y como "pane persistente" no modal para mapa+lista. Cuadrado, asa como barra de 4x32 px (rectangulo, no pastilla). |
| `<dialog>` nativo | MDN: `showModal()` da fondo inerte, Escape, `::backdrop`, enfoque inicial; `closedby` (any/closerequest/none) controla cierre; Baseline Widely available (SOURCED: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Element/dialog, consultado 2026-11-07; la pagina no da fecha de soporte para `closedby`: verificar la tabla de compatibilidad). | **Adoptar** para los 8 dialogos; deja `modalFocus.ts` solo para los que aun existan en HTML. Mantener `role=alertdialog` en destructivos y foco inicial en la opcion segura. |
| Popover API / anchor positioning | Anchor positioning aun no Baseline (Safari/Firefox en curso) segun guia de 2026 (SOURCED secundario: https://utilitymint.pages.dev/blog/css-container-queries-view-transitions-2026-complete-guide, 2026-04-17, y https://modern-css.com/changelog/). | `popover` para el menu "mas" y el selector de idioma (progressive enhancement, sin anchor: posicion con CSS fija a la fila). **No depender** de anchor positioning; usar como mejora con `@supports`. |
| `light-dark()` | Sin estado Baseline confirmado en las busquedas. | **Diferir.** Los tokens ya conmutan por `[data-theme]` (la app tiene toggle manual, que `light-dark()` + `color-scheme` por si solo no sustituye). Si se adopta, `color-scheme` por atributo es el prerequisito (G-07). |
| `field-sizing: content` | Changelog de 2026-09 lo lista como "Newly available 2026" (SOURCED secundario: https://modern-css.com/changelog/). | **Adoptar como mejora progresiva** en `textarea` (descripcion de viaje, notas): `field-sizing: content; min-height: 44px`. Sin la propiedad el `rows` actual sigue valiendo. |
| Scroll-driven animations | Guia de mid-2026 los marca "Newly available" con Firefox en curso (secundario, mismo enlace). | **Opcional**, solo para el estado "stuck" del encabezado de dia y barra de progreso (`animation-timeline`), detras de `@supports (animation-timeline: scroll())` y `no-preference`. No esencial. |
| View Transitions | Ya hay `@view-transition { navigation: auto }` (main.css:2121) y `motion.ts`. | Ampliar: direccion (adelante/atras) entre paginas de ciudad con `view-transition-name` en el titulo; solo opacity/translate. |
| Container queries | Ya se usa 1 vez (`trip-edit-transit.css:26`). | **Adoptar** para tarjetas (`.legend-item`, `.trip-card`, `.te-act`): el layout de la fila depende del ancho del contenedor (panel 380-460 px del editor vs. pantalla completa), no del viewport. |
| `interactive-widget` | Solo Chrome/Firefox (ver G-12). | Anadir `interactive-widget=resizes-content` en el meta (inocuo en Safari) y, para iOS, un helper `visualViewport` que expone `--jp-kb` (alto del teclado) usado por snackbar y hojas. |
| WCAG 2.2 AA: 2.5.8 24 px, 2.5.7 alternativa a arrastre, 3.3.8 auth accesible | Verificado (2.5.8 en W3C; 3.3.8 en OTP-ERGONOMICS.md). | El repo ya apunta a 44 px; la propuesta fija 24 px como piso duro (test) y 44 px como objetivo; 48 px solo en acciones primarias de barra inferior. |

## 4. Propuesta de sistema de diseno mobile (compatible con el actual)

Reglas de compatibilidad: prefijo `--jp-`; no renombrar ni mover los bloques de color (`css-tokens.test.ts` los parsea); anadir token = no cambio visual; los ratchets de `design-tokens.json` solo bajan; presupuesto de CSS gzip (`bundle-budget.json`: index 8800, city 8800, total CSS 30600) obliga a **hojas nuevas lazy** (sheet, bottom-nav en shadow DOM) y a eliminar reglas muertas al anadir otras. `!important` solo en reduced motion.

### 4.1 Tokens nuevos (todos con su primer consumidor en el mismo cambio, como pide DESIGN-TOKENS.md)

| Grupo | Token | Valor | Notas |
|---|---|---|---|
| Espacio | `--jp-space-1..8` | 4, 8, 12, 16, 20, 24, 32, 40 px | Ya planificado; `trip-edit.css` ya los referencia con fallback. |
| Objetivo | `--jp-target-min` / `--jp-target` / `--jp-target-lg` | 24 / 44 / 48 px | Piso WCAG / objetivo del repo / acciones de barra inferior. |
| Safe area | `--jp-safe-t/r/b/l` | `env(safe-area-inset-*, 0px)` | Requiere `viewport-fit=cover` (WP-07). |
| Cromo | `--jp-nav-h`, `--jp-bottomnav-h` | 56 px, `calc(56px + var(--jp-safe-b))` | Para offsets de banners, snackbar, sheets. |
| Teclado | `--jp-kb` | 0 por defecto; `visualViewport` lo actualiza | Fallback sin JS = 0. |
| Capas | `--jp-z-sticky`, `--jp-z-map-controls`, `--jp-z-sheet` | 10, 400, 1800 | Los dos primeros ya estan planificados; `sheet` entre nav (1500) y overlay (2000). |
| Movimiento | `--jp-dur-slow` | 320 ms | Ya planificado; para sheets. |
| Tipografia | suelo `--jp-text-xs` = 12 px; sustituir literales 10/11 px | n/a | Baja el ratchet de `fontSizes`. Cuerpo 16, titulo de actividad sube de 14 a 16 en `max-width: 480px`; meta 13. |
| Color | `--jp-marker-N-fg` | `#fff` para 1, 6, 7, 8 (3.55-4.13: ver nota); `#1d1d1f` para 2, 3, 4, 5 (7.65, 11.13, 7.58, 8.88) | Los ratios blanco de 1, 6, 7, 8 (3.55, 4.02, 4.13, 3.65) siguen <4.5: oscurecer 8-12% esos cuatro tonos o usar `#1d1d1f` tambien; decidir con el dueno (cambia el aspecto del demo). |
| Color | `--jp-success-text`, `--jp-info-text` | `#1e7a34` (5.40 sobre blanco, 4.92 sobre tinte); info reutiliza `--jp-accent-text` (#0062c4: 5.18 sobre tinte; oscuro #409cff 5.13) | Sustituye `--jp-success`/`--jp-accent` como color de texto en toast/status. Dark ya pasa. |
| Color | `--jp-directions-icon` | `#248a3d` (4.40 sobre blanco, >3:1) | Para el icono; el texto/label usa `--jp-success-text`. |
| Esquema | `color-scheme` | `light` en `:root`, `dark` en `[data-theme="dark"]` | Cero bytes de layout; arregla pickers/scrollbars. |

### 4.2 Componentes (nuevos o refactor)

1. **`BottomNav`** (web component, estilos en su shadow DOM como `Navbar`/`SearchBar`): 3-4 destinos con icono SVG 24 + etiqueta 12 px siempre visible, 56 px + safe-area, borde superior 1 px, activo con barra superior de 3 px y `aria-current="page"`; visible en `max-width: 640px`; oculto en landscape bajo `max-height: 500px` (el nav ya se vuelve estatico ahi) o reducido a rail lateral (>=640 landscape).
2. **`Sheet`** (modulo + `sheet.css` lazy): `<dialog>` con `showModal()`; variantes `dialog` (centrada >=640) y `sheet` (anclada abajo en <640, `max-height: 90dvh`, padding inferior `max(16px, var(--jp-safe-b), var(--jp-kb))`, boton primario fijo al pie, asa rectangular de 32x4 px, cierre por Escape, boton Cerrar visible 44 px, `closedby`). Cuadrada. Sin animacion bajo reduced-motion.
3. **`MapPane`** (patron CSS, no componente): mapa `height: clamp(240px, 45svh, 480px)`, boton "Expandir mapa" (texto + SVG) que lo lleva a pantalla completa `100dvh` con gestos completos y boton "Cerrar mapa"; chip "Ver en mapa" en cada fila que centra sin saltar el scroll.
4. **`RowActions`**: patron de fila compacta: nombre 16 px + meta 13 px; acciones primarias (Mapa, Como llegar) como botones con icono y texto corto en una sola fila de 44 px dentro de `.legend-actions`; `popover` "Mas" para el resto en el editor; alternativa de boton para reordenar se conserva (2.5.7).
5. **`DaySwitcher`**: scroller horizontal sticky con `scroll-snap-type: x proximity`, chips 44 px con texto 14 px y dia activo con subrayado de 3 px + `aria-current`.
6. **`StatusBanner`/`Snackbar`**: unico componente con `--jp-bottomnav-h` y `--jp-kb` en su `bottom`.
7. **`FormField` helpers** (`src/modules/formAttrs.ts`): una funcion que aplica `enterkeyhint`, `inputmode`, `autocapitalize`, `spellcheck`, `autocomplete` por rol (nombre, ciudad, hotel, url, busqueda, numero).

### 4.3 Patrones

- **Navegacion**: arriba, solo marca + tema + sesion (compacto, no sticky salvo en landscape tablet); abajo, destinos principales. Buscar abre un `Sheet` a pantalla completa (resultados en lista, teclado `enterkeyhint=search`), no un overlay sobre la fila.
- **Mapa + lista**: en <640 mapa arriba sticky (`position: sticky; top: 0`) a 40-45svh y lista debajo; en >=640 landscape, dos paneles (lista 380-460 px, mapa resto) sin pestanas, usando `@container` para el layout de la fila.
- **Formularios**: etiqueta visible, errores con texto + icono SVG, `scroll-margin-top`/`scroll-padding` por cromo, `field-sizing: content` en textarea, boton primario siempre visible sobre el teclado (sheet con pie fijo).
- **Estado**: siempre texto; colores solo refuerzan (tokens `-text` con contraste). `prefers-contrast: high` amplia bordes a `--jp-border-strong` y aumenta bordes de estado a 2 px.
- **Movimiento**: View Transitions para cambio de pagina y apertura de sheet; solo `opacity`/`translate`; reduced-motion = sin movimiento (la regla global ya existe).
- **Hover**: todo `:hover` dentro de `@media (hover: hover)`; el feedback tactil es `:active` con cambio de fondo de 120 ms, sin `scale`.
- **Haptica**: no se agrega; feedback visual (`:active`, snackbar, `aria-live` polite). Si el dueno quiere vibracion en Android, detras de `navigator.vibrate?.()` y opcional.

## 5. Quick wins vs cambios estructurales

### Quick wins (S, bajo riesgo, un archivo o dos, sin cambio de layout)

| QW | Cambio | Archivos |
|---|---|---|
| QW-1 | `color-scheme` claro/oscuro | `main.css` |
| QW-2 | Tokens `-text` de exito/info y reemplazo en toast/status; icono directions a `#248a3d` | `main.css` |
| QW-3 | Foreground por marcador (contraste) | `main.css` (+ `map.ts` solo si el color se calcula en JS: no; ver WP-01) |
| QW-4 | `:hover` bajo `@media (hover: hover)` | `main.css`, resto de hojas (ver WP por archivo) |
| QW-5 | `interactive-widget=resizes-content`, `viewport-fit=cover` (con safe-area) y `theme-color` con `media` | build plugin (WP-07) |
| QW-6 | `enterkeyhint/inputmode/autocapitalize/spellcheck` via helper | `dashboard.html`, `views/*.ts` |
| QW-7 | `100vh` -> `100svh/dvh` en editor | `trip-edit.css` |
| QW-8 | Padding vertical de enlaces de atribucion hasta 24 px | `main.css:1497-1520` |
| QW-9 | `scroll-padding-top`, `overscroll-behavior-y: none` en body de app, `-webkit-tap-highlight-color: transparent` + `:active` | `main.css` |
| QW-10 | Quitar retrasos escalonados de `.day-group` (>3 elementos) | `main.css:1793-1805` |

### Cambios estructurales (M/L)

1. Navegacion inferior + nav superior compacto (G-01/G-02/G-03).
2. Primitivo `Sheet` sobre `<dialog>` y migracion de los 8 dialogos.
3. Mapa persistente + lista (ciudad, trip view, editor) con modo "expandir mapa".
4. Fila de lugar compacta con menu "Mas" (editor y ciudad).
5. Editor de dos paneles desde 640 px landscape; hoja de lista en portrait.
6. Capa de teclado (`--jp-kb` / `visualViewport`) y snackbar/hojas conscientes.

## 6. Paquetes de trabajo

Diseno para ejecucion paralela por agentes distintos sin colision de archivos. Cada archivo aparece en **un solo paquete** por ola. Convenciones: todos corren `npm run typecheck && npm run test:run` antes de terminar; ningun paquete edita `frontend/tests/design-tokens.json` (lo hace el paso de integracion final, WP-10, con `UPDATE_DESIGN_TOKENS=1`); ningun paquete anade `border-radius` != 0 ni emojis; cada CSS nuevo respeta `bundle-budget.json` (lazy o shadow DOM) y el commit lo justifica si sube el presupuesto. Mensajes de commit: una linea imperativa + el POR QUE.

Mapa de olas:
- **Ola 1 (en paralelo)**: WP-01, WP-02, WP-03a, WP-05, WP-06, WP-07, WP-08, WP-09.
- **Ola 2 (tras ola 1)**: WP-03b (depende de 03a), WP-04 (depende de WP-01 por `main.css`), WP-10 (integracion y ratchets).

Dependencias blandas de coordinacion (acordar contrato, no archivos): `--jp-bottomnav-h` y `--jp-kb` los define WP-01 en `main.css:root`; WP-02, WP-05 y WP-03a los consumen con fallback (`var(--jp-bottomnav-h, 0px)`), de modo que cualquier orden de merge es seguro.

---

### WP-01 - Higiene global de CSS y tokens (`main.css`)
- **Tareas**: QW-1 a QW-4, QW-8 a QW-10 (excepto reglas de leyenda y mapa de WP-04 en ola 2); tokens 4.1 (espacio, objetivo, safe-area, cromo, teclado, capas, `-fg`, `-text`); subir suelo tipografico (sustituir 10/11 px por `--jp-text-xs`); proteger hovers con `(hover:hover)`; `@media (prefers-contrast: high)` ampliado; `:active`.
- **Archivos exactos (exclusivos)**: `frontend/src/styles/main.css`, `frontend/tests/css-tokens.test.ts` (solo si hay que ampliar el parseo; no mover bloques), `docs/design/DESIGN-TOKENS.md` (mover tokens de "Planned" a "Scale in use").
- **Esfuerzo**: M. **Riesgo**: medio (hoja compartida por 14 paginas; cambia color de marcadores y toasts).
- **Criterios de aceptacion**: (1) `getComputedStyle(html).colorScheme` = `dark` con `data-theme="dark"`; (2) contraste >= 4.5:1 para texto de marcadores, toast/status exito/info (claro y oscuro) y >= 3:1 para el icono directions, verificado por test; (3) 0 reglas `:hover` fuera de `@media (hover:hover)` en `main.css`; (4) ningun `font-size` literal < 12 px en `main.css`; (5) `--jp-radius: 0` y ningun `border-radius` != 0 (test existente); (6) presupuesto CSS no sube mas de 1% (o se justifica).
- **Tests a anadir**: `frontend/tests/ui-contrast-tokens.test.ts` (calcula ratios WCAG sobre los pares token/fg y falla bajo umbral), `frontend/tests/ui-hover-gating.test.ts` (parsea `main.css`: todo `:hover` dentro de `@media (hover: hover)`), `frontend/tests/ui-color-scheme.test.ts` (regla `color-scheme` presente en light y dark).

### WP-02 - Navegacion: barra inferior y nav superior compacto
- **Tareas**: crear `BottomNav` (4.2.1); nav superior con etiqueta visible o `title` + texto accesible para "Mis viajes"; corregir G-01 (decision de diseno: en vez de arreglar el sticky del shadow, la barra inferior asume la navegacion persistente y el superior se queda estatico; si el dueno quiere cabecera sticky, mover `position:sticky` a `travel-nav:host` y cambiar `display:block` -> contenedor sin limite); oculto en landscape bajo; `aria-current`; atajo Buscar abre el panel existente.
- **Archivos exactos**: `frontend/src/components/Navbar.ts`, `frontend/src/components/BottomNav.ts` (nuevo), `frontend/src/main.ts` (una linea de import, unico paquete que lo toca), `frontend/src/i18n/areas/core.ts`, `frontend/src/i18n/catalog/en/core.ts`, `frontend/src/i18n/catalog/es/core.ts` (claves `nav.bottom.*`).
- **Esfuerzo**: M. **Riesgo**: medio (toda pagina; solape con snackbar/banners; Keycloak no afectado).
- **Criterios de aceptacion**: (1) en 320-430 px la barra inferior aparece en las 9 paginas de ciudad, dashboard, trip, profile y se oculta en landscape < 500 px de alto; (2) cada destino >= 48x56 px, texto visible, sin overflow horizontal; (3) activo comunicado por barra de 3 px + `aria-current` + peso; (4) con safe-area inferior > 0 la barra suma el inset; (5) el contenido final no queda tapado (padding inferior de `body`/contenedor = `--jp-bottomnav-h`; ese padding lo define WP-01 en `main.css`, ver contrato); (6) la busqueda sigue operable y cierra con Escape.
- **Tests a anadir**: `frontend/tests/bottom-nav.test.ts` (jsdom: destinos, aria-current, visibilidad por matchMedia), `tests/e2e/mobile-bottom-nav.spec.ts` (320/360/390/430 + landscape: tamano >= 44, sin tapar ultimo elemento, navegacion funciona, 2.5.8). Actualizar `tests/e2e/fixtures/mobile.ts` NO: lo posee WP-09; WP-02 solo lo consume.

### WP-03a - Primitivo `Sheet` sobre `<dialog>`
- **Tareas**: modulo `sheet.ts` + `sheet.css` lazy (4.2.2) con foco inicial configurable, `alertdialog` para destructivos, cierre por Escape/boton, `closedby`, retorno de foco, pie primario fijo, teclado (`--jp-kb`), safe-area, reduced-motion; sin migrar dialogos existentes todavia.
- **Archivos exactos**: `frontend/src/modules/sheet.ts` (nuevo), `frontend/src/styles/sheet.css` (nuevo), `frontend/src/i18n/areas/trips.ts` NO (no se tocan textos existentes; las claves comunes `sheet.close` van en `frontend/src/i18n/areas/core.ts` -> **conflicto con WP-02**: usar un area nueva `frontend/src/i18n/areas/sheet.ts` + `catalog/en/sheet.ts` + `catalog/es/sheet.ts` y registrarla en `frontend/src/i18n/registry.ts`, unico paquete que lo edita en ola 1).
- **Esfuerzo**: M. **Riesgo**: medio (WebKit y `closedby`; verificar tabla de compatibilidad de MDN).
- **Criterios de aceptacion**: (1) `Sheet.open()` usa `showModal()`, fondo inerte, Escape cierra, foco vuelve al disparador; (2) a 360x640 con teclado simulado el campo enfocado y el boton primario son visibles; (3) cuadrado, sin emojis; (4) bajo `prefers-reduced-motion: reduce` no hay transicion; (5) polyfill-free: si `HTMLDialogElement.showModal` falta, fallback a `.overlay` actual.
- **Tests a anadir**: `frontend/tests/sheet.test.ts` (jsdom con shim de `showModal`: apertura, Escape, foco, variante por ancho), `tests/e2e/mobile-sheet.spec.ts` (viewport reducido, teclado, safe-area).

### WP-03b - Migrar los 8 dialogos a `Sheet` (ola 2, depende de WP-03a)
- **Archivos exactos**: `frontend/src/modules/deleteTripDialog.ts`, `transferDialog.ts` (en `src/pages/`), `accountDeleteDialog.ts`, `passwordChangeDialog.ts`, `passkeyCampaign.ts`, `frontend/src/pages/dashboard.ts`, `frontend/dashboard.html`, `frontend/src/pages/profile.ts`, `frontend/profile.html`, `frontend/src/modules/modalFocus.ts` (solo si queda sin uso), textos de dialogo en `frontend/src/i18n/areas/dashboard.ts` y `profile.ts` si cambian.
- **Esfuerzo**: L (dividir en dos agentes por carpeta si hace falta: destructivos vs formularios). **Riesgo**: alto (flujos de auth, passkey, OTP; tests e2e existentes con selectores).
- **Criterios de aceptacion**: (1) todos los selectores e2e existentes siguen pasando o se actualizan en el mismo cambio; (2) ningun `.overlay`/`.modal` artesanal queda salvo `aiPlanner` (ver abajo); (3) foco inicial en la opcion segura en destructivos; (4) `dashboard.html` nombre de viaje con `enterkeyhint="next"`, `autocapitalize="sentences"`, `textarea` con `field-sizing: content`; (5) sin regresion en OTP (`enhanceOtpInput`).
- **Tests a anadir**: `frontend/tests/dialogs-native.test.ts` (cada dialogo expone `<dialog>`, `aria-modal` implicito, `alertdialog` en destructivos); ampliar `tests/e2e/mobile-platform.spec.ts` NO (lo posee WP-09): crear `tests/e2e/mobile-dialogs.spec.ts`.
- Nota: `aiPlanner.ts:1455` (overlay propio con 1455+ lineas) queda fuera; migrarlo es un paquete aparte.

### WP-04 - Mapa y pagina de ciudad (ola 2, depende de WP-01 por `main.css`)
- **Tareas**: altura de mapa `clamp(240px, 45svh, 480px)` + landscape; modo "Expandir mapa" a pantalla completa (dvh) con gestos completos; fila de leyenda compacta con botones Mapa/Como llegar con texto + SVG (4.2.4); `DaySwitcher` sticky (4.2.5); `activityFocus` sin salto de scroll agresivo (usa `scroll-margin`/sheet); atribucion 24 px; hint de gestos.
- **Archivos exactos**: `frontend/src/modules/baseMap.ts`, `mapGestures.ts`, `map.ts`, `overviewMap.ts`, `activityFocus.ts`, `declutter.ts`, `frontend/src/styles/map.css` (nuevo, importado por `map.ts`/`overviewMap.ts`), **y** en `main.css` unicamente las regiones de mapa/leyenda/chips (lineas ~788-1100 y 1480-1520, 1614-1632, 1700-1780, 2491-2530) tras el merge de WP-01; claves en `frontend/src/i18n/areas/mapText.ts` y `catalog/en|es/mapText.ts`.
- **Esfuerzo**: L. **Riesgo**: alto (Leaflet, gestos, e2e de mapa en 3 motores).
- **Criterios de aceptacion**: (1) `tokyo.html` a 390x844 mide <= 3200 px de alto con las mismas actividades; (2) botones de fila siguen >= 44x44 con texto visible; (3) "Expandir mapa" permite pan a un dedo y zoom y se cierra con boton y Escape sin perder el scroll; (4) en 740x360 el mapa no supera 100svh - cromo; (5) `map-touch-gestures.test.ts` y `mobile-map-gestures.spec.ts` verdes; (6) atribucion legible y enlaces >= 24 px de alto; (7) `border-radius: 0` en controles Leaflet (test existente).
- **Tests a anadir**: `frontend/tests/map-expand.test.ts`, `tests/e2e/mobile-city-density.spec.ts` (alto de pagina, tamanos, landscape, expandir mapa).

### WP-05 - Editor: dos paneles, filas compactas, teclado y atributos de campos
- **Tareas**: dos paneles desde `(min-width: 640px) and (orientation: landscape)` y desde 960 en vertical (hoy 960); en portrait mapa arriba sticky + lista; fila de lugar con menu "Mas" (`popover`) y alternativa de botones conservada; `100vh` -> `svh/dvh`; snackbar con `--jp-bottomnav-h` y `--jp-kb`; `.te-banners` con offset del cromo; atributos de campo (E-05) via helper.
- **Archivos exactos**: `frontend/src/styles/trip-edit.css`, `trip-edit-activity.css`, `trip-edit-transit.css`, `trip-edit-share.css`, `budget.css`; `frontend/src/pages/trip-edit.ts`, `frontend/src/pages/trip-edit/**` (incluye `views/activityRow.ts`, `cityView.ts`, `tripView.ts`, `routeView.ts`, `transitZone.ts`, `ui/*`), `frontend/src/modules/formAttrs.ts` (nuevo), `frontend/trip-edit.html`, textos en `frontend/src/i18n/areas/editor.ts` y `catalog/en|es/editor.ts`.
- **Esfuerzo**: L. **Riesgo**: alto (editor con 505+328 lineas de CSS, cola de guardado, e2e de arrastre tactil).
- **Criterios de aceptacion**: (1) a 667x375 el mapa y la lista son visibles a la vez; (2) fila de lugar <= 96 px a 390 px (ahora ~165) con todas las acciones alcanzables por boton; (3) reordenar sigue sin arrastre (WCAG 2.5.7) y con arrastre tactil; (4) snackbar y banner de guardado visibles con teclado simulado y con barra inferior; (5) todos los inputs de texto con `enterkeyhint`/`autocapitalize` coherentes; (6) 0 literales `100vh` en `trip-edit*.css`; (7) e2e `trip-edit.spec.ts`, `trip-edit-resilience.spec.ts`, `mobile-touch.spec.ts` verdes.
- **Tests a anadir**: `frontend/tests/form-attrs.test.ts`, `frontend/tests/trip-edit-row-actions.test.ts`, `tests/e2e/mobile-editor-layout.spec.ts` (dos paneles landscape, alto de fila, snackbar con teclado).

### WP-06 - Busqueda y planificador IA: formularios y teclado
- **Tareas**: busqueda como `Sheet` a pantalla completa en phones (usa WP-03a: coordinar API, no archivos), `type="search"`, `enterkeyhint="search"`, resultados con 44 px; planificador IA: `enterkeyhint`, `inputmode`, fechas, tarjetas con pie fijo y safe-area, `field-sizing`.
- **Archivos exactos**: `frontend/src/components/SearchBar.ts`, `searchBarStyles.ts`, `searchPanel.ts`, `searchPanelStyles.ts`, `frontend/src/pages/aiPlanner.ts`, `aiPlannerCards.ts`, `aiPlannerStages.ts`, `aiPlannerView.ts`, `aiPlannerTech.ts`, `frontend/src/styles/ai-planner.css`, `frontend/src/i18n/areas/ai.ts`, `catalog/en|es/ai.ts`.
- **Esfuerzo**: M. **Riesgo**: medio (busqueda es transversal; planificador tiene muchos tests `ai-*`).
- **Criterios de aceptacion**: (1) a 360x640 con teclado el campo de busqueda y la primera fila de resultados quedan visibles; (2) todos los campos del planificador con atributos de teclado correctos; (3) `ai-planner-*.test.ts` y `search*.test.ts` verdes; (4) literales 11 px de `ai-planner.css:161` reemplazados.
- **Tests a anadir**: `frontend/tests/search-input-attrs.test.ts`, `tests/e2e/mobile-search.spec.ts`.

### WP-07 - Shell PWA: meta, manifest, iconos (inyeccion por plugin de build)
- **Tareas**: plugin Vite que inyecta en todas las paginas `viewport-fit=cover`, `interactive-widget=resizes-content`, dos `<meta name="theme-color">` con `media` (claro/oscuro), `color-scheme` meta, `apple-mobile-web-app-capable` y estilo; alinear `manifest.json` (`theme_color`, `background_color`, icono `maskable` real con zona segura de 80%); sin tocar los 14 HTML.
- **Archivos exactos**: `frontend/build/mobileMetaPlugin.ts` (nuevo), `frontend/build/mobileMetaPlugin.test.ts` o `frontend/tests/mobile-meta-plugin.test.ts`, `frontend/vite.config.ts`, `frontend/public/manifest.json`, `frontend/public/icons/*` (maskable nuevo).
- **Esfuerzo**: S/M. **Riesgo**: medio: `viewport-fit=cover` sin padding de safe-area deja contenido bajo notch; **orden de merge: WP-01 (aporta `--jp-safe-*` y padding de `.container`) antes que WP-07**, o activar `viewport-fit` tras el merge de WP-01.
- **Criterios de aceptacion**: (1) las 14 paginas de `dist/` contienen los metas (test sobre el HTML construido); (2) `viewport` conserva `width=device-width, initial-scale=1` y no bloquea zoom (test existente); (3) `theme-color` claro/oscuro correcto sin JS; (4) manifest valido y icono maskable con zona segura; (5) CSP sin cambios.
- **Tests a anadir**: `frontend/tests/mobile-meta-plugin.test.ts`, extender (o crear) `tests/e2e/mobile-pwa-shell.spec.ts` (metas, manifest, standalone).

### WP-08 - Dashboard, tarjetas y vista de viaje: densidad y tipografia
- **Tareas**: tarjetas de viaje con acciones primarias en el pulgar (Ver/Editar), texto de etiquetas con contraste medido, 12 -> 13 px en metadatos; `trip-view` con fila compacta (reutiliza el patron `RowActions` por clase, sin tocar `main.css`) y literales 11 px; tap-through de ciudad cubierto.
- **Archivos exactos**: `frontend/src/styles/dashboard.css`, `frontend/src/styles/trip-view.css`, `frontend/src/pages/tripCards.ts`, `frontend/src/pages/tripDetail.ts`, `frontend/src/pages/sharedTrips.ts`, `frontend/trip.html`, claves en `frontend/src/i18n/areas/trips.ts` y `trip.ts` con sus `catalog/en|es`.
- **Esfuerzo**: M. **Riesgo**: bajo-medio.
- **Criterios de aceptacion**: (1) a 360 px la primera tarjeta y su accion principal son visibles sin scroll bajo la cabecera; (2) etiquetas "Public"/"In N days" >= 4.5:1 en claro y oscuro (test de tokens); (3) 0 literales de 11 px en `trip-view.css`; (4) `dashboard.test.ts` y specs de trips verdes.
- **Tests a anadir**: `frontend/tests/trip-cards-mobile.test.ts`, `tests/e2e/mobile-trip-view-tap.spec.ts`.

### WP-09 - Guardarrailes de pruebas y re-captura
- **Tareas**: ampliar la auditoria mobile (piso duro 24 px, hit-test de marcadores, contraste de texto computado, overflow por `scrollWidth`, `color-scheme`), CLS < 0.05 en el sweep, teclado simulado; re-capturar `docs/design/mobile-screens/` con el header de una fila (opt-in `MOBILE_SCREENSHOTS`); actualizar `MOBILE-COVERAGE.md`.
- **Archivos exactos**: `tests/e2e/fixtures/mobile.ts`, `tests/e2e/fixtures/mobileScreens.ts`, `tests/e2e/mobile-layout.spec.ts`, `mobile-touch.spec.ts`, `mobile-platform.spec.ts`, `mobile-screens.spec.ts`, `docs/design/MOBILE-COVERAGE.md`, `docs/design/mobile-screens/*.png`.
- **Esfuerzo**: M. **Riesgo**: bajo (solo pruebas y docs; riesgo de falsos rojos al activar umbrales nuevos: activarlos tras las olas o detras de una variable).
- **Criterios de aceptacion**: (1) 0 objetivos < 24 px sin excepcion documentada; (2) CLS medido <= 0.05 por pantalla; (3) capturas nuevas a 360/390/430 claro y oscuro de las 12 pantallas listadas en el doc; (4) la tabla de cobertura marca las filas "gap" actualizadas.
- **Tests a anadir**: los propios (es el paquete de tests); no toca `frontend/src/**` ni los tests unitarios de otros paquetes.

### WP-10 - Integracion (ola 2, un solo agente)
- **Tareas**: ejecutar `cd frontend && UPDATE_DESIGN_TOKENS=1 npx vitest run tests/design-tokens.test.ts` para bajar ratchets; revisar `bundle-budget.json` (solo si algun paquete lo justifica); correr `npm run typecheck && npm run test:run` y la suite mobile (`npm run build:frontend && cd tests && SKIP_REAL_AUTH=1 npx playwright test --project=mobile --project=mobile-android`, ademas de `mobile-webkit` en CI); autoreview del diff conjunto.
- **Archivos exactos**: `frontend/tests/design-tokens.json`, `frontend/build/bundle-budget.json`, `docs/design/DESIGN-TOKENS.md` (solo la tabla final de ratchets).
- **Esfuerzo**: S. **Riesgo**: bajo.

### Matriz de propiedad de archivos (resumen anti-colision)

| Zona | Dueno (ola 1) | Dueno (ola 2) |
|---|---|---|
| `src/styles/main.css` | WP-01 | WP-04 (solo regiones de mapa/leyenda) |
| `src/components/Navbar.ts`, `BottomNav.ts`, `src/main.ts`, `i18n/areas/core.ts` | WP-02 | - |
| `src/modules/sheet.ts`, `src/styles/sheet.css`, `i18n/areas/sheet.ts`, `i18n/registry.ts` | WP-03a | - |
| dialogos, `dashboard.ts/html`, `profile.ts/html` | - | WP-03b |
| mapa, `map.ts`, `baseMap.ts`, `src/styles/map.css` | - | WP-04 |
| `trip-edit*.css`, `pages/trip-edit/**`, `trip-edit.html`, `budget.css` | WP-05 | - |
| buscador, planificador IA, `ai-planner.css` | WP-06 | - |
| `build/`, `vite.config.ts`, `public/manifest.json`, `public/icons` | WP-07 | - |
| `dashboard.css`, `trip-view.css`, `tripCards.ts`, `tripDetail.ts`, `trip.html` | WP-08 | - |
| `tests/e2e/fixtures/*`, specs `mobile-*.spec.ts` existentes, `MOBILE-COVERAGE.md`, `mobile-screens/` | WP-09 | - |
| `tests/design-tokens.json`, `bundle-budget.json` | - | WP-10 |

Los tests nuevos de cada paquete viven en archivos propios (`frontend/tests/*.test.ts`, `tests/e2e/mobile-<area>.spec.ts`), por lo que no chocan entre paquetes.

## 7. Orden recomendado y riesgos transversales

1. Ola 1 completa en paralelo; WP-01 y WP-07 primero en el merge (tokens y meta).
2. Ola 2: WP-03b y WP-04 (ambos L); WP-10 al final.
3. Riesgos: (a) presupuesto de CSS (30600 gzip total) obliga a hojas lazy y a borrar reglas muertas; (b) `viewport-fit=cover` sin safe-area es regresion visible en iPhone (coordinar WP-01/WP-07); (c) la barra inferior altera el padding inferior de toda pagina: el contrato `--jp-bottomnav-h` debe existir antes de que el editor/snackbar lo lean (fallback `0px` lo hace seguro); (d) cambios de color de marcadores afectan al demo y a las capturas del dueno: requiere su aprobacion antes de WP-01 (alternativa sin tocar color: texto `#1d1d1f` en 2-5 y oscurecer 1, 6, 7, 8); (e) iOS real: `visualViewport`, `dvh` y standalone solo se confirman en dispositivo (lista R de MOBILE-COVERAGE).

## 8. Fuentes consultadas (2026-11-07)

- W3C, Understanding SC 2.5.8 Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html (primaria, leida).
- MDN, `<dialog>`: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog (primaria, leida; soporte de `closedby` sin fecha en la pagina).
- MDN, meta viewport e `interactive-widget`: https://developer.mozilla.org/en-us/docs/Web/HTML/Guides/Viewport_meta_element ; WebKit Bugzilla 230225: https://bugs.webkit.org/show_bug.cgi?id=230225 (resultados de busqueda, no leidos en pagina completa).
- 9to5Google, Material 3 Expressive navegacion y toolbars: https://9to5google.com/2025/05/14/material-3-expressive-navigation/ ; https://9to5google.com/2025/05/18/material-3-expressive-toolbars/ (secundaria; sin guia de bottom sheets).
- heise y TapSmart sobre Reduce Transparency en iOS 26: https://heise.de/-10445465 ; https://www.tapsmart.com/news/reduce-liquid-glass/ (secundarias; HIG oficial no recuperada).
- Estado de CSS moderno: https://modern-css.com/changelog/ ; https://utilitymint.pages.dev/blog/css-container-queries-view-transitions-2026-complete-guide (secundarias; verificar en webstatus.dev antes de adoptar).
- Navegacion inferior: https://uxplanet.org/bottom-tab-bar-navigation-design-best-practices-48d46a3b0c36 ; https://shop.smashingmagazine.com/2016/11/the-golden-rules-of-mobile-navigation-design/ (secundarias; la busqueda no devolvio NN/g).
- Repo: CLAUDE.md, `docs/design/{MOBILE-COVERAGE,DESIGN-TOKENS,MAP-INTERACTION,TRIP-CREATION-UX,OTP-ERGONOMICS}.md`, `frontend/build/bundle-budget.json`.
