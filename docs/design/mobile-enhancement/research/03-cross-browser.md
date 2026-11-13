# 03 - Compatibilidad cross-browser mobile

Fecha del informe: 2026-11-07. Repo en `b8e4f4e`. Alcance: solo investigacion; no se modifico codigo.

Etiquetas de evidencia:
- **MEASURED**: observado aqui (comando, build o sonda en Chromium).
- **SOURCED (url, fecha)**: leido en una pagina durante esta sesion.
- **ASSUMED**: conocimiento previo del autor (hasta mediados de 2026), NO verificado en esta sesion. Verificar en caniuse/MDN antes de decidir. La herramienta de busqueda devolvio poco sobre caniuse; por eso la mayor parte de la matriz es ASSUMED.

---

## 0. Que se pudo y que no se pudo probar aqui

| Intento | Resultado | Etiqueta |
|---|---|---|
| `npx playwright install webkit` | La descarga funciono (`/opt/pw-browsers/webkit-2287`), pero el binario **no arranca**: faltan libs del sistema (`libgtk-4`, `libgraphene`, `libevent-2.1`, `libgstgl`, `libavif.so.16`, `libwayland-server`, `libmanette`...). `webkit.launch()` falla. Arreglarlo requiere `playwright install-deps` (apt, root, cambia el entorno); no se hizo. | MEASURED |
| Chromium con descriptor iPhone 13 y Pixel 7 sobre `vite preview` del `dist/` actual | Funciona. Sin overflow horizontal en `index.html` a 390 y 412 px. | MEASURED |
| Sonda de APIs bajo UA iPhone 13 (Chromium) | Reporta `navigator.vibrate`, `wakeLock`, `setAppBadge`, `OTPCredential`, `Navigation`, `popover`, `field-sizing`, `anchor-name`, `animation-timeline`: todo **true**. Ninguna existe asi en Safari iOS. **El proyecto `mobile` (Chromium con UA iPhone) NO sirve para detectar ausencias de API; solo valida layout y tacto.** | MEASURED |
| `esbuild --target=X` sobre los 61 `.js` de `dist/assets` | `safari15`, `safari16`, `firefox115`: 0 fallos. `safari14`, `chrome87`, `es2020`: 12 de 61 fallan por **top-level await**. Suelo real de sintaxis JS = Safari 15 / Chrome 89 / Firefox 89. | MEASURED |
| CSS emitido (`dist/assets/*.css`) | Se emiten sin transformar `:has(` (11), `@container` (1), `@starting-style` (3), `@view-transition` (1), `translate:` (5). 0 usos de nesting. | MEASURED |
| Config de Playwright | Ya existen `mobile-webkit` (iPhone 13 sobre WebKit real) y `webkit` desktop, ejecutados en el job CI `e2e-webkit` (`.github/workflows/ci.yml:346-377`). El sandbox no puede ejecutarlos. CI es la unica validacion WebKit. | MEASURED (config) |

Requiere dispositivo real o nube de dispositivos (ver plan de pruebas, seccion 6): Safari iOS real (URL bar, teclado, safe areas, ITP, passkeys, OTP autofill), PWA standalone iOS, Samsung Internet, Firefox Android, WebViews de apps (Instagram/Facebook/WhatsApp/Gmail).

---

## 1. Matriz de soporte feature x navegador

Leyenda: Si = soportado; No; Parcial = con limites (nota); n/a. Columnas: **iOS16**/**iOS17**/**iOS18**/**iOS26** = Safari (y todo WKWebView) en esa major; **ChA** = Chrome Android; **Sam** = Samsung Internet; **FFA** = Firefox Android; **Edge** = Edge mobile (Chromium); **WV-iOS** = in-app browser en WKWebView; **WV-And** = Android WebView (Instagram/Facebook/Gmail suelen usar Chrome Custom Tabs o WebView; WhatsApp usa Custom Tabs/WebView segun version); **PWA-iOS** = instalada standalone.

Fuentes: salvo marca explicita, **ASSUMED**. Filas SOURCED: ver notas.

| Feature | iOS16 | iOS17 | iOS18 | iOS26 | ChA | Sam | FFA | Edge | WV-iOS | WV-And | PWA-iOS | Uso en repo |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| dvh/svh/lvh | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si (Chromium del WV) | Si | `main.css:2544` dvh con fallback vh |
| `env(safe-area-inset-*)` | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si, y con `viewport-fit=cover` pasa a ser obligatorio | `main.css:2441`, `account.css:152,258`, `trip-edit.css:84`; sin `viewport-fit=cover` |
| `color-scheme` (CSS/meta) | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | **0 usos** en `src/styles` (el tema Keycloak si: `login.css:97`) |
| `light-dark()` | No | Si (17.5) | Si | Si | Si (123) | Si (recientes) | Si (120) | Si | Si | Depende del WV | Si | 0 usos (correcto: iOS16 no) |
| `:has()` | Si (15.4) | Si | Si | Si | Si (105) | Si | Si (121) | Si | Si | Si | Si | `ai-planner.css:254-257`, `main.css:375`, `trip-view.css:120,143` |
| Container queries (size) | Si (16) | Si | Si | Si | Si | Si | Si (110) | Si | Si | Si | Si | `trip-edit-transit.css:9,26` |
| `@layer` | Si (15.4) | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | 0 usos |
| CSS nesting | Parcial (16.5+; `&` relajado en 18.2) | Si | Si | Si | Si (120) | Si | Si (117) | Si | Si | Depende | Si | 0 usos; no introducir sin transpilar |
| Popover API | No | Si (17) | Si | Si | Si (114) | Si | Si (125) | Si | Si | Si | Si | 0 (solo `--jp-z-popover` tokens) |
| `<dialog>` / `showModal` | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | **0**: modales con div + `role=dialog` + `inert` a mano (`modalFocus.ts`, `passkeyCampaign.ts:250`) |
| View Transitions same-document | No | No | Si (18) | Si | Si (111) | Si | Si (reciente, ~144) | Si | Si | Si | Si | `motion.ts:46`, `tripDetail.ts:872`, `ai-planner.css:315` (con guard) |
| View Transitions cross-document (`@view-transition`) | No | No | Si (18.2) | Si | Si (126) | Si | No | Si | Si | Si | Si | `main.css:2121` (ignorada donde no existe; seguro) |
| Speculation Rules | No | No | No | No (26.2-26.6 "disabled by default") | Si (109) | Si | No | Si | No | Si | No | 0 usos. SOURCED: caniuse Speculation rules, 2026-11-07, https://caniuse.com/wf-speculation-rules (Safari no soportado/disabled; Firefox no; FF Android 153 no) |
| `field-sizing` | No | No | No | **Sin confirmar** (las notas 26.4/26.5 consultadas no lo mencionan) | Si (123) | Si | No | Si | No | Depende | No | 0 usos |
| Scroll-driven animations | No | No | No | Si (26.0; en compositor desde 26.4) | Si (115) | Si | No (flag) | Si | Si en iOS26 | Depende | Si en iOS26 | 0 usos. SOURCED: https://webkit.org/blog/17862/webkit-features-for-safari-26-4/ y blog 26.0 (2026-11-07) |
| Anchor positioning | No | No | No | Si (26.0; refinada en 26.1/26.2/26.5) | Si (125) | Si | Si (~147, ASSUMED) | Si | Si en iOS26 | Depende | Si en iOS26 | 0 usos. SOURCED (Safari): webkit.org 26.x via busqueda 2026-11-07 |
| WebAuthn / passkeys | Si | Si | Si | Si | Si | Si (Google Password Manager o proveedor) | Parcial (depende de Android/proveedor) | Si | **Parcial/incierto** (necesita entitlement de la app; muchos in-app fallan) | Parcial | Si | `passkeyCampaign.ts:25`, `dashboard.ts:631`, tema Keycloak `passkey-*.js` |
| Conditional UI (`mediation:'conditional'`) | Si (16.4) | Si | Si | Si | Si (108) | Si | Parcial | Si | Parcial | Parcial | Si | `passkey-first.js:223-251` con `isConditionalMediationAvailable` (bien) |
| WebAuthn Signal API (`signalUnknownCredential`, `signalAllAcceptedCredentials`) | No confirmado | No confirmado | No confirmado | **Sin confirmar** (notas 26.4/26.5 solo citan PRF y PIN/UV v2) | Si (132+) | Si | No | Si | No | Depende | No confirmado | `passkey-signal.js:74` hace feature detect (bien) |
| WebAuthn PRF | n/a | n/a | n/a | Si (26.4, SOURCED https://webkit.org/blog/17862/webkit-features-for-safari-26-4/) | Si | Si | n/a | Si | n/a | n/a | Si | 0 usos |
| Navigation API | No | No | No | Si (~26.2; 26.4 solo fixes, SOURCED) | Si (102) | Si | Si (~147, ASSUMED) | Si | Si en iOS26 | Si | Si | 0 usos |
| Web Share (`navigator.share`) | Si | Si | Si | Si | Si | Si | Si | Si | Parcial | Si | Si | **0 usos**; el copiar-enlace usa clipboard (`tripDetail.ts:1115,1149`, `trip-edit/app.ts:550`) |
| Badging API | No (solo PWA 16.4+) | Solo PWA | Solo PWA | Solo PWA | Solo PWA instalada | Solo PWA | No | Solo PWA | No | No | Si, con permiso de notificaciones | 0 usos (irrelevante hoy) |
| Screen Wake Lock | Si (16.4; bug en standalone corregido ~18.4) | Si | Si | Si | Si | Si | Si (126) | Si | Parcial | Si | Si | 0 usos (util para modo "en ruta") |
| Vibration | **No** | **No** | **No** | **No** | Si | Si | Si | Si | No | Si | **No** | 0 usos (correcto: no usar sin guard) |
| `beforeinstallprompt` | **No** | **No** | **No** | **No** | Si | Si | No | Si | No | No | No (Compartir > Anadir a pantalla de inicio) | 0 usos |
| Manifest en iOS | Parcial (16.4+: lee nombre/iconos/display; prefiere `apple-touch-icon`) | Si | Si | Si (iOS26: todo sitio anadido abre como web app por defecto) | Si | Si | Parcial | Si | n/a | n/a | n/a | `manifest.json`; falta `id`, maskable propio |
| SW + Cache Storage | Si | Si | Si | Si | Si | Si | Si | Si | **No/limitado** (solo apps con `WKAppBoundDomains`) | Parcial | Si | `sw.js`, `main.ts:86` (catch, bien) |
| Eviction 7 dias (ITP) | Si, en Safari (no PWA) | Si | Si | Si | No | No | No | No | n/a | n/a | Contador propio, mas laxo (SOURCED parcial, ver 4.3) | no hay `navigator.storage.persist()` |
| Cookies de terceros (iframe SSO) | **Bloqueadas** | Bloqueadas | Bloqueadas | Bloqueadas | Permitidas hoy (Google abandono el bloqueo, ASSUMED) | Permitidas/segun ajuste | Particionadas (TCP) | Permitidas | Bloqueadas | Segun WV | Bloqueadas | `keycloak.ts:596-609`, `silent-check-sso.html` |
| bfcache | Si | Si | Si | Si | Si | Si | Si (FF Android si) | Si | Parcial | Parcial | Parcial | `pageshow` ya gestionado (`clientErrors.ts:178`, `keycloak.ts:555`) |
| `overscroll-behavior` | Si (16) | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | **0 usos** |
| `touch-action` | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | `trip-edit-activity.css:18` (asa de arrastre); mapa via JS `mapGestures.ts` |
| Input zoom iOS (<16px) | Aplica | Aplica | Aplica | Aplica | n/a | n/a | n/a | n/a | Aplica | n/a | Aplica | Resuelto bajo `(pointer: coarse)` (MOBILE-COVERAGE bug 1) |
| `type=date` | Rueda nativa; estilo limitado | idem | idem | idem | Si | Si | Si | Si | Si | Si | Si | `dashboard.html:158,163` |
| `autocomplete=one-time-code` | Si (iOS12+, SMS) | Si | Si | Si | Si (teclado) | Parcial | Parcial | Si | Parcial | Parcial | Si | `otpInput.ts`, OK |
| WebOTP (`OTPCredential`) | No | No | No | No | Si | Si | No | Si | No | Parcial | No | 0 (solo vale para SMS con formato `@dominio #codigo`; el repo envia e-mail: no aplica) |
| `VisualViewport` | Si (13+) | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | **0 usos** |
| `interactive-widget` (meta viewport) | No (ignorado) | No | No | No | Si (108+) | Si | Si (132, ASSUMED) | Si | No | Si | No | 0 usos |
| `prefers-reduced-motion` | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | Si | 13 usos |
| `forced-colors` / `prefers-contrast` | Parcial (contrast Si; forced-colors no en iOS) | idem | idem | idem | Si (Windows/Android 14+?) | Parcial | Si | Si | idem | idem | idem | `trip-edit.css:353`, `main.css:1870` |
| `@starting-style` | No | No (17.5 Si) | Si | Si | Si (117) | Si | Si (129) | Si | Si | Si | Si | `main.css:~2125` (solo mejora) |

Notas de soporte mas importantes para el parque iOS 16/17: `light-dark()`, popover, `@starting-style` (17.5), View Transitions y Navigation API no existen. El repo ya los trata como mejora con guard o los ignora; mantener asi.

---

## 2. Politica efectiva de build

| Hecho | Evidencia |
|---|---|
| `build.target: 'esnext'` (`frontend/vite.config.ts:19`) | MEASURED |
| No hay `browserslist` en ningun `package.json`, ni `.browserslistrc`, ni `postcss.config*`, ni autoprefixer, ni `@vitejs/plugin-legacy` | MEASURED (grep) |
| Con `esnext`, esbuild **no baja** sintaxis JS; y Vite usa el mismo target para CSS, asi que **no baja** CSS moderno (`@starting-style`, `:has`, `translate`, `color-mix`) ni prefija | MEASURED en dist; semantica de Vite 5: SOURCED conocimiento previo (ASSUMED) |
| El target por defecto de Vite 5 (`'modules'` = chrome87, edge88, firefox78, safari14) se descarto al poner `esnext`. Aun asi el codigo emitido necesita **top-level await** (12 de 61 chunks) | MEASURED |
| Consecuencia: **Safari 14 e inferiores quedan rotos sin aviso**; Safari 15+ ejecuta el JS. iOS 14 ya es irrelevante en 2026 (ASSUMED), pero el suelo no esta declarado ni testeado: es accidental | MEASURED |
| Prefijos `-webkit-` escritos a mano: `-webkit-line-clamp` (con `-webkit-box`), `-webkit-appearance`, `::-webkit-scrollbar`, `-webkit-font-smoothing`. Sin autoprefixer no hay `-webkit-text-size-adjust`, `-webkit-backdrop-filter` etc. | MEASURED (`main.css:343,1283`; `trip-view.css:361,419,685`) |
| Polyfills: no hay; hoy no son necesarios para Safari 15+ (todo lo usado esta soportado, ver ES features: `replaceAll` x2, `??=` x12 en el dist, ambos Safari 13.1/14). Vite inyecta el polyfill de `modulepreload` por defecto | MEASURED + ASSUMED |

Conclusion: no hay un bug de transpilado hoy, pero **el suelo de navegadores no esta decidido por nadie**. Cualquier dependencia nueva o `toSorted/findLast/Promise.withResolvers/Array.fromAsync` pasaria a produccion sin avisar y romperia iOS 16.

---

## 3. Hallazgos en el repo

Severidad: P0 rompe una funcion en un navegador objetivo; P1 degradacion visible o riesgo alto; P2 pulido / robustez.
No hay P0 confirmado: la cobertura movil previa ya cerro lo grueso. Los P1 son los de mayor valor.

### P1

| ID | Hallazgo | Archivo:linea | Navegadores | Evidencia |
|---|---|---|---|---|
| X-01 | Sin `color-scheme` en el CSS de la app. El tema se aplica con `data-theme` y variables, pero los controles nativos (scrollbars, `<input type=date>`, autofill, selects, `<details>`, hoja de comparticion) siguen en claro cuando la app esta en oscuro. En Samsung Internet con "modo oscuro" forzado, el navegador puede invertir colores de la pagina ya oscura. Falta tambien `<meta name="color-scheme">`. | `src/styles/main.css` (`:root` y `[data-theme=dark]`); todos los `*.html` | Safari, Samsung, Chrome | MEASURED (0 usos); efecto en Samsung ASSUMED |
| X-02 | `viewport-fit=cover` ausente en los 17 HTML y sin metas `apple-mobile-web-app-*`. En iOS standalone la barra de estado queda con el estilo por defecto, el contenido no usa el area completa y los `env(safe-area-inset-*)` del repo valen 0 en Safari normal. Es una decision, no un bug, pero esta sin documentar y sin probar. | `*.html:5` (viewport), `index.html:6-18` | PWA-iOS | MEASURED; efecto ASSUMED |
| X-03 | `theme-color` unico (`#f5f5f7`) sin variante oscura, y distinto de `manifest.theme_color` (`#0071e3`). La barra del navegador queda clara con la app en oscuro. | `index.html:6`, `dashboard.html:6` (y resto), `manifest.json:9` | Chrome, Samsung, Edge, Safari 15+ | MEASURED |
| X-04 | Icono maskable = copia del icono "any" 512 sin zona segura. Android lo recorta en un adaptive icon y puede cortar el motivo. No hay `id`, ni `screenshots`. | `manifest.json:24-29` | Chrome/Samsung/Edge Android | MEASURED (reutiliza `icon-512.png`); recorte ASSUMED |
| X-05 | Teclado virtual: no hay `visualViewport` ni `interactive-widget`. En iOS el teclado no redimensiona el layout viewport: los elementos `position: fixed` (snackbar `trip-edit.css:80`, `main.css:644,2030`) y el modal quedan tapados. En Android Chrome 108+ el comportamiento por defecto es `resizes-visual` (parecido a iOS). MOBILE-COVERAGE solo lo prueba con un viewport encogido (Chromium) y lo marca R. | `trip-edit.css:80-84`, `main.css:644`, `main.css:2030` | Safari iOS (todas), Chrome Android | MEASURED (0 usos); efecto ASSUMED; doc: MOBILE-COVERAGE.md "Virtual keyboard overlap" |
| X-06 | `100vh` residual en alturas que dominan la pantalla: mapa del editor en apaisado (`calc(100vh - 64px)`), panel sticky (`max-height: calc(100vh - 24px)`), `body{min-height:100vh}` (la mejora dvh existe solo en `@supports` de `main.css:2544`, ok). Con la barra de URL contraida el mapa/panel quedan mas largos que lo visible. | `trip-edit.css:156,203,206,479`; `main.css:352,662` (tiene fallback dvh), `searchBarStyles.ts:165` (`70vh`) | Safari iOS, Chrome Android | MEASURED |
| X-07 | Silent SSO por iframe: en Safari/iOS y WebViews bloqueados los iframes de terceros no ven la cookie de Keycloak. Si Keycloak y el frontend NO comparten sitio (fallback GitHub Pages), `check-sso` nunca devuelve sesion y el usuario cae siempre en "Sign in" tras 4 s (`AUTH_INIT_TIMEOUT_MS`). El repo ya lo mitiga bien: `silentCheckSsoFallback:false`, sin `checkLoginIframe`, timeout acotado. **El camino selfhost mismo sitio (`/auth`, `FRONTEND-SAME-ORIGIN.md`) es la solucion real**: el iframe es first-party. | `src/auth/keycloak.ts:48-52,596-609`, `public/silent-check-sso.html` | iOS (todas), WV-iOS, FFA parcial | MEASURED (config); comportamiento ITP: SOURCED parcial (4.3) / ASSUMED |
| X-08 | WebViews/in-app browsers sin deteccion: SW no disponible o efimero, almacenamiento aislado de Safari, passkeys frecuentemente inoperantes (`PublicKeyCredential` existe pero la ceremonia falla), y OAuth/login suele ser mala experiencia. `dashboard.ts:631` y `passkeyCampaign.ts:25` solo comprueban `typeof PublicKeyCredential`. No hay aviso "abrir en el navegador". | `src/pages/dashboard.ts:631`, `src/modules/passkeyCampaign.ts:25`, `src/main.ts:86` | WV-iOS, WV-And | MEASURED (ausencia de deteccion); fallos de passkey en WebView ASSUMED |

### P2

| ID | Hallazgo | Archivo:linea | Detalle |
|---|---|---|---|
| X-09 | Sin `overscroll-behavior`. En Android Chrome el pull-to-refresh y el scroll encadenado se disparan dentro de modales con scroll (`.modal` `overflow-y:auto`, panel `te-preview`) y pueden recargar el editor con cambios sin guardar. `beforeunload` no es fiable en moviles. | `main.css:655-665`, `trip-edit.css:200-206`, `trip-edit/app.ts:451` | Anadir `overscroll-behavior: contain` a modales/paneles; evaluar `none` en el body del editor. MEASURED (0 usos); efecto ASSUMED |
| X-10 | 41 reglas `:hover` sin `@media (hover: hover)`. En iOS el hover queda "pegado" tras un toque. La cobertura previa asegura que no hay revelado solo-hover; queda el estado visual pegado. | `main.css` (24), `trip-edit.css` (5), `trip-edit-activity.css` (4), `trip-view.css` (3), `ai-planner.css` (3), `account.css` (1) | MEASURED (conteo); efecto ASSUMED |
| X-11 | Sin `-webkit-text-size-adjust: 100%`. iOS puede inflar texto en apaisado. Sin `-webkit-tap-highlight-color`. | `main.css:343` (zona `html/body`) | MEASURED (0 usos) |
| X-12 | Sin persistencia solicitada: `navigator.storage.persist()` no se llama; el estado local (cache de viajes en IndexedDB `tripCache.ts:129`, cola offline) esta sujeto a la limpieza de 7 dias en Safari fuera de PWA instalada. | `src/modules/tripCache.ts:129`, `src/main.ts` | Pedir `persist()` tras accion del usuario (Chrome/Firefox lo conceden por heuristica; Safari >=17 lo soporta en parte, ASSUMED). Y nunca tratar el cache local como fuente de verdad (ya lo es el servidor). |
| X-13 | SW: navegaciones network-first sin timeout. En red mala (tunel, tren, roaming: caso real del viaje a Japon) la pagina espera al fallo de red antes de servir cache. Los activos hasheados son cache-first (bien). | `public/sw.js:112-128` | Anadir `Promise.race` con timeout ~3-4 s o `navigationPreload`. Pruebas: throttling en Playwright. ASSUMED |
| X-14 | `type=date` sin tratamiento iOS: el control Safari tiene altura/alineacion propia y `-webkit-appearance` distinto; el repo ya usa 16px y 44px bajo `pointer:coarse`. Verificar en dispositivo que la altura coincide con los inputs de texto. | `dashboard.html:158,163`; `dashboard.css`, `main.css` touch block | R |
| X-15 | Modales hechos a mano sin `<dialog>`: cobertura a11y ya decente (`inert`, `aria-modal`, foco). `<dialog>` daria Escape/foco/capa superior nativos y evitaria problemas de `z-index` con barras de iOS. Cambio de riesgo medio; no urgente. | `modalFocus.ts`, `deleteTripDialog.ts:84`, `passwordChangeDialog.ts:105`, `passkeyCampaign.ts:215` | ASSUMED |
| X-16 | Portapapeles: usa `navigator.clipboard.writeText` con respaldo `execCommand('copy')` en el editor (`trip-edit/app.ts:550,561`) pero `tripDetail.ts:1115,1149` y `aiPlannerTech.ts:45` tienen respaldo distinto. En WebViews sin gesto de usuario `clipboard` falla. Faltan `navigator.share` (hoja nativa en iOS/Android) para "compartir viaje". | `tripDetail.ts:1115,1149`, `trip-edit/app.ts:550-561`, `aiPlannerTech.ts:45` | Unificar en un helper y anadir Web Share con feature detect. |
| X-17 | Fuentes de 11-15 px en elementos no editables (`ai-planner.css:161,269`; `trip-edit-share.css:4,6,22`): correcto para iOS (solo importan inputs), pero el texto de 11 px esta bajo el minimo legible; con "texto grande" de iOS/Android hay que verificar. MOBILE-COVERAGE ya prueba 150 %. | `ai-planner.css:161` | Baja prioridad. |
| X-18 | No existen `viewport` con `interactive-widget`; en Chrome 108+ el comportamiento por defecto cambio a `resizes-visual`. Si el diseno asume que el teclado encoge el layout, hay que declararlo o usar `visualViewport` (ver X-05). | `*.html:5` | ASSUMED |
| X-19 | `bfcache`: `pageshow` ya se gestiona. Verificar que ninguna pagina envia `Cache-Control: no-store` (bloquea bfcache en Chrome/Safari). Caddy envia `no-cache` en HTML (`frontend-selfhost.caddy:43,62`), compatible con bfcache. | `deploy/selfhost/caddy/frontend-selfhost.caddy:43,62` | MEASURED (config); efecto ASSUMED |

Puntos que SI estan bien (no tocar): `100dvh` con fallback en `.modal` (`main.css:662-663`) y landing; `env(safe-area-inset-bottom)` en snackbar/hoja; `(pointer: coarse)` para 44 px y 16 px; `:has`/container queries solo como mejora o con degradacion aceptable; view transitions con guard y `prefers-reduced-motion`; feature detect de signal/conditional/immediate mediation en el tema Keycloak; SW que no cachea tiles ni `/api` `/auth` (`sw.js:28-47`); orientacion no bloqueada.

---

## 4. Estrategia de mejora progresiva y respaldos

### 4.1 Principio
Nucleo (contenido, navegacion, mapa, login por redireccion) funciona en el **suelo** (iOS 16 / Chrome 100 / Firefox 115 / Samsung 20). Todo lo posterior es capa opcional detras de `@supports`, `CSS.supports` o `typeof`/`in`.

### 4.2 Tabla de respaldos

| Capacidad | Si existe | Si no existe |
|---|---|---|
| Altura de pantalla | `100dvh` / `svh` en `@supports` | `100vh` (hoy ya asi). Para teclado: `visualViewport` + variable CSS `--jp-kb-inset`. |
| Tema | `color-scheme` + `<meta name=color-scheme>`; `light-dark()` solo con `@supports (color: light-dark(#000,#fff))` | Variables por `data-theme` (hoy). Mantener: iOS 16 no tiene `light-dark()`. |
| Modal | `<dialog>`/`showModal` | div + `inert` actual |
| Transiciones | `startViewTransition` + `@view-transition` | Sin transicion (hoy) |
| Login | Passkey + conditional UI | Contrasena; mostrar "abrir en el navegador" en WebViews |
| SSO silencioso | Iframe mismo sitio (selfhost) | Estado anonimo + boton "Sign in"; ya hecho |
| Compartir | `navigator.share` | Copiar enlace (clipboard, luego `execCommand`) |
| Instalar | `beforeinstallprompt` (Chromium) | iOS: instruccion "Compartir > Anadir a pantalla de inicio" en un banner con deteccion de iOS y no-standalone |
| Vibracion/Wake Lock/Badge | solo con detect | Ignorar silenciosamente; no depender |
| Prefetch | Speculation Rules solo Chromium, y nunca sobre rutas con efectos secundarios | Nada |
| Teclado | `interactive-widget=resizes-content` en Chromium | iOS: `visualViewport` |
| Persistencia | `navigator.storage.persist()` | Servidor como fuente de verdad (ya) |

### 4.3 ITP, almacenamiento y SSO (resumen para decidir)
- SOURCED (parcial, fuentes de 2020-2022, sin pagina oficial actual): el limite de 7 dias a almacenamiento escribible por script aplica en Safari; las web apps anadidas a pantalla de inicio llevan su propio contador de dias de uso y WebKit dice no pretender borrar datos de first-party en ellas, pero hay un bug (WebKit 211775, 237350) donde cookies escritas por JS expiran por tiempo. https://bugs.webkit.org/show_bug.cgi?id=211775 (visto 2026-11-07). No se encontro una politica actual; tratar la persistencia en Safari como no garantizada. **No se hizo una medicion en dispositivo.**
- ASSUMED: Safari bloquea cookies de terceros por completo; el iframe de `silent-check-sso.html` solo funciona si el IdP es del mismo sitio registrable que la app. Es el motivo para mantener el modo selfhost mismo-sitio como principal y GitHub Pages solo como respaldo sin SSO silencioso.
- Recomendacion: no depender de almacenamiento local para nada irrecuperable; refresh y sesion por servidor.

---

## 5. Politica de browserslist recomendada

Dos niveles (declarar, y fallar en CI si el build los viola):

```
# frontend/package.json  ->  "browserslist"
[
  "iOS >= 16",
  "Safari >= 16",
  "Chrome >= 100",
  "ChromeAndroid >= 100",
  "Edge >= 100",
  "Firefox >= 115",
  "FirefoxAndroid >= 115",
  "Samsung >= 20",
  "not dead"
]
```

- Justificacion: iOS 16 (parque instalado y minimo para container queries / nesting basico); Samsung 20 = Chromium 106; Firefox 115 = ESR. Medido: el dist ya cumple Safari 15/16 y Firefox 115; Chrome 87 y Safari 14 fallan por TLA, asi que ese piso explicito no reduce nada.
- `build.target`: sustituir `'esnext'` por `['es2022', 'safari16', 'chrome100', 'firefox115', 'edge100']` (esbuild reconoce estos nombres; no hay `samsung`). Con ello esbuild **baja** cualquier sintaxis nueva (p. ej. si entrara `using` o regex `v`) y, importante, tambien **baja el CSS** (nesting, `color-mix` se deja pero `inset`, etc.). Dato a medir al aplicar: tamano de bundle (hay presupuesto `build/bundle-budget.json`) y que el TLA siga aceptado (`safari16` lo acepta, MEASURED).
- `build.cssTarget` explicito igual que arriba (evita que Vite use el de esnext para CSS).
- Autoprefixer: **no anadir** salvo que se demuestre un faltante; el suelo ya soporta los prefijos sin prefijar. Anadir a mano `-webkit-text-size-adjust` y `-webkit-backdrop-filter` si se usa.
- Polyfills: ninguno ahora. Regla: no usar APIs de JS posteriores a Safari 16.4 / Chrome 100 sin guard (`toSorted`, `findLast`, `Promise.withResolvers`, `Array.fromAsync`, `Object.groupBy`, `Set` methods, `Intl.DurationFormat`). Hacerlo cumplir con un test que ejecute `esbuild --target=safari16` sobre el dist (MEASURED viable: ya lo hicimos a mano en 61 ficheros) y `eslint-plugin-compat` o `es-check es2022` si se prefiere.
- Revision anual: subir el piso cuando iOS N-3 caiga bajo ~5 % del trafico real (medir con el propio analytics o `clientErrors`), no por calendario.

---

## 6. Plan de pruebas

### 6.1 Automatizar (CI, sin dispositivo)
| Que | Como | Estado |
|---|---|---|
| Layout/tacto en iPhone y Pixel | Proyectos `mobile`, `mobile-android` (Chromium) | Existe |
| Layout/tacto en WebKit real | `mobile-webkit`, `webkit` en job `e2e-webkit` | Existe en CI; **no ejecutable en este sandbox** (faltan libs) |
| Firefox mobile (Gecko) | Anadir proyecto `firefox` con `isMobile`/viewport movil y `hasTouch` (Gecko no soporta `isMobile`; solo viewport + UA) para los `mobile-layout`/`mobile-touch` | Falta; el `firefox` actual es desktop |
| Contratos sin API | Test que lea `dist` y compruebe: ningun `.toSorted/.findLast/withResolvers`; `esbuild --target=safari16` sin errores; `viewport-fit`, `color-scheme`, `theme-color` x2 y `apple-*` presentes en los 17 HTML | Falta |
| Deteccion de funciones por **inyeccion**, no por motor | En Chromium, borrar `navigator.vibrate/share/wakeLock/PublicKeyCredential` y `Navigation` con `addInitScript` y comprobar que la app no lanza errores; repetir con `PublicKeyCredential` presente pero con `get()` que rechaza `NotAllowedError` (simula WebView) | Falta |
| Simular UA de in-app (Instagram `Instagram`, Facebook `FBAN/FBAV`, `GSA`, WhatsApp) | `userAgent` en contexto + comprobar banner "abrir en navegador" | Falta (depende de X-08) |
| Teclado: viewport encogido + `visualViewport` simulado | Ya existe parcialmente (`mobile-touch`); ampliar cuando exista `--jp-kb-inset` | Parcial |
| Red: SW con timeout | Playwright `context.setOffline` + `route` con delay | Falta (X-13) |
| `prefers-color-scheme`, `reduced-motion`, `forced-colors` | `colorScheme`, `reducedMotion`, `forcedColors` en contexto | Parcial |

### 6.2 Nube de dispositivos (BrowserStack/Sauce/LambdaTest o equivalente)
Ejecutar un smoke reducido (landing, login-redirect, dashboard, editor, mapa) en: iPhone 12 / iOS 16, iPhone 14 / iOS 17, iPhone 16 / iOS 18, iPhone 17 / iOS 26, Pixel 8 / Chrome, Galaxy S23 / Samsung Internet, Firefox Android, Edge Android. Es la unica via a Safari iOS real con URL bar, teclado y safe areas.

### 6.3 Manual en dispositivo (no automatizable)
1. iOS standalone: barra de estado, indicador de inicio, rotacion, reapertura tras >7 dias sin uso (sesion y cache), icono (X-04).
2. Teclado iOS y Android sobre editor y formularios; snackbar y modal.
3. Passkeys reales (creacion y login) en Safari, Chrome, Samsung, Firefox Android; conditional UI; borrado de passkey y signal API en Chrome.
4. OTP por SMS/e-mail: autofill de la barra del teclado iOS; Android.
5. SSO silencioso en selfhost mismo-sitio vs GitHub Pages en Safari.
6. WebViews: abrir un enlace al sitio desde Instagram, Facebook, WhatsApp, Gmail (iOS y Android): login, SW, almacenamiento.
7. Mapa: swipe de un dedo desplaza la pagina; dos dedos mueven; long-press en marcadores; pull-to-refresh Android.
8. Samsung Internet con "modo oscuro" forzado activado; Samsung "ajustes de lectura".
9. Texto grande del sistema (iOS "Mas grande", Android 130 %).

---

## 7. Paquetes de trabajo (ejecutables en paralelo, sin colision de ficheros)

Cada paquete posee un conjunto de ficheros **exclusivo**. Ningun fichero aparece en dos paquetes. Los `*.html` solo los toca WP2. Los `*.css` solo WP3. Tests nuevos llevan nombre propio por paquete.

Convencion: esfuerzo S (<0,5 d), M (0,5-2 d), L (>2 d).

### WP1 - Politica de build y browserslist
- Ficheros: `frontend/vite.config.ts`, `frontend/package.json`, **nuevo** `frontend/tests/build-target.test.ts` (o `frontend/scripts/check-browser-floor.ts`).
- Tareas: declarar `browserslist` (seccion 5); `build.target` y `build.cssTarget` explicitos; test que ejecute `esbuild --target=safari16` sobre `dist/assets/*.js` y `*.css` y falle si hay errores; lista negra de APIs post-Safari 16 en el dist.
- Esfuerzo: S. Riesgo: bajo; vigilar presupuesto de bundle (`build/bundle-budget.json`: no se toca, solo se mide).
- Aceptacion: `npm run build` OK; test falla si se introduce `toSorted` o sintaxis > safari16 en una rama de prueba; tamano de bundle dentro de presupuesto; el piso queda documentado en `docs/design/MOBILE-COVERAGE.md` por WP8, no aqui.

### WP2 - Cabecera HTML, manifest e iconos (PWA)
- Ficheros: los 17 `frontend/*.html`, `frontend/public/manifest.json`, `frontend/public/icons/*` (nuevo `icon-maskable-512.png`), **nuevo** `frontend/tests/head-contract.test.ts`.
- Tareas: `viewport-fit=cover` (solo si WP3 anade el relleno de safe area; ver dependencia), `<meta name=color-scheme content="light dark">`, dos `theme-color` con `media`, `apple-mobile-web-app-capable`/`mobile-web-app-capable`, `apple-mobile-web-app-title`, `apple-mobile-web-app-status-bar-style`, icono maskable propio con zona segura, `id` y `screenshots` en el manifest, alinear `theme_color`/`background_color`.
- Esfuerzo: M. Riesgo: medio; `viewport-fit=cover` cambia el layout en iPhone con notch (contenido bajo la barra) si el CSS no compensa. **Dependencia**: coordinar con WP3 (mismo release); si no, omitir `viewport-fit=cover` y dejar la decision registrada.
- Aceptacion: test contractual pasa en los 17 HTML; Lighthouse PWA installable; en iOS real el icono y la barra se ven bien (manual 6.3-1); `mobile-layout` sigue verde.

### WP3 - CSS: viewport, color-scheme, overscroll, hover, text-size-adjust
- Ficheros: `frontend/src/styles/main.css`, `trip-edit.css`, `trip-edit-activity.css`, `trip-view.css`, `ai-planner.css`, `account.css`, `frontend/src/components/searchBarStyles.ts`; **nuevo** `frontend/tests/css-compat-contract.test.ts`.
- Tareas: `color-scheme: light` / `dark` en `:root` y `[data-theme=dark]` (X-01); `vh` -> `dvh` con fallback `vh` previo (X-06); `overscroll-behavior: contain` en modales y paneles (X-09); `@media (hover: hover)` alrededor de los `:hover` visuales (X-10); `-webkit-text-size-adjust: 100%` (X-11); relleno `env(safe-area-inset-*)` en cabeceras fijas si WP2 activa `cover`; variable `--jp-kb-inset` y uso en snackbar (X-05) alimentada por WP5.
- Esfuerzo: M. Riesgo: medio-bajo; tests de layout existentes cubren regresiones; los guardas de esquinas cuadradas (`ui-square-corners.test.ts`) deben seguir verdes.
- Aceptacion: contrato CSS (cada `100vh` tiene `dvh` declarado despues); `mobile-layout` y `mobile-touch` verdes en `mobile`, `mobile-android` y `mobile-webkit` (CI); capturas de oscuro con controles nativos oscuros.

### WP4 - Service Worker, almacenamiento persistente y arranque
- Ficheros: `frontend/public/sw.js`, `frontend/src/main.ts`, **nuevo** `frontend/src/modules/storagePersist.ts`, `frontend/tests/storage-persist.test.ts`.
- Tareas: navegaciones con tope de espera antes de caer a cache (X-13); `navigator.storage.persist()` tras interaccion y con guard (X-12); registro del SW resiliente a WebViews (ya hay catch; anadir estado visible en `console`/`clientErrors` sin ruido); prueba de limpieza de caches antiguas.
- Esfuerzo: M. Riesgo: medio (el SW es critico; una regresion deja usuarios sin app). Mitigacion: probar offline en Playwright; no cambiar `CACHE_PREFIX` ni `CORE_ASSETS`.
- Aceptacion: `mobile-platform.spec.ts` (offline sirve `tokyo.html`) verde; nuevo test con `route` lento sirve cache en <= tope; `persist()` nunca bloquea el arranque.

### WP5 - JS: teclado, compartir, portapapeles, deteccion de WebView
- Ficheros: **nuevos** `frontend/src/modules/viewportKeyboard.ts`, `frontend/src/modules/inAppBrowser.ts`, `frontend/src/modules/share.ts`; editar `frontend/src/pages/tripDetail.ts`, `frontend/src/pages/trip-edit/app.ts`, `frontend/src/pages/aiPlannerTech.ts`, `frontend/src/pages/dashboard.ts`, `frontend/src/modules/passkeyCampaign.ts`; i18n: **nuevas claves** en `frontend/src/i18n/catalog/en/*.ts` y `es/*.ts` solo en un fichero nuevo `inapp.ts` por idioma (evita tocar catalogos compartidos); tests `frontend/tests/in-app-browser.test.ts`, `share.test.ts`.
- Tareas: `visualViewport` -> `--jp-kb-inset` (X-05; coordinar nombre con WP3); `navigator.share` con respaldo clipboard/execCommand unificado (X-16); deteccion por UA de WebViews (Instagram, FBAN/FBAV, Line, GSA, Gmail, WhatsApp; `wv` en Android) y banner "Abrir en el navegador" ademas de ocultar la invitacion a passkey si la ceremonia no es fiable (X-08); sin emojis (regla del repo), iconos SVG.
- Esfuerzo: M-L. Riesgo: medio (falsos positivos de UA: ofrecer, nunca bloquear). Estos ficheros no se solapan con WP1-4, WP6-8.
- Aceptacion: tests unitarios con UA de cada app; `addInitScript` sin `share/vibrate/wakeLock` no lanza errores; `ui-no-emoji.test.ts` y `ui-square-corners.test.ts` verdes; sin regresion en `passkeyCampaign.test.ts`.

### WP6 - Pruebas E2E cross-browser
- Ficheros: `tests/playwright.config.ts`, **nuevos** `tests/e2e/mobile-compat.spec.ts`, `tests/e2e/fixtures/compat.ts`; `docs` no.
- Tareas: proyecto `firefox-mobile` (viewport + UA movil + touch); specs de ausencia de APIs por `addInitScript` y de UA in-app (6.1); documentar en un comentario del config que `mobile` (Chromium con UA iPhone) **no** detecta ausencias de API (MEASURED en 0); `colorScheme`/`forcedColors`.
- Esfuerzo: M. Riesgo: bajo; sin tocar codigo de la app.
- Aceptacion: specs verdes en chromium, mobile-android y firefox-mobile; `mobile-webkit` incluye los nuevos specs si el job CI lo ejecuta; ejecutado el job `e2e-webkit` una vez y registrado el resultado.

### WP7 - Tema Keycloak (login) movil
- Ficheros: `keycloak/themes/japan-trip/login/resources/css/login.css`, `.../js/passkey-first.js`, `.../js/passkey-signal.js`, `.../js/passkey-device.js`, plantillas `login.ftl`, `passkeys.ftl`, `webauthn-*.ftl`; **nuevo** test bajo `frontend/tests/` con prefijo `idp-` (p.ej. `idp-theme-compat.test.ts`).
- Tareas: auditar el login en iOS 16/17 (nesting no usado; `:has` en `login.css:377-397` es seguro desde iOS 15.4); `100dvh` ya esta; `viewport-fit` y `theme-color` para las plantillas; en WebViews, ocultar la oferta de passkey si falla `get()` con `NotAllowedError` inmediato; comprobar `isConditionalMediationAvailable` en Firefox Android; `color-scheme` ya esta (`login.css:97`).
- Esfuerzo: M. Riesgo: medio-alto (login real; el equipo ya marco "Keycloak login/register screens: gap (other agent)" en MOBILE-COVERAGE). Pruebas: `idp-theme-mobile.spec.ts` existentes; los `live` requieren Keycloak real.
- Aceptacion: specs `idp-theme-mobile*` verdes; prueba manual 6.3-3 y 6.3-5 documentada; ningun cambio de textos sin i18n del tema.

### WP8 - Documentacion y control de piso
- Ficheros: `docs/design/MOBILE-COVERAGE.md`, **nuevo** `docs/design/BROWSER-SUPPORT.md`, `frontend/scripts/` (nuevo script de reporte).
- Tareas: registrar el piso (seccion 5), la matriz (resumida), la politica de "mejora progresiva" y la tabla de respaldos; marcar las filas de MOBILE-COVERAGE que dependen de dispositivo real; calendario de revision anual; actualizar la nota "WebKit has not been run for this batch" con el estado del job `e2e-webkit`.
- Esfuerzo: S. Riesgo: bajo. Dependencia: ejecutar al final, cuando WP1-7 cierren.
- Aceptacion: revisor puede responder "que navegadores soportamos y por que" solo con `BROWSER-SUPPORT.md`; los enlaces a ficheros del repo existen.

### Orden sugerido y dependencias
1. En paralelo: WP1, WP3, WP4, WP5, WP6, WP7 (sin ficheros en comun).
2. WP2 en paralelo con los anteriores, pero con acuerdo previo con WP3 sobre `viewport-fit=cover` y el nombre de `--jp-kb-inset` (WP3 + WP5).
3. WP8 al final.

Colisiones comprobadas: `*.html` solo WP2; `*.css` y `searchBarStyles.ts` solo WP3; `main.ts` y `sw.js` solo WP4; `tripDetail.ts`, `trip-edit/app.ts`, `aiPlannerTech.ts`, `dashboard.ts`, `passkeyCampaign.ts` solo WP5; `playwright.config.ts` solo WP6; `keycloak/themes/**` solo WP7; `docs/**` solo WP8; `vite.config.ts` y `package.json` solo WP1.

---

## 8. Limites de este informe
- Matriz: la mayoria de celdas es ASSUMED. Las cifras de versiones minimas (Firefox Android, Samsung, Safari 26.x para `field-sizing`, Navigation API y Signal API) deben contrastarse con caniuse/MDN antes de fijar decisiones.
- No se midio ITP, eviction, passkeys ni teclado en dispositivo real.
- No se encontro el origen en `src/` del top-level await que aparece en 12 chunks del dist (no se investigo; no cambia la conclusion del piso Safari 15).
- Fuentes consultadas (2026-11-07): https://webkit.org/blog/17862/webkit-features-for-safari-26-4/ ; https://webkit.org/blog/17938/webkit-features-for-safari-26-5/ ; https://caniuse.com/wf-speculation-rules ; https://bugs.webkit.org/show_bug.cgi?id=211775 ; https://searchengineland.com/what-safaris-7-day-cap-on-script-writeable-storage-means-for-pwa-developers-332519 .
