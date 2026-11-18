# Traspaso: fase de modernizacion y optimizacion mobile

Fecha: 2026-11-13. Rama: `claude/lucid-newton-m2eley`. Base de comparacion: `b8e4f4e`. Cambio total: 293 archivos, +16 013 / -2 604 lineas, 140 commits.
Plan: `PLAN.md`. Evidencia: `research/01..05`. Soporte de navegadores: `../BROWSER-SUPPORT.md`. Build y entrega: `BUILD-AND-DELIVERY.md`.

Este documento es para quien revise antes de subir a `main` (el despliegue a produccion no se revierte limpiamente).

## 1. Que cambio (por area)

| Area | Resultado |
|---|---|
| Navegacion | Barra inferior de 4 destinos (Inicio, Mis viajes, Buscar, Cuenta) con `aria-current` y barra de 3 px; en telefono el header oculta solo "Mis viajes" (duplicado). El header deja de simular un sticky que nunca funciono |
| Mapa y ciudades | Dias y leyenda se pintan antes de Leaflet con altura reservada; mapa `clamp(240px, 45svh, 480px)`; modo "Expandir mapa"; botones Mapa / Como llegar con texto; tactil de Leaflet afinado |
| Dialogos | 8 dialogos artesanales pasan a `Sheet` sobre `<dialog>` nativo (destructivos como `alertdialog`, foco en la opcion segura). `aiPlanner` queda fuera |
| Busqueda | Hoja a pantalla completa en telefono (popover en top layer), teclado y foco corregidos (WCAG 2.4.11) |
| Editor | Dos paneles en landscape, fila de lugar de ~165 a 94 px con menu "More" (alternativa por boton conservada, WCAG 2.5.7), nombres largos con puntos suspensivos |
| Dashboard y trip | Carga diferida de Leaflet y de lo que no se ve, reserva de altura (CLS), tarjetas con Ver / Editar |
| CSS | `main.css` repartido en hojas por pagina (core, city, landing, auth-ui, print, map); tokens de espacio, objetivo tactil, safe-area, `--jp-kb`, `--jp-bottomnav-h`; `color-scheme`; todo `:hover` visual bajo `(hover: hover)`; `dvh` con respaldo |
| Marcadores | Mismos tonos; numero en tinta `#1d1d1f` (1-5, 8) o blanco (6, 7); rellenos de 6 y 7 oscurecidos con el mismo matiz (`#007aff` a `#0071ed`, `#af52de` a `#a946dc`). Tokens `--jp-marker-N-fg` |
| PWA | `viewport-fit=cover`, `theme-color` por esquema, metas apple, icono maskable real, atajo "Mis viajes", `id` en el manifest |
| Service worker | Registro en todas las paginas, precache en dos niveles, navegacion con tope de espera, `storage.persist()`, Nominatim y tiles fuera de cache |
| Auth | `keycloak-js` bajo demanda; el chequeo SSO silencioso se salta en paginas publicas anonimas sin pista de sesion; polyfill de `Promise.withResolvers` |
| Navegadores in-app | Banner informativo no bloqueante; invitacion a passkey oculta dentro de WebViews; `share.ts` unifica compartir / copiar |
| Login (tema Keycloak) | **Vive en `keycloak/themes/japan-trip-v2`, un clon sin puntero** (politica de `docs/practices`: un cambio no trivial a un tema vivo no se edita en su sitio; `japan-trip` queda identico a `main`). Sin autofocus tactil, `enterkeyhint`, enlace de recuperacion bajo el boton de passkey; tokens desde una fuente (`config/design-tokens.json`); 14 usos de HTML sin escapar bajan a 2 en lista blanca |
| Build | Vite 8, Vitest 5, Node `^22.12`, `build.target` explicito (iOS 16 / Chrome 100 / Firefox 115), Brotli / zstd / gzip precomprimidos en Caddy, Speculation Rules (prefetch) |
| Pruebas | Auditoria mobile con umbrales strict por defecto, proyecto `firefox-mobile`, `perf` (CLS, bfcache), 24 px minimo (WCAG 2.5.8) |

## 2. Medidas (reales, con el comando en cada informe)

| Metrica | Antes | Despues | Meta | Estado |
|---|---|---|---|---|
| CLS ciudad (4G lenta, CPU 4x), frio / caliente | 0.708 / 0.299 | 0.0011 / 0.0011 | <= 0.05 | cumplida |
| CLS trip | 0.125 | 0.0051 | <= 0.05 | cumplida |
| Alto de `tokyo.html` a 390x844 | 4682 px | 3205 px | <= 3200 | cumplida (5 px de margen) |
| Fila de lugar del editor a 390 px | ~165 px | 94 px | <= 96 | cumplida |
| Peticiones a Keycloak, ciudad anonima fria | 2 | 0 | 0 | cumplida |
| JS inicial de trip (gzip, medido con Vite 5) | 135.7 KB | 82.4 KB | <= 110 | cumplida |
| Precache del service worker | 605 KB transferidos, 78 archivos | 223 KB gzip, 73 archivos | <= 200 KB | **no cumplida (+11 %)** |
| JS inicial de ciudad (gzip) | 50.6 KB | 55.4 KB | <= 45 | **no cumplida (+9 %)** |
| CSS total del `dist` (gzip) | 30 274 B | 35 540 B | sin subir | **sube 17 %** |
| Peticiones del dashboard | 66 | 60-63 | <= 50 | **no cumplida** |
| Lighthouse performance de ciudad, LCP | 67, 4.3 s | **no medido** | >= 90, <= 2.8 s | sin datos (no hay Lighthouse en el sandbox); el LCP no mostro mejora en las pruebas de L |

Por que el JS de ciudad sube: pintar la lista antes de Leaflet (+4.7 KB, es lo que baja el CLS), Vite 8 (+6 % en gzip porque parte en mas chunks; el JS crudo es igual o menor) y el helper de colores de marcador. Con Brotli sidecars (tu Caddy) la transferencia queda ~12 % bajo el gzip de antes; en GitHub Pages no hay sidecars.
Los techos de `bundle-budget.json` se subieron con la razon escrita en su `note`.
Verificacion final sobre una compilacion limpia con Vite 8.3.8 (17 paginas): typecheck 0, build 0, vitest con presupuesto exigido 0 (233 archivos, 6 491 tests; la base tenia 5 996). e2e mobile completo: 384 pasan, 56 omitidos, 7 fallan (los conocidos, ver 5). e2e hermeticos de chromium (auth, sesion, CSP, ciudades, mapa, viajes, dialogos): 296 pasan, 0 fallan. `perf` (CLS y bfcache): 16 de 16. Los 27 tests de CLS por pantalla pasan.

## 3. Decisiones que tome (con su motivo)

1. **Marcadores**: mantener los tonos de la paleta de la web y resolver el contraste con el color del numero; solo se oscurecieron 2 rellenos que ningun texto salvaba.
2. **Cabecera**: sin sticky; la barra inferior lleva la navegacion. En telefono el icono de Inicio se queda como ancla de marca.
3. **Keycloak 26.8.2**: no incluido (se maneja aparte). Verificado en fuentes: corrige CVE-2026-107889 (XSS almacenado por bypass de `kcSanitize`, requiere un admin del realm con `manage-realm`, severidad media) y mas de 30 CVEs. Trae cambios que pueden romper: scope `kc-admin-api` para los tokens de la Admin API, permiso `realm-management` para protocol mappers. Revisar el cliente admin del backend antes de subir.
4. **Escape en el tema**: de 14 usos sin escapar a 2 en lista blanca (`url.ssoLoginInOtherTabsUrl?js_string` y `kcSanitize(message.summary)`). `message.summary` se queda sanitizado: no pude comprobar con Keycloak real que los mensajes base no lleven formato legitimo. No se adopto `?c` en `execution` / `challenge`: probado que rompe los atributos HTML.
5. **No hechas a proposito**: tema claro/oscuro compartido app-IdP por `localStorage` (beneficio minimo, acopla origenes), SameSite de cookies (rompe el SSO silencioso y las Pages), creacion condicional de passkeys (pide diseno y prueba en iOS 26), traspaso de tokens Safari-PWA (sin diseno de seguridad).
6. **Vite 8 / Brotli / Speculation Rules**: incluidos. Dos piezas no se pudieron ejecutar aqui (Caddy y la imagen Docker); el CI corre `deploy/selfhost/tests/frontend-static.test.sh` antes de desplegar. Cada paso es un commit y se revierte por separado (ver `BUILD-AND-DELIVERY.md`).
7. **Nombres largos del editor**: puntos suspensivos con el nombre completo al enfocar el campo (envolver a 2 lineas exigia cambiar el campo a `textarea`).

## 4. Riesgos para revisar antes de produccion

1. **Cambio de sesion (paquete N)**: un usuario con cookie SSO viva pero sin pista de sesion local ve "Sign in" en una ciudad hasta que pulsa. Una pagina anonima abierta no se entera de un login hecho en otra pestana hasta recargar. La landing sigue con el chequeo eager. Revertible con una linea (`SESSION-ARCHITECTURE-DECISION.md`, seccion 8).
2. **Toasts bajo un `<dialog>`**: el contenedor se mueve dentro del dialogo abierto y vuelve al `body` al cerrar. Revisar un toast con un Sheet abierto.
3. **Ruta nativa de `<dialog>`**: los tests unitarios corren por el respaldo; la ruta nativa solo la cubren sus tests dedicados y el e2e en Chromium. Firefox, WebKit y Safari iOS sin probar.
4. **Despliegue**: `npm ci` con lockfile regenerado, imagen `node:22-alpine`, `precompressed` de Caddy y los hashes CSP / version del SW generados antes de los sidecars. Sin ejecutar Docker ni Caddy aqui.
5. **WebKit y Firefox**: no corren en este sandbox. `e2e-webkit` (CI) es la unica validacion de Safari; con `WEBKIT_COMPAT=1` se amplia tras su primera corrida. Los umbrales strict rigen tambien en `firefox-mobile` y `mobile-webkit` sin haberse validado ahi.
6. **Deteccion in-app**: Instagram, Facebook, TikTok y Android `wv` validados contra detectores de la comunidad; el resto son suposiciones marcadas en `inAppBrowser.ts`. WhatsApp y Gmail en iOS usan `SFSafariViewController` y no son detectables.
7. **Test de presupuesto**: mide `frontend/dist`; sin build se salta. Ejecutarlo siempre con `BUNDLE_BUDGET_REQUIRE=1` (como el CI).

8. **Tema de login v2 sin activar**: ningun puntero apunta a `japan-trip-v2` (`terraform/keycloak/main.tf` sigue con `japan-trip`), asi que el login de produccion no cambia con este PR. Para activarlo: comprobar el checklist de `docs/practices/keycloak-theme-flow-versioning.md`, cambiar `login_theme` y `email_theme` (y el tema de cuenta si aplica) en un commit propio y `terraform apply`; el rollback es volver el puntero. Las pruebas del tema se ejecutan contra ambos con `IDP_THEME` (ver `keycloak/README.md`).

## 5. Fallos conocidos que NO son de esta fase

Fallan igual con la app base (sin red / sin Keycloak real en el sandbox): los 6 de `editor-no-overflow` y "city search" de `mobile-touch` (necesitan Nominatim real). 3 de "Sign up" en `session-lifecycle` fallan en un build demo (boton oculto por `signupGatePlugin` sin `VITE_REGISTRATION_ENABLED=true`) y pasan con el flag. No se pudieron ejecutar los specs que exigen Keycloak real (`idp-*` live, `real-stack-*`, `passkeys`, `otp`).

## 6. Pendiente (fuera de esta fase)

- Subir Keycloak a 26.8.2 con su runbook (`KEYCLOAK-UPGRADE.md`) y un dump de la base; revisar el cliente admin del backend.
- Medir Lighthouse y LCP en un entorno con Chrome completo.
- Primera corrida de `e2e-webkit` y de `firefox-mobile`; luego activar `WEBKIT_COMPAT=1`.
- Bajar el precache a <= 200 KB (excluir mas chunks lazy) y el JS de ciudad (partir `cityPage`). Fase 2, WP-02: el guion en linea de trip, editor y dashboard (`build/bootGuardPlugin.ts`) sumo 4.8 KB gzip a los HTML precacheados (medido 221.5 -> 226.4 KB); precachear los chunks de entrada de esas paginas costaria otros 22-67 KB por pagina y no se hizo (`docs/design/mobile-ux-v2/WP-02-offline-cold.md`).
- Dividir `auth-ui.css` en partes (~400 B menos en profile y recover) y revisar los 22 KB de CSS de `trip-edit`.
- Migrar `aiPlanner` (overlay propio) a `Sheet`.
- Dar a la leyenda de la pagina de un viaje guardado (`trip.html`) la misma densidad en telefono que tienen las ciudades de la demo (`city.css`: una fila de 48 px por lugar, botones con palabra). Hoy `demo-parity` compara la leyenda pixel a pixel solo en escritorio (en 375 px la densidad es distinta a proposito). Igual con el boton "Expand map", que hoy existe solo en las ciudades de la demo: la paridad lo deja fuera de la imagen.
- Ajustes de zona de Cloudflare (Brotli, Early Hints, HTTP/3, sin Rocket Loader): son del dueno.

## 7. Comprobacion manual en dispositivo real (no automatizable)

iPhone Safari (16, 17 y 18+) y PWA instalada:
- Teclado virtual: busqueda, crear viaje, editor y planificador IA; el campo y el boton primario deben verse.
- Notch y safe-area con `viewport-fit=cover`: header, barra inferior, hojas.
- Barra de URL y `dvh` al hacer scroll; icono y barra de estado de la PWA.
- Passkeys y OTP; abrir un enlace desde Instagram o Facebook (banner in-app).
- Boton Atras (bfcache) y los dialogos: foco, Escape con teclado externo, toasts.

Android (Chrome, Samsung Internet, Firefox):
- Modo oscuro forzado de Samsung (controles nativos y `color-scheme`).
- Barra inferior, hoja de busqueda y modo "Expandir mapa" con gestos.
- Instalacion de la PWA y su atajo.

Login (tras desplegar el tema): clave mala, error (`redirect_uri` invalido), info (ya conectado, cuenta actualizada, accion requerida), passkeys y su error, reset de contrasena, `webauthn-error`. Confirmar que no salen etiquetas ni `&...;` como texto ni apostrofes rotos, y que el polling de sesion en otra pestana sigue (consola sin errores).

## 8. Revision de codigo previa a produccion

Tres revisiones independientes y de solo lectura del diff completo contra la base (auth y service worker; dialogos, interfaz y accesibilidad; build, CSP y despliegue). Ningun hallazgo CRITICO. Informes: `scratchpad` de la sesion; lo corregido esta en los commits `Merge ... follow-up`.

| Revision | Hallazgos | Corregidos |
|---|---|---|
| Auth y service worker | 1 ALTO, 4 MEDIO, 5 BAJO | el ALTO (tras un login en otra pestana, logout y reauth usaban una instancia de Keycloak sin token: la sesion SSO seguia viva), los MEDIO (reintento tras fallo de descarga, preflight de Sign up, `vite:preloadError`, `silent-check-sso.html` sin fallback a `index.html`) |
| Dialogos, interfaz y a11y | 1 ALTO, 9 MEDIO, 7 BAJO | el ALTO (un segundo Escape cerraba un dialogo destructivo en vuelo y `onDeleted` no se llamaba), borrar passkey cerrable mientras corre, cierre por arrastre de seleccion, dialogos atascados tras Atras, barra inferior ("Buscar" muerto en el editor, impresion, teclado), Expandir mapa modal, fuga de listener |
| Build, CSP y despliegue | 2 MEDIO, 8 BAJO | el `id` del manifest (cambiaba la identidad de la PWA instalada), el color de la barra del navegador con tema manual, `engines` (Vitest 5 exige Node 22.12+/24+/26+) |

**Validacion visual de las pantallas** (revisor independiente, 200 capturas generadas, 60 vistas una a una: todas las pantallas distintas a 360 y 390 px en claro y oscuro y una muestra de 430 y landscape). No hay esquinas redondeadas, emojis ni scroll horizontal de pagina. Hallazgos: 1 ALTO, 7 MEDIO, 8 BAJO.
- Corregidos: (ALTO) la etiqueta "OPTIONAL" se pisaba con el boton Directions en las filas de opciones de las ciudades; (MEDIO) el boton destructivo "Delete trip" en oscuro era blanco sobre salmon a 2.8:1: ahora tinta oscura a ~6:1 (token `--jp-danger-fg`, con test de contraste).
- No son defectos de la app: el "H" suelto en la esquina del mapa es el boton flotante del hotel (ya existia); el "Day 2 · Day 2" viene del dato de prueba; el mapa de `trip-city` con solo el hotel y los tiles planos son datos y tiles simulados.
- Pulido que queda como seguimiento (ya existia antes de la fase): el dia seleccionado de la pagina de viaje se distingue por borde punteado y color, sin relleno (revisar contra la regla de no comunicar estado solo por color); las asas de arrastre del editor son pequenas (la alternativa por boton cumple WCAG 2.5.7); el zoom "-" deshabilitado de Leaflet queda claro en oscuro; el estado de carga del clima en claro no dice "Loading"; carruseles cortados en el borde sin indicador; hueco entre las casillas del codigo y el boton en `verify-email`.

BAJOS que se dejaron: el script `npm run ai:live` usa `vite-node`, que Vitest 5 ya no incluye (script de desarrollo; falla con `npm ci --workspace=frontend`); `precompress.mjs` no borra sidecars viejos si se reejecuta sobre un `dist` sucio (el Docker construye desde cero); el popup de un marcador desplazado ancla a la coordenada real (hasta 34 px); la impresion del CSS se carga de forma asincrona en `beforeprint`; el boton X de un dialogo no avisa mientras no se puede cerrar.

## 9. Incidentes durante la fase (para que nadie los repita)

- **Symlink de `node_modules` versionado.** Los agentes compartian dependencias con symlinks y la regla `node_modules/` de `.gitignore` solo reconoce directorios, asi que un commit (`b0acd11`) anadio `frontend/node_modules` al repositorio. Quedo en la rama subida unas horas. Se saco del indice (`3c4eb64`) y la regla pasa a `node_modules` para ignorar symlinks. Si revisas la historia veras ese par de commits; el arbol final no lo tiene (el unico symlink versionado es el `AUDITORIA-GEMINI.md` que ya estaba).
- **Verificacion falsa por dependencias pisadas.** Al extraer commits antiguos que tenian ese symlink se pisaron las dependencias de una copia de trabajo y los builds siguientes corrieron con Vite 5, que con esta configuracion genera 2 de 16 paginas. Se detecto por el log (`vite v5.4.21`) y por `ls dist/*.html`. Regla practica: comprobar siempre `vite v8` y 17 HTML antes de fiarse de un e2e.
- **Ruido de carga.** Con la maquina de 4 CPU compartida, los tests de CLS y de marcadores fallaban de forma intermitente; con un solo worker y sin otras tareas pasan todos. Los techos de CLS (<= 0.05 por pantalla) se verifican en serie.
- **Vitest saliendo con 1 con todos los tests en verde.** Tres mocks de Keycloak no definian `initKeycloakForNav`; los errores no capturados fallan el proceso aunque ningun test falle. Comprobar siempre el codigo de salida, no solo el resumen.

## 10. Como revertir un paquete

Cada paquete entro con un commit de merge propio: `git revert -m 1 <merge>`. Hash por paquete (A=fundacion CSS, B=shell PWA, C=navegacion, D=Sheet y teclado, K=pruebas, E=editor, F=busqueda e IA, G=dashboard y trip, H=service worker, I=tema IdP, L=mapa y CSS, N=auth, O=dialogos, J=in-app, S=strict y marcadores, R=pendientes de codigo, W=escape del tema, Q=build y entrega):

| Paquete | Merge | Paquete | Merge |
|---|---|---|---|
| A | `ad82a46` | I | `180b75f` |
| B | `c77dc2a` | L | `f68d048`, `e75670a` |
| C | `1e5b37d`, `9c116da`, `b5e2673` | N | `a3876f6` |
| D | `ad63e95` | O | `3184e3d` |
| K | `4275d5a`, `a30ff25` | J | `7b10c5e` |
| E | `e26efa8`, `7d8b5ad` | S | `9790df4` |
| F | `d9fbf65` | R | `63213cd` |
| G | `edabdd9` | W | `a9c23ed` |
| H | `d87e198` | Q | `b672321` |

Las correcciones de las revisiones de codigo (seccion 8) y de las capturas entraron como merges adicionales (`Merge ... follow-up`, ver `git log --merges b8e4f4e..HEAD`): para quitar un paquete por completo hay que revertir tambien su seguimiento.

Los paquetes dependen unos de otros (p. ej. C y D usan los tokens de A, O usa `Sheet` de D), asi que revertir uno suele exigir revertir los que lo usan; no hay conflicto de archivos entre ellos.

## 11. Rollback de todo el PR y actualizacion del servidor

El PR #168 entro a `main` como un merge commit (`aa41f66`, padres `9e7257f` = main antes y `4b0bf17` = rama probada). Punto de restauracion de `main` antes del merge: la rama `backup/2026-11-13-before-mobile-phase` (`9e7257f`). La fase no trae migraciones de base de datos ni cambios de configuracion de Keycloak (el tema nuevo vive en `japan-trip-v2` y nada apunta a el), asi que revertirla no deja datos ni realm a medias.

### Revertir todo (sin reescribir la historia de `main`)

```bash
git switch main && git pull --ff-only
git switch -c revert/mobile-phase
git revert -m 1 aa41f66           # un commit que deshace todo el PR; despues, PR normal
```

Si hay que volver ya, sin pasar por el PR, el estado anterior esta intacto en `backup/2026-11-13-before-mobile-phase`; se compara con `git diff backup/2026-11-13-before-mobile-phase main --stat`. No se hace `push --force` a `main`.

Revertir solo un paquete: seccion 10 (`git revert -m 1 <merge del paquete>`).

### Actualizar el servidor (FRONTEND_MODE=selfhost)

```bash
cd ~/travelmap/deploy/selfhost
./scripts/update.sh --dry-run     # que haria: backup, pull, build, deploy, plan de Keycloak, smoke
./scripts/update.sh               # lo hace: backup -> git pull --ff-only -> deploy.sh -> smoke test (fatal si falla)
./scripts/status.sh               # estado de los servicios
```

No ejecutar `./scripts/keycloak-apply.sh` por esta fase (no hay cambios de Keycloak): `update.sh` ya imprime el plan en modo `--dry-run` y debe decir que no hay cambios.

Despues de actualizar, en un telefono: abrir la web, recargar una vez (el service worker nuevo se instala solo y la siguiente carga ya usa el precache nuevo) y pasar la lista de la seccion 7.

### Volver atras en el servidor

El commit al que volver es el que tenia el servidor ANTES de actualizar: lo dice la linea `Updated <antes> -> <despues>` que imprime `update.sh` (la actualizacion de esta fase fue `b39b9c5 -> aa41f66`). Si no se anoto: `git -C ~/travelmap reflog -5`. Cada `update.sh` ademas deja una copia en `deploy/selfhost/backups/<fecha-hora>/` (bases de datos, estado de Terraform y `.env`).

```bash
cd ~/travelmap && git checkout b39b9c5        # el commit anterior de ESTE servidor (ver arriba)
cd deploy/selfhost && ./scripts/deploy.sh     # reconstruye y recrea lo que cambie; no toca la base de datos
# para volver a seguir main despues: git checkout main && git pull --ff-only
```

La base de datos no se revierte sola (las migraciones solo avanzan). Esta fase no agrego ninguna (el servidor siguio en 29 migraciones); si algun dia hiciera falta restaurar datos, `./scripts/restore.sh` con la copia que `update.sh` tomo antes de actualizar.

Nota sobre `update.sh --dry-run`: en la actualizacion de esta fase su plan de Keycloak informo "Realm 'japan-trip' exists in Keycloak but not in Terraform state", y la ejecucion real, minutos despues, dio "No changes". No hubo que restaurar nada; si el aviso aparece en la ejecucion real y no solo en `--dry-run`, ahi si aplica 'Keycloak state lost' de `docs/SELF-HOSTING.md`.

### Imagen de Postgres de CI y del servidor

El CI usa `postgres:16.15-alpine` porque el `pg_dump` del runner es 16.15 y la 16.16 agrega una opcion `pg_attver` por columna que ese cliente imprime con un numero distinto en cada base (rompia la comparacion de esquemas de `upgrade-path.test.ts`). Para subir a 16.16: instalar `postgresql-client-16` 16.16 en el runner y cambiar la etiqueta en `.github/workflows/ci.yml`, las dos cosas juntas. `deploy/selfhost/docker-compose.prod.yml` usa la etiqueta flotante `16-alpine` (variable `POSTGRES_IMAGE`): fijarla en `.env` (`POSTGRES_IMAGE=public.ecr.aws/docker/library/postgres:16.15-alpine`) evita que una recreacion del contenedor cambie de version menor sin avisar.
