# 01 - Frameworks y plataforma para la fase de modernizacion mobile

Estado: investigacion para decision del dueno. Ningun cambio de codigo, dependencia o build sale de este documento. Fecha: 2026-11-07. Base: `main` en `b8e4f4e`.

Etiquetas (cada afirmacion lleva una):

* MEASURED: producido por un comando ejecutado en este entorno (se indica el comando).
* SOURCED: tomado de una pagina enlazada (link + fecha de acceso 2026-11-07).
* ASSUMED: estimacion o inferencia mia, no comprobada.

Alcance: no repite `docs/design/QWIK-EVALUATION.md` (2026-10-23); solo lo actualiza en la seccion 4.

---

## 1. Resumen ejecutivo y veredicto por opcion

Conclusion corta: **mantener vanilla TypeScript + Web Components + Leaflet, y gastar el esfuerzo en mejoras de plataforma** (View Transitions MPA que ya existe, Speculation Rules, Vite 8, CSS propio con tokens, afinado tactil de Leaflet). Ningun framework se paga a si mismo en este repo: el peso up-front por pagina ya es 49-69 KB gzip, el codigo es 38.7 k lineas de TS sin JSX, hay 5996 tests Vitest y 119 specs Playwright, y hay un solo desarrollador.

| Opcion | Veredicto | Razon en una linea |
|---|---|---|
| Mantener vanilla + plataforma | GO | Cero migracion, cumple todas las reglas duras, el cuello de botella real es red/Keycloak, no JS. |
| Vite 5 -> 8 | GO (condicionado) | Build 5x mas rapido y sin deuda; el unico cambio obligatorio es `manualChunks`; +4.7 % de gzip a vigilar. |
| Node 22 -> 24 en CI | GO (bajo riesgo) | Vitest 5 pide Node 22.12+/24; hoy CI usa 22. |
| TypeScript 7 (nativo) | NO-GO por ahora | Recien publicado (7.0.2, 2026-11-07); no probado aqui. Reevaluar en 4-6 semanas. |
| Vitest 2 -> 5 | GO tras Vite 8 | Vitest 5 exige Vite >=6.4; hoy corre sobre Vite 8 con vitest 2 (ver 3.2). |
| View Transitions cross-document | GO (ya implementado) | `@view-transition { navigation: auto }` ya esta en `main.css:2121`; falta endurecerlo. |
| Speculation Rules | GO (mejora progresiva) | Chromium-only en la practica; ignorado donde no existe; coste ~0 bytes de JS. |
| Navigation API | NO-GO ahora | Util solo con router SPA (opcion B del doc de sesion); no hay router. |
| Web Components nativos | GO (ya en uso) | Navbar y SearchBar ya lo son; no hace falta Lit para 2 componentes. |
| Lit 3 | NO-GO (reserva) | 5.8 KB gzip medido, razonable, pero no resuelve ningun problema actual. Candidato si los componentes pasan de ~6. |
| Preact (+signals) | NO-GO | 4.6 / 8.1 KB gzip, pero obliga a JSX/reescritura de 11 paginas y de sus tests DOM. |
| Svelte 5 | NO-GO | 15.2 KB gzip de runtime medido; compilador propio fuera de las guardas de CSS/emoji. |
| SolidJS | NO-GO | 4.3 KB gzip, el mejor numero, pero ecosistema pequeno y reescritura total. |
| Astro (islas) | NO-GO | La web ya es MPA estatica; Astro no cambia el modelo y reescribe plugins CSP/SW. |
| Qwik | NO-GO (se mantiene) | v2 sigue en RC (rc.4); ver seccion 4. |
| htmx / Alpine | NO-GO | 16.8 / 19.9 KB gzip, mas pesados que Preact y no encajan con CSP sin `unsafe-eval`/atributos inline (Alpine). |
| Leaflet 1.9.4 -> MapLibre GL | NO-GO | 287 KB gzip medido (JS) + 10 KB CSS vs 42 KB; vector tiles OSM no aplican keyless. |
| Leaflet 2.0 | ESPERAR | Solo beta (2.0.0-beta.2, 2026-11-06); plugins sin migrar. |
| UI kits (Tailwind, Pico, Open Props) | NO-GO | Chocan con `--jp-radius:0` y el presupuesto; el sistema de tokens propio ya existe. |

---

## 2. Linea base medida del repo

* Entradas: 16 HTML en `dist/` (`ls frontend/dist/*.html`; el doc de Qwik decia 14, se anadieron `privacy` y `account-deleted`). MEASURED.
* Build real: `npm ci` + `CSP_ALLOW_MISSING_ORIGINS=true npm run build --workspace=frontend` -> Vite 5.4, "built in 2.86s", 61 chunks JS, total JS gzip (concatenado, `cat assets/*.js | gzip -9`) 313 618 B. MEASURED. El presupuesto declara `totalJs` 337 000 (`frontend/build/bundle-budget.json`). MEASURED.
* Gzip -9 de JS + CSS enlazados por pagina (script, modulepreload y stylesheet de cada HTML). MEASURED, script de shell sobre `frontend/dist/*.html`:

| Pagina | Gzip B |
|---|---|
| ciudades (tokyo, kyoto, osaka, ...) | 58 608 |
| index | 59 612 |
| privacy | 53 584 |
| account-deleted | 50 625 |
| recover | 55 391 |
| profile | 58 829 |
| dashboard | 80 373 |
| trip | 152 488 |
| trip-edit | 160 837 |

  Estas cifras suman JS+CSS; el presupuesto separa JS y CSS (p. ej. index JS 52 100 + CSS 8 800).
* Chunks mas grandes (gzip): leaflet 43 014, trip-edit 42 278, aiPlanner 41 017 (lazy), Navbar 36 690 (contiene keycloak-js), trip 15 636, declutter 12 331. MEASURED.
* Codigo: 38 716 lineas de TS en `frontend/src`, 5 731 de CSS en `src/styles`, 2 Web Components (`Navbar`, `SearchBar`), sin JSX. MEASURED (`wc -l`, `grep -c customElements.define`).
* Tests: Vitest 195 archivos, 5 996 tests, todos pasan, 55 s. 119 specs Playwright en `tests/e2e`. MEASURED (`npx vitest run`, `ls tests/e2e/*.spec.ts | wc -l`). Esto reemplaza las cifras de octubre del doc de Qwik (122 / 2 782 / 100).
* CSP: meta por pagina via `build/cspPlugin.ts`, `script-src 'self'` + hashes sha256, sin `unsafe-inline` en scripts; `worker-src 'self'`. MEASURED (`grep` en `cspPlugin.ts`).
* View Transitions MPA ya activas: `@view-transition { navigation: auto; }` en `frontend/src/styles/main.css:2121` con duraciones por token; `modules/motion.ts` usa `startViewTransition` para el dialogo de IA. MEASURED (`grep`).
* Node: CI usa 22 (`node-version: '22'` en `ci.yml`, `security.yml`, `keycloak-flow.yml`); `engines` de frontend `>=20.0.0`; local Node 22.23.4. MEASURED.
* No hay Speculation Rules ni Navigation API en el codigo. MEASURED (`grep` sin resultados).

Lectura (ASSUMED): el dolor mobile restante es latencia de sesion Keycloak por documento (ya tratada por HOST-FE-01, `FRONTEND-SAME-ORIGIN.md`) y coste de red de Leaflet/tiles, no el coste de ejecutar JS del framework. Un framework no ataca ninguno de los dos.

---

## 3. Evaluacion por opcion

### 3.1 Frameworks de UI (medidos en aislamiento)

Metodo: paquete instalado en un directorio temporal, un "hello" minimo empaquetado con esbuild `--minify --format=esm`, gzip -9. MEASURED. Es el suelo del runtime, no el coste de una app real (esta crece con componentes y plantillas).

| Libreria | Version npm (2026-11-07) | Runtime min. gzip | Notas |
|---|---|---|---|
| Preact core | 11.2.0 (MEASURED `npm view`) | 4 635 B | JSX/h; compat React opcional |
| Preact + signals | 11.2.0 + 2.11.4 | 8 108 B | |
| Lit (LitElement) | 3.3.3 | 5 822 B | Web Components; sin build especial |
| SolidJS | 1.9.18 | 4 322 B | compilador JSX propio |
| Svelte 5 (mount client) | 5.57.3 | 15 164 B | compilador propio; el runtime crece con features |
| htmx | 2.0.11 | 16 838 B (min.js) | pensado para HTML del servidor |
| Alpine | 3.17.5 | 19 911 B (cdn.min.js) | evalua expresiones: ver CSP |
| Astro | 7.4.7 | n/a (build tool) | |
| Qwik v1 / v2 | 1.20.3 / 2.0.0-rc.4 | no medido | ver seccion 4 |

Criterios comunes (todos aplican a Preact, Solid, Svelte, Astro, Qwik):

1. **Reescritura sin ganancia medible.** 11 modulos de pagina (`src/pages`) y 2 componentes se reescribirian a JSX/plantillas. Hoy el JS up-front es 49-69 KB gzip en 7 de las 9 familias de pagina; el framework anade 4-15 KB y el ahorro de "menos codigo manual" no esta medido. ASSUMED.
2. **Tests acoplados al DOM vanilla.** 5 996 tests Vitest, muchos importan modulos de pagina y comprueban DOM; 119 specs e2e. Una migracion los toca en bloque. MEASURED (conteo) + ASSUMED (alcance).
3. **Guardas de reglas duras.** `ui-square-corners` y `ui-no-emoji` escanean fuentes y CSS (CLAUDE.md). Plantillas `.tsx`/`.svelte` o estilos con scope necesitan revisar globs. ASSUMED.
4. **Bundle budget con ceilings al 1-2 %.** `bundle-budget.json` sube techos por feature con justificacion; anadir un runtime de 5-15 KB a todas las paginas rompe 8 techos a la vez. MEASURED (contenido del JSON).
5. **Un solo desarrollador.** Dos modelos mentales en paralelo (vanilla + framework) durante la migracion. ASSUMED.

Especificos:

* **Lit.** Unica opcion alineada con lo existente (Web Components). SOURCED en npm/lit; no hay problema de CSP (sin eval). Pero Navbar/SearchBar ya funcionan en vanilla; Lit solo reduciria boilerplate. Reserva: si aparecen mas de ~6 componentes con estado y estilos encapsulados. GO condicional futuro, NO-GO ahora.
* **Preact + signals.** El mejor "escape hatch" si algun dia el editor (`trip-edit`, 160 KB gzip la pagina) necesita estado reactivo; se puede adoptar por isla sin tocar el resto. No justifica migrar nada ahora. NO-GO ahora; candidato para una isla del editor.
* **Svelte 5 / Solid.** Compiladores propios, otro pipeline de transformacion. Solid tiene el menor runtime medido pero el menor ecosistema de apoyo; Svelte 15 KB es 3x Preact. NO-GO.
* **Astro 7.** La web ya es multi-pagina estatica; Astro aportaria islas y plantillas, pero hay que reimplementar `cspPlugin`, `swVersionPlugin`, `signupGatePlugin`, `basePath` y la inyeccion de hashes sobre el HTML que Astro genera. Astro 7 se apoya en Vite; version exacta de Vite requerida no verificada aqui (ASSUMED: Vite 7/8). NO-GO.
* **htmx.** Presupone HTML devuelto por servidor; aqui hay API JSON + SPA-ish por pagina y Keycloak en memoria. 16.8 KB y un cambio de arquitectura. NO-GO.
* **Alpine.** El build estandar evalua expresiones con `new Function`, lo que choca con un CSP sin `unsafe-eval`; existe un build CSP-safe pero es mas grande. SOURCED en la documentacion de Alpine (no reverificada hoy, ASSUMED). 19.9 KB medidos. NO-GO.

### 3.2 Vite 5 -> 8 y Node

* Estado: Vite 8 es estable y usa Rolldown como unico bundler; requiere Node 20.19+ o 22.12+. SOURCED: [Vite 8.0 is out](https://vite.dev/blog/announcing-vite8) (2026-11-07). Ultima version en npm: 8.3.6, publicada 2026-11-05. MEASURED (`npm view vite`).
* Migracion: la forma objeto de `output.manualChunks` ya no esta soportada; `build.minify: 'esbuild'` pasa a Oxc (la opcion antigua esta deprecada y exige `esbuild` como devDependency); los targets por defecto suben (Chrome 111, Safari 16.4). SOURCED: [Migration guide](https://vite.dev/guide/migration) (2026-11-07).
* **Prueba real en copia aislada** (scratchpad, NO en el repo): `vite@^8.3.6`, mismo `vite.config.ts` salvo `manualChunks` pasado a funcion. MEASURED.
  * Con el config actual el build FALLA: `TypeError: manualChunks is not a function`. Es el unico bloqueo encontrado en `vite.config.ts`.
  * Con la funcion, el build pasa en 506 ms (Vite 5: 2.86 s), 5.6x mas rapido.
  * Tamano por pagina (JS+CSS gzip, Vite 8 vs Vite 5): index 62 399 vs 59 612 (+4.7 %); tokyo 61 431 vs 58 608 (+4.8 %); dashboard 84 181 vs 80 373 (+4.7 %); trip 155 862 vs 152 488 (+2.2 %); trip-edit 164 553 vs 160 837 (+2.3 %); profile 61 734 vs 58 829 (+4.9 %). JS total concatenado 316 248 vs 313 618 (+0.8 %).
  * Interpretacion (ASSUMED): la diferencia viene de chunking/minificador (Oxc vs esbuild) y se puede recortar con `codeSplitting` y revisando `build.target`. Los techos de `bundle-budget.json` (1-2 % de margen) se romperian en varias paginas: habria que re-medir y subirlos con justificacion, o ajustar el bundler.
  * `tsc --noEmit` pasa sin errores en la copia. MEASURED.
  * Vitest 2.1.8 sobre Vite 8: 5 698 tests pasan, 24 fallan en 15 archivos; los fallos que inspeccione son todos `ENOENT` por archivos fuera de `frontend/` que mi copia parcial no incluia (`.github/workflows`, `keycloak/themes`, `terraform`, `tests/e2e`). Conclusion: sin evidencia de incompatibilidad Vite 8 + vitest 2; hay que repetirlo en el repo completo. MEASURED con salvedad.
  * Plugins propios (`cspPlugin`, `swVersionPlugin`, `signupGatePlugin`) compilaron y el build termino; no verifique el contenido del HTML generado (hashes CSP, `__BUILD_ASSETS__`). Debe verificarlo el paquete PW-2. ASSUMED OK.
* Vitest 5.1.0 acepta `vite ^6.4 || ^7 || ^8` y Node `^22.12 || ^24 || >=26`. MEASURED (`npm view vitest@5.1.0`). Por tanto Vitest 5 obliga a salir de Vite 5.
* TypeScript 7.0.2 existe (paquete `typescript`, publicado 2026-11-07). MEASURED (`npm view`). No lo he probado contra `strict`, `noUnusedLocals` ni los alias `@/`; reciente a horas de este informe. NO-GO hasta que haya al menos varias semanas de parches.
* Node: CI esta en 22; Vite 8 y Vitest 5 sirven con 22.12+. Subir `engines` de frontend de `>=20.0.0` a `^20.19 || >=22.12` es honesto con lo que ya exige Vite 7/8. MEASURED (CI) + SOURCED (blog Vite).
* Riesgo Keycloak/passkeys: nulo a nivel de codigo (keycloak-js 26.2.5 es JS puro; `src/auth` no depende del bundler). ASSUMED; se valida con e2e `idp-*` y `auth-*`.

Veredicto: **GO** a Vite 8, en una rama, con `manualChunks` -> `codeSplitting`/funcion, re-medida de presupuesto y toda la suite. Esfuerzo S-M.

### 3.3 Plataforma web

**View Transitions cross-document.**
* Soporte: Chrome/Edge desde 126; Safari 18.2+; Firefox solo same-document (144+), cross-document no soportado; por eso aun no es Baseline. SOURCED, resumen de varias fuentes secundarias: [CSS-Tricks](https://css-tricks.com/cross-document-view-transitions-part-1/), [web-platform-dx explorer](https://web-platform-dx.github.io/web-features-explorer/features/cross-document-view-transitions/) (2026-11-07). Las fuentes se contradicen en detalles de Safari; verificar en caniuse antes de prometer.
* Ya esta activo en el repo (`main.css:2121`); es mejora progresiva (sin soporte = navegacion normal). MEASURED.
* Mejoras posibles (ASSUMED, coste ~0 B de JS): `view-transition-name` para nav fijo y mapa, `pagereveal`/`pageswap` solo si se necesita logica, y respeto de `prefers-reduced-motion` (ya hay regla global). Riesgo: contenido bloqueante en render (`render-blocking`) retrasa el primer paint si el CSS es pesado.

**Speculation Rules.**
* Soporte: Chromium (122+). Safari 26.2 la implementa pero desactivada por defecto; Firefox sin soporte (posicion neutral, posible prototipo de prefetch same-origin sin confirmar con fuente primaria). Navegadores sin soporte ignoran el `<script type="speculationrules">`. SOURCED: [resultados de busqueda agregados](https://uploadcare.com/blog/speculation-rules-api-guide/) y [guia de Shopify](https://www.fudge.ai/guides/speculation-rules-shopify/) (2026-11-07), fuentes secundarias.
* **Interaccion con CSP:** un `<script type="speculationrules">` inline necesita `'inline-speculation-rules'` o su hash en `script-src`; el plugin ya genera hashes sha256 para scripts inline, asi que se integra en `cspPlugin.ts`. ASSUMED (no probado).
* **Interaccion con Keycloak:** prerender de paginas con `check-sso` ejecutaria `initKeycloak()` en segundo plano (iframe + token POST). Usar `prefetch` + `eagerness: moderate` para HTML y NO `prerender` en paginas autenticadas. ASSUMED; hay que medirlo.
* Veredicto GO, solo `prefetch` same-origin moderado para ciudades/landing en la fase 1.

**Navigation API.** Baseline Newly Available desde enero 2026 (Firefox 147, Safari 26.2); `precommitHandler` solo Chromium y Firefox. SOURCED: [web.dev](https://web.dev/blog/baseline-navigation-api) y [InfoQ](https://www.infoq.com/news/2026/05/navigation-api-browser/) (2026-11-07). Solo vale con un router de documento unico (opcion B de `SESSION-ARCHITECTURE-DECISION.md`), que no esta aprobada. NO-GO ahora.

**Web Components nativos.** Ya en uso (Navbar, SearchBar). Seguir usandolos para nuevos widgets pequenos (sin dependencia). MEASURED (existen) + ASSUMED (suficiencia).

### 3.4 Mapas

| | Leaflet 1.9.4 (actual) | MapLibre GL JS 6.16.0 |
|---|---|---|
| JS gzip | 42 356 B (`leaflet.js` oficial, MEASURED); chunk en build 43 014 B | 287 208 B del bundle esbuild, sin el worker (`maplibre-gl.mjs` + worker aparte). MEASURED |
| CSS gzip | 3 534 B | 10 180 B |
| Render | DOM/canvas, raster | WebGL, raster y vectorial |
| CSP | cumple hoy | requiere worker propio y posiblemente `blob:`; `worker-src 'self'` actual podria bastar si se sirve el worker como archivo, no verificado |
| Tiles OSM keyless | `tile.openstreetmap.org` raster, permitido con uso ligero | los vector tiles de OSM tienen politica propia y descarga masiva prohibida; para vector hay que autoalojar o usar un proveedor |

* Peso: MapLibre es ~6.8x Leaflet en JS (287 vs 42 KB) y 2.9x en CSS. MEASURED. El presupuesto `largestJs` es 47 000; MapLibre lo rompe seis veces.
* Politica de tiles: la raster de OSM pide uso ligero y recomienda tiles vectoriales/autoalojados para offline; el servicio vectorial tiene su propia politica y prohibe descargas masivas. SOURCED: [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/), [Vector Tile Usage Policy](https://operations.osmfoundation.org/policies/vector/) (2026-11-07). CLAUDE.md ya prohibe SW-cachear o precargar tiles.
* "Sin API key": CartoDB ya no sirve (ver CLAUDE.md). Un basemap vectorial gratuito sin key implica un proveedor o servidor propio (p. ej. OpenFreeMap o Planetiler/tilemaker, SOURCED en [hilo de la comunidad OSM](https://community.openstreetmap.org/t/state-of-vector-tiles-for-self-hosting-in-2024/117723), 2026-11-07); es una decision de infraestructura que el dueno no ha pedido.
* Rendimiento tactil: Leaflet ya tiene `mapGestures.ts` y `declutter.ts` propios (MEASURED, existen). Que MapLibre sea mas fluido en gama baja es plausible pero NO medido aqui ni encontrado en fuente fiable (la busqueda no devolvio benchmarks). ASSUMED.
* Offline: ambas dependen de tiles; la politica de OSM impide cachearlos masivamente. Offline real exigiria autoalojar tiles de Japon (tamano a medir). ASSUMED.
* Leaflet 2.0: solo beta, `2.0.0-beta.1` (2026-11-02) y `beta.2` (2026-11-06); la fecha estable fue "unknown" en su issue de seguimiento; plugins del ecosistema aun migrando. SOURCED: [Leaflet #9869](https://github.com/Leaflet/Leaflet/issues/9869), [leafletjs.com](https://leafletjs.com/) (2026-11-07). Esperar a estable + 1 trimestre.

Veredicto: **NO-GO MapLibre**; mantener Leaflet 1.9.4; mejoras tactiles dentro de `mapGestures.ts` (paquete PW-5).

### 3.5 CSS / UI kits

Restricciones duras: `--jp-radius: 0`, sin emojis, presupuesto de CSS (total 30 600 B gzip; paginas 8 800-13 205 B; `trip-edit` 20 635 B), y tests `css-tokens` y `design-tokens` (ratchets). MEASURED (JSON y `DESIGN-TOKENS.md`).

| Kit | Version | CSS gzip | Encaje |
|---|---|---|---|
| Pico CSS | 2.1.1 (ultimo cambio 2025-03-15) | 11 630 B (min.css) | Usa `border-radius` (el fichero minificado es una sola linea, no se conto cuantos) y hay que anularlo; 11.6 KB es 38 % del techo total. NO-GO |
| Open Props | 1.7.23 (2026-01-31) | 7 664 B (min completo) | Solo variables; 0 `border-radius` en el fichero. Se pueden importar solo ejes concretos, pero el repo ya tiene tokens `--jp-*` y un ratchet que cuenta literales; duplicar vocabulario no aporta. NO-GO |
| Tailwind | 4.3.5 | depende del uso (JIT) | Utilidades exigen cambiar markup de 16 HTML y de plantillas TS; el ratchet de `design-tokens.json` cuenta `font-size`/`z-index` literales en `src/styles`, que Tailwind elimina de ahi pero introduce en clases; rompe guardas. NO-GO |
| CSS propio + tokens | existe | 30 274 B total (CI, 2026-11-07 segun budget) | GO. Completar la escala "planned" de `DESIGN-TOKENS.md` (spacing, `--jp-dur-slow`, `--jp-measure`) cuando se use. |

Mediciones: `npm i` de Pico y Open Props en directorio temporal y `gzip -9c` del fichero minificado. MEASURED. Leaflet trae `border-radius` de 3, 4, 5 y 12 px en su CSS por defecto (MEASURED `grep`); el repo debe anularlos (la guarda existente lo exige).

---

## 4. Actualizacion de QWIK-EVALUATION.md (solo deltas, 2026-11-07)

* `@qwik.dev/core` latest sigue en RC: `2.0.0-rc.4` (2026-10-25). Estaba en rc.3 (2026-10-13). v1: `@builder.io/qwik` 1.20.3 (2026-10-25), antes 1.20.2. MEASURED (`npm view`).
* Vite 8 ya es la linea estable y Qwik v2 requeria Vite 8: ese bloqueo del doc se ha reducido (el repo puede estar en Vite 8, ver 3.2), pero Qwik v2 sigue siendo pre-release. ASSUMED que las peerDependencies de rc.4 no cambiaron (no re-consultadas; solo `latest` y fecha).
* Los criterios del doc (a)-(e) de la seccion 6 siguen sin cumplirse: (b) estable 2.0 no ocurrio; (c) el area autenticada no creció mas alla de lo documentado. Cifras base actualizadas en la seccion 2 de este informe (16 HTML, 5 996 tests, 119 specs).
* Conclusion: se mantiene NO-GO; el spike de un dia queda opcional y no se justifica por esta investigacion.

---

## 5. Tabla comparativa final (criterios medidos)

| Opcion | Peso anadido gzip (up-front) | Migracion | Tests afectados | CSP | Reglas duras | Riesgo Keycloak/passkeys | Veredicto |
|---|---|---|---|---|---|---|---|
| Vanilla + plataforma | 0 (SR ~ <1 KB inline) | S | ninguno | ok (hash para SR) | ok | nulo | GO |
| Vite 8 | +2-5 % por pagina (MEASURED) | S-M | `bundleBudget`, build, plugins | verificar hashes | ok | nulo | GO |
| Lit | ~5.8 KB | M | los 2 componentes | ok | revisar CSS en shadow DOM | bajo | NO-GO ahora |
| Preact+signals | ~8.1 KB | L | todas las paginas | ok | globs a revisar | medio | NO-GO |
| Svelte 5 | ~15.2 KB | L | todas | ok | globs/compilador | medio | NO-GO |
| Solid | ~4.3 KB | L | todas | ok | globs | medio | NO-GO |
| Astro | n/a | L | build, SW, CSP | plugins nuevos | revisar | medio | NO-GO |
| Qwik | no medido | L | todo | no verificado | revisar | alto | NO-GO |
| htmx | ~16.8 KB | L | arquitectura | ok | ok | medio | NO-GO |
| Alpine | ~19.9 KB | M | pocas | `eval` problema | ok | bajo | NO-GO |
| MapLibre | +~244 KB JS, +6.6 KB CSS (MEASURED) | L | tests de mapa, tiles | worker/blob | ok | nulo | NO-GO |
| Pico/Open Props/Tailwind | 7.7-11.6 KB / variable | M-L | guardas CSS | ok | choque con radius 0 | nulo | NO-GO |

---

## 6. Riesgos

| # | Riesgo | Prob. | Impacto | Mitigacion |
|---|---|---|---|---|
| R1 | Vite 8 rompe `manualChunks` (confirmado) y sube el gzip 2-5 %, saltando los techos del presupuesto | Alta (MEASURED) | Medio | Rama dedicada, `codeSplitting`, re-medir, subir techos con justificacion como pide el JSON |
| R2 | Hashes CSP o `__BUILD_ASSETS__` mal inyectados por plugins bajo Rolldown | Media (no verificado) | Alto (CSP o SW rotos) | Test de integracion sobre `dist/*.html` antes de merge; suites `csp-plugin`, `sw-*` |
| R3 | Prerender con Speculation Rules ejecuta `check-sso` en segundo plano y consume tokens/sesion | Media (ASSUMED) | Medio | Solo `prefetch`, nunca `prerender` en rutas autenticadas; medir peticiones Keycloak |
| R4 | View Transitions de documento en Firefox no existen | Cierta (SOURCED) | Bajo | Ya es progresivo; no depender de ello para estado |
| R5 | TypeScript 7 recien publicado rompe `tsc` o tipos de terceros | Media | Medio | Posponer; probar en rama a las 4-6 semanas |
| R6 | Un solo dev: una migracion de framework deja la web congelada semanas | Alta si se migra | Alto | No migrar; paquetes pequenos y paralelizables |
| R7 | Fuentes de soporte de navegadores son secundarias y se contradicen en detalle (Safari VT, Speculation Rules) | Media | Bajo | Verificar en caniuse/MDN al implementar cada paquete |
| R8 | Tiles OSM: cualquier prefetch/cache o proxy viola la politica | Media | Alto (bloqueo) | No tocar `sw.js` en tiles; paquete de mapa solo tactil |

---

## 7. Recomendacion final

1. **No incorporar ningun framework de UI ni librerias de CSS.** La relacion beneficio/coste/riesgo es mala con un solo dev, 5 996 tests y reglas duras guardadas por tests.
2. **Fase de modernizacion = plataforma + herramientas:** Vite 8 (+Node 22.12+/24, Vitest 5 despues), Speculation Rules `prefetch`, endurecer View Transitions MPA, completar tokens CSS, afinado tactil de Leaflet.
3. **Reservas con disparador explicito:** Lit si los Web Components pasan de ~6; Preact+signals como isla solo para `trip-edit` si su estado reactivo se vuelve inmanejable (la pagina ya pesa 160 KB gzip; Qwik doc usa 150 KB como umbral); Leaflet 2 cuando sea estable y los plugins usados lo soporten; MapLibre solo si el dueno decide autoalojar tiles vectoriales.
4. **No hacer ahora:** TypeScript 7, Navigation API, Astro, Qwik, Alpine, htmx.
5. Orden sugerido: PW-1 -> PW-2 -> (PW-3, PW-4, PW-5, PW-6 en paralelo) -> PW-7.

---

## 8. Paquetes de trabajo

Reglas para ejecucion en paralelo: cada paquete tiene un conjunto propio de archivos; los archivos compartidos (`bundle-budget.json`, `main.css`, `package.json`, `package-lock.json`) tienen un unico dueno (se indica). Quien necesite cambiar un archivo ajeno lo pide al dueno en el PR, no lo edita.

### PW-1 Probar Vite 8 + build + presupuesto (dueno de `vite.config.ts`, `package.json`, lock)

* Tareas: subir `vite` a `^8.3.6`; cambiar `manualChunks` de objeto a `codeSplitting`/funcion; decidir `minify` (Oxc por defecto o `esbuild` como dev dep); fijar `build.target`; subir `engines` a `^20.19 || >=22.12`; verificar salida de `cspPlugin`, `swVersionPlugin`, `signupGatePlugin` sobre `dist/*.html`; re-medir gzip por pagina; actualizar techos solo con justificacion en `bundle-budget.json`.
* Archivos: `frontend/vite.config.ts`, `frontend/package.json`, `package-lock.json`, `frontend/build/bundle-budget.json`, posibles ajustes en `frontend/build/*.ts`.
* Esfuerzo: M. Riesgo: medio (R1, R2). Dependencias: ninguna.
* Aceptacion: `npm run typecheck && npm run test:run` verdes; `npm run build --workspace=frontend` con `CSP_ALLOW_MISSING_ORIGINS=true`; test de bundle budget verde; diff de HTML de `dist` revisado (hashes CSP, lista de assets del SW); `idp-*`/`auth-*` e2e verdes.

### PW-2 Subir Vitest a 5 y alinear Node en CI

* Tareas: `vitest`, `@vitest/coverage-v8` a la linea 5 (requiere Vite >=6.4, por eso va tras PW-1); `jsdom` si hace falta; `node-version` de CI a 24 o 22.12+ y `engines`; corregir tests que cambien de comportamiento.
* Archivos: `frontend/package.json` (coordinar con PW-1: mismo dueno), `frontend/vitest.config.ts`, `frontend/vitest.live.config.ts`, `.github/workflows/ci.yml`, `security.yml`, `keycloak-flow.yml`; `frontend/tests/workflows-runner.test.ts` si fija versiones.
* Esfuerzo: S-M. Riesgo: bajo-medio. Dependencias: PW-1.

### PW-3 Speculation Rules (prefetch moderado)

* Tareas: definir reglas `prefetch`, `eagerness: moderate`, solo mismo origen y solo paginas publicas (landing y ciudades); anadir su hash o la fuente al CSP en `cspPlugin`; excluir `/api`, `/auth` y paginas autenticadas; condicionar a `navigator.connection.saveData`; medir peticiones a Keycloak antes/despues; test que verifique el script y el hash.
* Archivos: `frontend/build/cspPlugin.ts`, `frontend/index.html` y las 9 HTML de ciudad (bloque inline) o plugin que lo inyecte, nuevo `frontend/tests/speculation-rules.test.ts`, `docs/design/` (nota). No tocar `sw.js`.
* Esfuerzo: S. Riesgo: bajo-medio (R3). Dependencias: ninguna en archivos si el dueno de `cspPlugin.ts` es este paquete; si PW-1 toca `cspPlugin.ts`, secuenciar tras PW-1.

### PW-4 View Transitions MPA: endurecer y medir

* Tareas: `view-transition-name` para nav y contenedor de mapa para evitar parpadeo; verificar `prefers-reduced-motion`; probar con Safari/Chromium; comprobar que `render-blocking` no retrasa el primer paint; actualizar `DESIGN-TOKENS.md` si se anade `--jp-dur-slow`.
* Archivos: `frontend/src/styles/main.css` (dueno unico de `main.css`: este paquete), `frontend/src/modules/motion.ts`, `docs/design/DESIGN-TOKENS.md`, tests `ui-*` solo si cambian reglas. Respetar ratchets de `design-tokens.json`.
* Esfuerzo: S. Riesgo: bajo (R4). Dependencias: ninguna; si PW-6 necesita `main.css`, que pida cambios a PW-4.

### PW-5 Leaflet: rendimiento tactil sin cambiar de libreria

* Tareas: medir con dispositivo o emulacion movil el gesto de pan/zoom; revisar `declutter.ts` y `mapGestures.ts` (debounce, `tap`, `touchZoom`, `preferCanvas`); asegurar objetivos tactiles >=44 px en controles; confirmar que `border-radius` de Leaflet siguen anulados; no tocar tiles ni SW.
* Archivos: `frontend/src/modules/mapGestures.ts`, `declutter.ts`, `baseMap.ts`, `map.ts`, `frontend/src/styles/base-map.css` (o el CSS de mapa existente), tests `map-*` correspondientes. No `main.css`.
* Esfuerzo: M. Riesgo: medio (regresion tactil, R8). Dependencias: ninguna.

### PW-6 Tokens CSS y limpieza (sin kits)

* Tareas: introducir `--jp-space-*`, `--jp-measure`, `--jp-dur-slow` solo al primer uso (regla del doc de tokens); reducir literales para bajar el ratchet; `UPDATE_DESIGN_TOKENS=1`.
* Archivos: hojas de `frontend/src/styles/` distintas de `main.css` (`dashboard.css`, `trip-edit.css`, `trip-view.css`, `account.css`, `ai-planner.css`) y `frontend/tests/design-tokens.json`. `main.css` solo via PW-4.
* Esfuerzo: M. Riesgo: bajo. Dependencias: coordinar con PW-4 sobre `main.css`.

### PW-7 Re-evaluacion programada (documental)

* Tareas: en 4-6 semanas probar TypeScript 7 en rama; revisar Leaflet 2 estable y plugins; revisar si algun disparador de la seccion 7.3 se cumplio.
* Archivos: nuevo documento en `docs/design/mobile-enhancement/` y, si procede, `frontend/package.json` en rama aparte.
* Esfuerzo: S. Riesgo: bajo. Dependencias: PW-1, PW-2.

Matriz de colisiones: PW-1 y PW-2 comparten `frontend/package.json` y lock (secuenciales); PW-3 y PW-1 pueden compartir `cspPlugin.ts` (secuenciar o dividir); PW-4 es dueno de `main.css`; PW-5 y PW-6 no comparten archivos con nadie salvo lo indicado.

---

## 9. Que no pude verificar

* Rendimiento real en dispositivo (TTI, TBT) de Leaflet vs MapLibre, y de las transiciones; no medi red ni dispositivos.
* Peso del worker de MapLibre y de una app real con cada framework (solo suelo del runtime).
* Contenido exacto del HTML generado por Vite 8 (hashes CSP, SW); solo confirme que el build termina.
* La coincidencia de peerDependencies de Qwik rc.4 con rc.3.
* Soporte exacto por navegador de View Transitions MPA y Speculation Rules (fuentes secundarias contradictorias); revisar caniuse/MDN.
* TypeScript 7 con este `tsconfig`; Astro 7 y su version de Vite requerida.
* Compatibilidad de Alpine con CSP segun la documentacion actual.
