# Build y entrega (paquete Q, Ola 4)

Estado: implementado en la rama de trabajo, sin push. Origen: `research/01-frameworks.md` (3.2, 3.3, PW-1, PW-2, PW-3, R1 a R4) y `research/05-performance-pwa-a11y.md` (P7).
Medido el 2026-11-12 con `CSP_ALLOW_MISSING_ORIGINS=true npx vite build` (el mismo entorno del presupuesto), gzip nivel 9 por archivo, como hace `build/bundleBudget.ts`.

## 1. Que se cambio

| Parte | Cambio | Archivos |
|---|---|---|
| Vite 5.4 a 8.3 | `manualChunks` de objeto (falla en Rolldown) a `output.codeSplitting` con un grupo `leaflet`; `minify: 'oxc'`; `build.target` y `cssTarget` de `buildTarget.ts` intactos; `engines.node` a `^20.19 \|\| >=22.12`; `esbuild ^0.28` como devDependency solo para el chequeo del suelo de navegadores | `frontend/vite.config.ts`, `frontend/package.json`, `package-lock.json` |
| Salida con Vite 8 | (a) el meta CSP salia con `'` como `&#39;`: `cspPlugin` lo devuelve a comillas planas en `generateBundle`; (b) el modulo `src/auth/keycloak.ts` caia en un chunk `keycloak-*`, el mismo nombre que usa el e2e para detectar la libreria keycloak-js perezosa: ahora es `authSession-*` | `frontend/build/cspPlugin.ts`, `frontend/vite.config.ts` |
| Vitest 2 a 5 | `vitest` y `@vitest/coverage-v8` a `^5.1`; `jsdom` se queda en 25 (no hizo falta subirlo); `node-version` de todos los `setup-node` (ci, security, keycloak-flow, deploy-frontend, deploy-backend) a `^22.12.0` | `.github/workflows/*.yml`, `frontend/package.json` |
| Tests tocados por el upgrade (sin debilitar aserciones) | mocks de Navbar sin `initKeycloakForNav` (jsdom ahora eleva el error), `dashboard-auth-pending` respondia al chequeo antes de que keycloak-js se cargara, un test sincrono de 15 s en `i18n-areas` ahora tiene timeout propio, `vi.fn()` tipado como `Mock<...>` en 5 archivos, `build-target.test.ts` resuelve el binario de vite en lugar de suponer `../node_modules` | `frontend/tests/*` |
| Compresion | `build/precompress.mjs` escribe `.br` (q11), `.zst` (nivel 19, Node 22.15+) y `.gz` (nivel 9) junto a cada texto del `dist`, solo en el build de la imagen Docker; Caddy usa `file_server { precompressed br zstd gzip }` y conserva `encode zstd gzip` de reserva | `frontend/build/precompress.mjs`, `deploy/selfhost/frontend/Dockerfile`, `deploy/selfhost/caddy/frontend-selfhost.caddy` |
| Speculation Rules | `prefetch` moderado de la landing y las 9 ciudades; bloque JSON de datos mas un cargador inline que crea el `<script type="speculationrules">` solo si no hay `saveData` y el navegador lo soporta; hashes CSP del cargador y del texto de reglas | `frontend/build/speculationRules.ts`, `frontend/build/cspPlugin.ts`, `frontend/vite.config.ts` |
| Tests nuevos | `build-toolchain` (suelo de Node, mayores de vite/vitest), `precompress` (sidecars decodifican al original, idempotente, configuracion Caddy/Dockerfile coherente), `speculation-rules`, `csp-html-output`; aserciones nuevas en `deploy/selfhost/tests/frontend-static.test.sh` | `frontend/tests/`, `deploy/selfhost/tests/` |

Fuera de mi lista y tocado solo por necesidad del upgrade: `frontend/tests/*` (arriba). No se edito `src/**`, CSS, `tests/e2e/**` ni `sw.js`.

## 2. Medidas antes y despues

Suite: Vitest 2 (136 s, 220 archivos, 6387 tests) a Vitest 5 (69 s, 224 archivos, 6417 tests, 0 fallos). Build: 2.3 s a 0.5-1.0 s.

gzip por pagina (bytes, JS y CSS cargados al arrancar). El JS de arranque sube 5 a 9 % con Vite 8 por la misma razon que predijo la investigacion: Rolldown parte los modulos compartidos en mas chunks pequenos (25 etiquetas `script` en una ciudad frente a 11) y cada archivo se comprime solo. El JS crudo es igual o menor (ciudad: 150 474 B frente a 151 089 B), no hay codigo nuevo.

| Pagina | JS Vite 5 | JS Vite 8 | Cambio | CSS Vite 5 | CSS Vite 8 |
|---|---:|---:|---:|---:|---:|
| index | 51 873 | 54 997 | +6.0 % | 7 977 | 7 872 |
| ciudades (tokyo) | 51 390 | 54 549 | +6.1 % | 8 337 | 8 233 |
| dashboard | 54 650 | 58 151 | +6.4 % | 13 197 | 13 074 |
| profile | 47 172 | 49 832 | +5.6 % | 11 189 | 11 048 |
| recover | 41 346 | 43 952 | +6.3 % | 10 242 | 10 122 |
| trip | 77 630 | 80 613 | +3.8 % | 13 171 | 13 058 |
| trip-edit | 139 768 | 141 333 | +1.1 % | 22 269 | 22 048 |
| total JS (con perezosos) | 348 247 | 349 348 | +0.3 % | | |
| total CSS | 35 540 | 35 307 | | | |

Minificador: Oxc es 1.3 % mas pequeno que esbuild sobre esta app (total JS 349 386 frente a 355 424 con esbuild), por eso `minify: 'oxc'`.

Presupuesto (`build/bundle-budget.json`, campo `note`): solo se subieron tres techos, medidos mas 1 % redondeado a la centena: index JS 52 100 a 55 600, tokyo JS 51 900 a 55 100, profile JS 49 400 a 50 400. Totales, mayor chunk y el resto de paginas caben en sus techos actuales.

Compresion sobre el `dist` (JS+CSS de arranque por pagina, bytes; sidecars de `precompress.mjs`):

| Pagina | gzip 9 | zstd 19 | brotli 11 | brotli frente a gzip |
|---|---:|---:|---:|---:|
| index | 62 919 | 61 581 | 55 332 | -12.1 % |
| tokyo | 62 828 | 61 479 | 55 372 | -11.9 % |
| dashboard | 71 222 | 69 758 | 62 872 | -11.7 % |
| profile | 60 903 | 59 675 | 53 496 | -12.2 % |
| recover | 54 081 | 52 879 | 47 547 | -12.1 % |
| trip-edit | 163 400 | 155 036 | 143 467 | -12.2 % |

Con brotli, Vite 8 queda por debajo del gzip de Vite 5 (index: 55 332 frente a 59 845). Todo el `dist`: 431 641 B en gzip frente a 377 364 B en brotli.

CSP y service worker verificados sobre `dist/*.html`: el hash de cada script inline coincide con el del HTML final (16 scripts inline antes de Speculation Rules, 0 diferencias; con ella 25, y el e2e csp pasa en las 14 paginas); `sw.js` lista los mismos modulos que antes, partidos en mas chunks (54 entradas frente a 35, mismo codigo, el test `sw-precache-budget` pasa); `signupGatePlugin` y `mobileMetaPlugin` no cambian (test `build-target`, e2e). Los `<style>` inline del `<head>` ahora salen minificados (cosmetico, `style-src` ya permite inline).

E2E hermeticos (preview propio, Chromium): auth, auth-lazy-anon, auth-return-to, session-lifecycle, csp, city-pages, trips y dashboard-trips pasan, salvo los 3 specs de Sign up de session-lifecycle, que fallan solo en el build demo (el boton esta `hidden` por diseno) y pasan con `VITE_REGISTRATION_ENABLED=true`. `mobile-layout` y `mobile-platform` (proyecto mobile): 101 de 101.

## 3. Speculation Rules: que hace y que no

* Solo `prefetch`, `eagerness: moderate` (hover de 200 ms o pointer down). Sin `prerender`: ejecutaria Leaflet, tiles de OpenStreetMap y el chequeo silencioso de Keycloak en segundo plano (R3, N2).
* Objetivos: los nueve nombres de `SPECULATION_PAGES` (landing y ciudades), por patron de `pathname` sin host, asi que el navegador hereda el origen del documento (solo mismo origen). `/api/*` y `/auth/*` se excluyen de forma explicita aunque la lista positiva ya no los alcance. Dashboard, trip, trip-edit, profile, recover, privacy y account-deleted no llevan el bloque.
* Cargador: no crea nada con `navigator.connection.saveData` ni sin `HTMLScriptElement.supports('speculationrules')`.
* CSP: sigue sin `unsafe-inline` ni `inline-speculation-rules`; `cspPlugin` anade el hash del cargador y el del texto de reglas. Comprobado en Chromium: el elemento se crea, un hover sobre un enlace a otra pagina publica genera una peticion `Sec-Purpose: prefetch` y no hay violaciones. En una ciudad no hay enlaces a otras ciudades (la navegacion entre ciudades sale de la landing), por eso el efecto se nota sobre todo al ir de la landing a una ciudad y de vuelta a `index.html?home`.
* Sin cabecera `Speculation-Rules`: GitHub Pages no puede enviarla, el bloque inline funciona en ambos hosts.
* `sw.js` no se toco; la peticion de prefetch pasa por el SW como cualquier navegacion de documento.

## 4. Lo que no se hizo y por que

* **Caddy no se pudo ejecutar aqui** (no hay binario y no se permitio ejecutar el descargado). Las nuevas aserciones de `deploy/selfhost/tests/frontend-static.test.sh` (br preferido, zstd solo, gzip solo, original sin `Accept-Encoding`, `Vary`, `Cache-Control` inmutable) estan escritas pero sin correr; el job de CI que ejecuta ese script con Caddy real es la primera prueba. Lo que si esta probado: los sidecars decodifican al original, la configuracion Caddy y el Dockerfile se comprueban estaticamente (`precompress.test.ts`). La imagen Docker tampoco se construyo aqui (`npm ci` con el lock nuevo y `node frontend/build/precompress.mjs`).
* **Early Hints y `Link: rel=preload`** (P7 punto 3): no probados, descartados hasta poder probar Caddy 2.11 con el tunel delante.
* **Medir brotli en `bundleBudget.ts`** (P7 punto 4): no se hizo; el presupuesto sigue en gzip. Pendiente si se quiere que CI falle por brotli.
* **Backend**: `backend/package.json` sigue en Vitest 2 (anida su propio Vite 5); fuera de mi lista.
* TypeScript 7 sigue pospuesto (R5). El aviso de Vite 8 sobre `configLoader: 'native'` (`__dirname` y imports sin extension en `vite.config.ts` y `build/`) es informativo; se resuelve cuando Vite lo haga por defecto.

## 5. Ajustes de zona de Cloudflare: son del dueno

`terraform/cloudflare/main.tf` solo gestiona un secreto de Worker; ningun ajuste de rendimiento esta en codigo. En el panel de la zona (o con un recurso `cloudflare_zone_settings_override` si se quiere versionar), por orden de utilidad:

1. **Compresion**: con Caddy sirviendo `Content-Encoding: br` precomprimido, Cloudflare lo reenvia tal cual. Dejar activo Speed > Optimization > Content Optimization > Brotli, y si hay Compression Rules, no recomprimir lo que ya llega comprimido. Comprobar con `curl -sI -H 'Accept-Encoding: br' https://<host>/assets/<archivo>.js` que `content-encoding: br` llega al cliente.
2. **Early Hints**: Speed > Optimization > Early Hints. Solo actua si el origen envia `Link: rel=preload` y, con un tunel, no esta garantizado; no hay nada que depende de ello hoy.
3. **HTTP/3 (QUIC)**: Network > HTTP/3. Independiente del origen; mejora la primera carga en movil con perdida.
4. No activar Rocket Loader ni minificacion automatica de JS/HTML: reescriben scripts inline y romperian los hashes de la CSP y el cargador de Speculation Rules.
5. Si algun dia se pone Cloudflare delante de GitHub Pages en lugar de Caddy, esas reglas de compresion y de cabeceras cambian: Pages no envia sidecars.

## 6. Como revertir cada parte

| Parte | Como |
|---|---|
| Speculation Rules | Quitar `speculationRulesPlugin()` de `plugins` en `vite.config.ts`; el CSP vuelve a no llevar esos dos hashes solo (el codigo de `cspPlugin` que los anade es inerte sin bloque). Reversible en un commit: `git revert 7bad260`. |
| Compresion precomprimida | Borrar la linea `RUN node frontend/build/precompress.mjs frontend/dist` del Dockerfile: Caddy sirve el archivo normal y `encode zstd gzip` actua como antes aunque `precompressed` siga. Para volver del todo, quitar `precompressed br zstd gzip` de `frontend-selfhost.caddy` (`git revert 243ad82`). GitHub Pages no se ve afectado. |
| Vitest 5 | `git revert c83d5e6` devuelve `vitest` y `@vitest/coverage-v8` a 2.1 junto con los arreglos de tests; con Vite 8 sigue funcionando (Vitest 2 anida Vite 5), es la combinacion con la que se midio primero. |
| Vite 8 | `git revert 6e1d43b 482df91` (tras revertir Vitest y Speculation, que dependen de esos archivos): vuelve `manualChunks` de objeto, `minify: 'esbuild'`, Vite ^5.4 y los techos anteriores. Hay que regenerar `package-lock.json` con `npm install`. |
| Node en CI | `node-version: '22'` en los cinco workflows; `build-toolchain.test.ts` fallara hasta ajustar su suelo, igual que `engines`. |
| Techos de presupuesto | Se restauran con el revert de Vite 8 (mismo commit). |

## 7. Riesgos para produccion

* La suma de cambios mueve el JS de arranque +6 % en gzip sin brotli: un cliente servido por GitHub Pages (sin sidecars) lo paga entero; el self-host lo compensa con brotli. La landing sube de 51.9 a 55.0 KB gzip.
* Primera ejecucion real de Caddy con sidecars en CI y en el proximo despliegue; si `precompressed` se comportara distinto de lo documentado, el efecto esta acotado (el archivo normal sigue disponible) y se revierte con la linea del Dockerfile.
* El build de la imagen usa `node:22-alpine`; necesita 22.12 o mas (cualquier 22.x actual lo cumple, el test solo puede fijar la linea 22).
* Rolldown ordena y parte los chunks distinto: hubo 2 diferencias visibles (arriba) y las cubren e2e y tests unitarios, pero un chunk con un nombre nuevo puede volver a colisionar con un patron por nombre en algun otro spec; los e2e de WebKit y Firefox no se ejecutaron aqui.
