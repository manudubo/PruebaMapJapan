# 06 Resiliencia: tiles del mapa, copia de seguridad fuera del servidor y aviso de caida

Rama `wp/v5-d-resilience`. Origen: auditoria v5, tres hallazgos de un solo servidor detras de Tailscale Funnel.
Fecha de la investigacion: 2026-12-09 (paginas leidas ese dia; lo no leido se marca SIN VERIFICAR).

## 1. Tiles: evidencia

### 1.1 Politica de tiles de OpenStreetMap (https://operations.osmfoundation.org/policies/tiles/)

Lo que dice hoy (citas literales):

- "Heavy or inappropriate use harms others' ability to edit and view the map." Uso exacto de `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
- Derecho a bloquear: "We may block access, without notice, if your usage degrades the service." Los servicios comerciales o que piden donaciones pueden perder el acceso en cualquier momento.
- Descarga masiva: "Bulk downloading is any pre-emptive fetching of tiles other than those a user is actively viewing." El uso offline **no** esta permitido en este servidor.
- Cache: respetar `Cache-Control`/`Expires`/`ETag`; si no se pueden leer, "cache each tile for at least 7 days"; nunca mandar cabeceras `no-cache` por defecto.
- `User-Agent` claro que nombre la app (en navegador lo pone el navegador) y `Referer` valido (no poner una `Referrer-Policy` restrictiva).
- Atribucion clara en el mapa, abajo a la derecha, no escondida tras un boton.

Consecuencias para TPlan: el uso actual (un usuario mirando su mapa, atribucion visible, sin precarga, el service worker no guarda tiles) cumple. El riesgo no es de cumplimiento hoy, es **de dependencia**: la politica permite bloquear "sin aviso" si el uso crece, y cualquier funcion futura de viaje guardado offline con estos tiles seria una violacion expresa.

### 1.2 OpenFreeMap (https://openfreemap.org/ y /tos/)

- Instancia publica "sin limites en vistas de mapa ni peticiones", sin registro, sin claves API, sin cookies; uso comercial permitido.
- Descargas offline: como maximo 3.000 tiles y 50 MB, 4 peticiones en paralelo, `User-Agent` propio. Mas que eso: contactar al proyecto.
- Atribucion obligatoria (OpenFreeMap opcional; OpenMapTiles y OpenStreetMap, no). Ya implementada en `VECTOR_TILE_PROVIDER`.
- Terminos: "completely free service provided 'as-is,' with no warranties"; "may discontinue the Site at any time without notice". **Sin SLA.** Cloudflare actua de CDN.
- Autoalojamiento soportado (todo el montaje de produccion es open source).
- Es **vectorial** (MapLibre GL). El mapa de la app es Leaflet raster; el camino vectorial esta medido en `V4-09-map.md` (3 veces mas lento al primer pintado en SwiftShader, ~445 KB gzip perezosos) y quedo "no ahora".

### 1.3 Protomaps / PMTiles autoalojado (https://docs.protomaps.com/)

- `pmtiles extract` (docs/pmtiles/cli): crea un archivo menor a partir de uno mayor, local o remoto (URL HTTP o bucket), con `--bbox=MIN_LON,MIN_LAT,MAX_LON,MAX_LAT` o `--region=region.geojson`, y `--maxzoom`. Extraer la piramide completa 0..maxzoom hace pocas peticiones al origen.
- Basemap (docs/basemaps/downloads): "A full planet file is roughly 120 gigabytes, including zoom levels from 0 to 15". Producto bajo ODbL, atribucion a OpenStreetMap obligatoria; la pagina **desaconseja el hotlinking** ("URLs may change") y recomienda copiar el tileset a almacenamiento propio. Las builds diarias estan en `maps.protomaps.com/builds`.
- Servir (docs/deploy): Caddy con el plugin `pmtiles_proxy` sirve Z/X/Y desde un archivo o bucket; `pmtiles serve` necesita proxy inverso para SSL. La pagina no da snippet de CORS ni de nginx (lo dice expresamente).
- Un `.pmtiles` es un unico archivo leido con peticiones `Range`: cualquier servidor estatico que soporte `Range` (Caddy `file_server` y nginx lo hacen por defecto) sirve para un cliente MapLibre con el protocolo `pmtiles`, sin plugin.

### 1.4 Tamano de una extraccion regional (SIN VERIFICAR)

No se descargo ninguna extraccion (la unica cifra medida en esta investigacion es la del planeta: ~120 GB a z0-z15). Orden de magnitud esperado, a confirmar: una ciudad (bbox de Kyoto o Tokyo) del orden de decenas a pocos cientos de MB; Japon completo del orden de 1 a 2 GB. Medirlo es barato antes de decidir: `pmtiles extract` sobre la build diaria con el bbox del viaje y `--maxzoom=14`; la salida real es la unica cifra valida. Ancho de banda: sale por Funnel, asi que conviene un maximo de zoom bajo y cache HTTP larga.

## 2. Recomendacion

1. **Produccion se queda en `tile.openstreetmap.org`.** Ningun proveedor publico alternativo es claramente mejor *para un mapa raster de Leaflet*: OpenFreeMap es vectorial (otro camino, otro coste, ya evaluado y diferido) y tampoco da SLA; el resto de rasters sin clave que se probaron antes (CartoDB) ya devuelven un placeholder. No hay prueba que justifique cambiar el valor por defecto, y la regla del encargo era no cambiarlo sin ella.
2. **No se anade cadena de respaldo entre proveedores publicos.** Un respaldo "si falla X pide a OSM" solo traslada la carga al servidor cuya politica es el riesgo, y un respaldo a otro publico exigiria que su politica lo permita (OpenFreeMap solo ofrece vectorial). Cuando el origen propio caiga, el comportamiento actual (aviso `map.imageryFailed`, marcadores siguen) se mantiene.
3. **Paso implementado, el mas seguro y util**: el proveedor de tiles se elige en la build con `VITE_TILE_PROVIDER=osm|selfhost` (+ `VITE_TILE_URL` para `selfhost`). Con ello el dia que OSM bloquee o el uso crezca, el dueno cambia **una variable y reconstruye**, sin tocar codigo. La CSP sale de la misma funcion (`resolveTileProvider` en `frontend/src/data/tiles.ts`), el service worker nunca guarda tiles (nueva regla por forma de URL Z/X/Y, valida para cualquier host), la atribucion de OSM sigue visible y el filtro oscuro es el mismo.
4. **Si el uso crece**: servir tiles propios (seccion 4). Para el mapa raster actual hace falta un servidor Z/X/Y raster; para el mapa vectorial (prototipo `?map=vector`) basta el `.pmtiles` por Range. Esa ruta cambia riesgo de politica por operacion propia (disco, ancho de banda por Funnel).

## 3. Lo implementado

| Pieza | Cambio |
|---|---|
| `frontend/src/data/tiles.ts` | `resolveTileProvider(id, url)` pura y estricta; `TILE_PROVIDER` ahora sale de la build. Rechaza (la build falla) id desconocido, URL sin `{z}{x}{y}`, `{s}`, `http`, URL sin esquema (`//host`), claves o tokens en la URL, credenciales, hosts de la lista "necesita clave" y hosts que romperian la CSP |
| `frontend/build/cspPlugin.ts` | `img-src` se deriva del proveedor elegido (`tileProviderFromEnv`); por defecto la cadena es identica byte a byte (test existente de la politica exacta). La build falla si el valor no es valido |
| `frontend/build/optionalEnv.ts` | `VITE_TILE_PROVIDER` y `VITE_TILE_URL` declaradas (test que las iguala con `src/`) |
| `frontend/public/sw.js` | `isTileUrl`: cualquier URL con forma `/z/x/y.(png/jpg/webp/pbf/mvt)` va solo a red, para el host que el dueno configure |
| `frontend/tests/tile-provider.test.ts` | Seleccion, CSP derivada, 10 casos rechazados, regla del SW |

Valor por defecto: sin variables todo es igual que antes (OSM). No se toco el filtro oscuro, la atribucion ni `NETWORK_ONLY_DOMAINS`.

## 4. Lo que tiene que hacer o decidir el dueno

### 4.1 Interruptor de una linea (si OSM bloquea o el uso crece)

Con un servidor de tiles raster propio (tileserver-gl, un directorio de PNG, `pmtiles_proxy` de Caddy sobre un `.pmtiles` raster) en el mismo origen:

```
# deploy/selfhost/.env o el entorno de la build del frontend
VITE_TILE_PROVIDER=selfhost
VITE_TILE_URL=/tiles/{z}/{x}/{y}.png        # mismo origen: no abre ningun host nuevo en la CSP
# o https://tiles.tudominio.org/{z}/{x}/{y}.png (ese host entra en img-src)
```

Reconstruir y desplegar el frontend como siempre (`cd ~/travelmap && ./deploy/selfhost/scripts/deploy.sh`). Volver a OSM: borrar las dos variables y repetir.

### 4.2 Archivo PMTiles propio (camino vectorial, ver V4-09)

```
# 1. medir primero (no escribe nada util si el bbox es enorme); bbox de ejemplo: Kyoto
pmtiles extract <URL de una build diaria de maps.protomaps.com/builds, SIN VERIFICAR el nombre exacto> kyoto.pmtiles --bbox=135.60,34.90,135.90,35.10 --maxzoom=14
ls -lh kyoto.pmtiles

# 2. copiarlo a un directorio que sirva el proxy, p. ej. ~/travelmap/deploy/selfhost/tiles/
```

Caddy (sirve `Range` de serie; mismo origen, sin CORS). Fragmento para el sitio del frontend:

```
handle_path /tiles/* {
    root * /srv/tiles
    file_server
    header Cache-Control "public, max-age=86400"
}
```

nginx equivalente:

```
location /tiles/ {
    alias /srv/tiles/;
    add_header Cache-Control "public, max-age=86400";
    # nginx atiende Range en archivos estaticos por defecto
}
```

Hay que montar `/srv/tiles` en el contenedor del proxy (`docker-compose.prod.yml`); eso no se hizo aqui porque no hay decision de adoptarlo. El cliente vectorial con el protocolo `pmtiles` (en vez de la TileJSON de OpenFreeMap) tampoco esta escrito: es el siguiente paso si se decide D2 de `V4-09-map.md` hacia "PMTiles propio". Respeta la ODbL: atribucion a OpenStreetMap.

### 4.3 Decisiones abiertas

- Si algun dia se quiere "viaje guardado con mapa offline", con tiles propios la regla de CLAUDE.md "nunca cachear tiles en el SW" tendria que reescribirse solo para tiles propios (D3 de V4-09). Con los tiles de OSM sigue prohibido por su politica.
- Hosting del `.pmtiles`: espacio en disco y ancho de banda por Funnel.

## 5. Copia fuera del servidor y aviso de caida

- `status.sh` avisa (WARN, no falla) cuando `BACKUP_RCLONE_REMOTE` esta vacia o la ultima copia tiene mas de 36 h (`BACKUP_MAX_AGE_H`), con el comando exacto. Corregir: `cd ~/travelmap/deploy/selfhost && rclone config`, poner `BACKUP_RCLONE_REMOTE=<remoto>:travelmap-backups` en `.env`, `./scripts/backup.sh`. Recordar que la copia remota no se rota (retencion de 14 dias o menos en el remoto, por la promesa de la pagina de privacidad).
- Aviso de caida: `scripts/healthcheck-ping.sh` + units de ejemplo. Un monitor externo gratuito (healthchecks.io, o un monitor "push" de Uptime Kuma) avisa cuando los pings **dejan de llegar**, que es lo que pasa si el servidor, Docker o el Funnel caen. El script comprueba la URL publica (`<API_PUBLIC_URL>/health/ready`) y manda `/fail` si responde mal. Nada se instala solo, ninguna URL ni secreto esta en el repositorio. Detalle y pasos en `docs/SELF-HOSTING.md` ("Uptime alert").
- Limite honesto: el script corre en el mismo servidor. Detecta "el servidor o la red cayeron" por ausencia de ping, y "el Funnel no responde desde aqui" por el chequeo; **no** detecta un fallo del Funnel que solo se vea desde fuera (para eso, un monitor HTTP externo de healthchecks.io/UptimeRobot sobre la URL publica, que tambien es gratis y se documenta como opcion B).
