# WP-11: cola de cambios y sincronizacion

Paquete WP-11 de `PLAN.md`, sobre `WP-10-save-for-the-trip.md` (la base IndexedDB `travelmap-offline` y su camino de versiones). Hecho el 2026-11-19 sobre `main` en `61e0162b`. Filas de `COVERAGE.md`: U74, U114, U115, U123, N04, N05, N06. Evidencia de origen: F12, P11, `research/05` 3.3 y 4, decision 4 del dueno (geolocalizacion solo bajo gesto, calculada en el telefono, sin enviar).

## Que cambia

1. **Cola local de cambios** (`frontend/src/modules/changeQueue/`). Un cambio hecho en la pagina del viaje se guarda en IndexedDB antes de intentar enviarlo, y sale cuando la red responde: al abrir la pagina, con el evento `online`, al volver la pagina a primer plano o recibir el foco, con un temporizador de reintento y con el boton "Enviar ahora". No se usa Background Sync (Safari no lo tiene; el worker, ademas, no ve el token): el vaciado ocurre siempre en la pagina. Los cambios hechos y no enviados sobreviven a cerrar la pagina, a que el sistema descarte la pestana y a reiniciar el telefono (la cola no vive en memoria).
2. **Que pasa por la cola** (la lista cerrada): `activity.create` ("Anadir un lugar aqui"), `expense.create` (gasto rapido, solo el dueno) y `activity.update` ("Editar nota" de un lugar). El editor completo (`trip-edit.html`) NO pasa por la cola: sigue escribiendo directo con su propio aviso "No cierres la pestana" (ver "Que NO cubre").
3. **Hojas de dos toques en la tarjeta Hoy** (una sola fila de acciones rapidas bajo la lista del dia, cada accion una vez en la pagina): *Anadir un lugar aqui*, *Anadir un gasto*, *Editar nota* (del lugar "Siguiente"), *Compartir este lugar* y el interruptor *Mantener la pantalla encendida*. Solo aparecen donde la persona puede usarlas: *lugar* y *nota* piden el permiso `edit_content` (dueno y editores), *gasto* el permiso `owner_data` (dueno), *compartir* un lugar con enlace; un lector (viewer) no ve acciones que cambien el viaje. La fila vive en la tarjeta Hoy, es decir solo durante el viaje y en el dia de hoy: no se agrego un boton a la barra inferior ni a la cabecera.
4. **Una sola linea de estado** (`#change-queue`, `role="status"`): el unico lugar donde se escribe el numero ("2 cambios esperando para enviarse. Salen apenas vuelvas a tener conexion."; "Iniciá sesion para enviar 2 cambios."; "1 cambio esta en conflicto. Elegi que conservar."; "Se enviaron 2 cambios."). Debajo, un boton (Enviar ahora, o Iniciar sesion tras un 401), una fila por cambio con su estado en palabras (Esperando para enviarse / No enviado / En conflicto) y Descartar. La lista de hoy muestra los lugares y notas pendientes marcados "Esperando para enviarse"; la lista de la ciudad se actualiza cuando salen (la pagina vuelve a pedir el viaje). La linea de edad de la copia de WP-10 ("Copia guardada de hoy a las 21:40 - sin conexion") no repite el numero.
5. **Tarjeta "Cambio en conflicto"** con tres salidas para las notas: *Quedarme con la mia*, *Quedarme con la suya*, *Conservar las dos*. Reglas abajo.
6. **Idempotency-Key** en `POST` de gastos y de actividades (backend, cambio pequeno, abajo). `If-Match` en la edicion de notas.
7. **Geolocalizacion puntual** en "Anadir un lugar aqui", **Wake Lock opcional**, **Compartir** con la hoja del sistema (con copia del enlace de respaldo).
8. **Interruptor de build** `VITE_FEATURE_CHANGE_QUEUE` (abajo).
9. **Aviso al cerrar sesion**: con cambios sin enviar, "Cerrar sesion" pregunta antes ("Todavia no se enviaron 2 cambios. Si cerras sesion ahora, se borran de este telefono. ¿Cerrar sesion igual?"). Lee solo un contador por cuenta en `localStorage`, asi que una pagina que nunca uso la cola no carga nada.

## Esquema de la cola (base `travelmap-offline`, version 2)

`UPGRADES` en `src/modules/offlineTrip/store.ts` tiene ahora dos pasos. El paso 2 crea el almacen **`outbox`** (clave `id`, indice `sub`); una base v1 (la copia guardada de WP-10) conserva `saved` tal cual (probado con una base v1 real en el navegador: `mobile-change-queue.spec.ts`, "a v1 database ... keeps the saved trip"; y por unidad, que el paso 2 no toca `saved`). La conexion a la base la comparten `saved` y `outbox` (`appDbOpener()`); el nombre sigue atado a `clientState.ts` por un test.

| campo | contenido |
|---|---|
| `id` | UUID; es tambien la `Idempotency-Key` de un alta |
| `sub` | cuenta (sujeto de Keycloak): una entrada solo se lista y se envia con la sesion de esa cuenta |
| `tripId`, `target` | el viaje y los ids que pide la ruta (`destId`, `dayId`, `actId`) |
| `seq` | posicion (milisegundos por mil mas un contador): estrictamente creciente en el telefono |
| `kind` | `activity.create`, `expense.create`, `activity.update` |
| `payload` | el cuerpo de la peticion tal como lo envia el editor |
| `ifMatch` | version de la fila que la persona vio (`If-Match` de una edicion); `null` en un alta |
| `base` | los valores de los campos que se cambian, como la persona los vio (para la regla de conflicto) |
| `name` | el lugar al que se refiere, para las frases |
| `createdAt`, `attempts`, `nextAttemptAt` | cuando se hizo, envios intentados, cuando puede salir el proximo (backoff) |
| `state` | `pending`, `conflict`, `failed` |
| `error`, `theirs` | ultimo rechazo (`status`, `code`) y la fila del servidor en un conflicto |

No se guarda nunca un token (un test lo vigila). El envio en curso no tiene estado guardado: si la pestana se descarta a mitad de un envio, la entrada vuelve a estar `pending` y la clave hace inofensivo el segundo envio.

### Estados y transiciones

```
(hacer el cambio) --guardar en el telefono--> pending
pending --200/201--------------------------> (borrada)
pending --red caida / 5xx / 429 / 408------> pending, attempts+1, nextAttemptAt = ahora + 2 s * 2^(n-1) (tope 5 min, +-20 %), o Retry-After
pending --409 idempotency_in_progress------> pending, vuelve en 2 s
pending --401------------------------------> pending SIN CAMBIOS; la cola dice "Inicia sesion para enviar N cambios"; sigue tras iniciar sesion
pending --403 / 404 / 422 / otro 4xx-------> failed (con el motivo en palabras; Reintentar si tiene sentido; Descartar)
pending --409 / 428 en una edicion---------> regla de conflicto (abajo)
failed  --Reintentar-----------------------> pending
conflict --Quedarme con la mia / las dos---> pending (con la version del servidor en If-Match)
conflict --Quedarme con la suya / Descartar> (borrada)
```

Una entrada `failed` o `conflict` frena solo a las siguientes sobre **la misma fila** (otra nota, otro lugar y las altas siguen). Una caida de red o un 5xx cortan la pasada (no se martilla al servidor). Una sola pasada a la vez: un Web Lock (`navigator.locks`) entre pestanas, y un indicador en la pagina; un disparador que llega durante una pasada pide una pasada mas (hay un test para el caso de que llegue mientras la pasada termina).

### Reglas de conflicto (nunca se pisa nada en silencio)

Solo las ediciones llevan `If-Match`; un alta no puede chocar. Ante un 409 `stale_trip` en una nota, la pagina pide al servidor la fila y decide:

1. **Ya aplicado**: el servidor ya tiene el valor de la persona (el primer envio llego y solo se perdio la respuesta): la entrada se da por enviada.
2. **Otro campo**: lo que la persona cambio sigue igual que cuando lo vio (alguien cambio la hora, no las notas): se envia de nuevo sobre la version nueva; no se pisa nada de lo suyo.
3. **El mismo campo**: la entrada pasa a `conflict` con la version del servidor y aparece la tarjeta "Cambio en conflicto": las dos versiones una al lado de la otra (o en columna por debajo de 480 px) y tres botones, cada uno con su consecuencia escrita debajo: **Quedarme con la mia** (reemplaza sus notas; se envia sobre su version, porque la persona lo eligio), **Quedarme con la suya** (descarta la propia; no se envia nada), **Conservar las dos** (sus notas y, debajo, las tuyas; el "revisar las dos" mas honesto para un texto libre, sin fusion automatica). Se pidio "mantener la mia / la suya / revisar las dos": para notas, "revisar las dos" es ver las dos versiones en la tarjeta y poder conservarlas ambas.
4. **La fila ya no existe** (404): `failed` con "El lugar, el dia o el viaje se borro, asi que no hay donde ponerlo"; nunca se descarta en silencio.
5. **No se pudo preguntar al servidor**: se trata como caida de red (backoff), no como conflicto.

Los gastos son del propio dueno (ruta `/expenses`): sin conflictos entre companeros, solo reintentos con la clave.

## Backend: Idempotency-Key, migracion y reversion

- **Cabecera** `Idempotency-Key` (8 a 128 caracteres `A-Za-z0-9_-`; una malformada es 400 `invalid_idempotency_key`) en `POST /api/trips/:id/expenses` y `POST /api/trips/:id/destinations/:d/days/:day/activities`. Sin cabecera las rutas se comportan exactamente como antes.
- **Primera peticion con una clave**: se crea la fila, se guarda la respuesta (estado y cuerpo) con la clave durante **7 dias**. **La misma clave con la misma peticion** (mismo metodo, ruta y cuerpo canonico: el orden de los campos no importa): responde la respuesta guardada (mismo estado y cuerpo, cabecera `Idempotent-Replayed: true`) y no crea nada. **Otra clave**: otra alta. **La misma clave con otro cuerpo u otra ruta**: **422 `idempotency_key_reused`** y no escribe nada (decision: es un error del cliente, no un reintento; 409 queda para "la primera sigue en curso"). **Misma clave mientras la primera corre** (solo sin transacciones): 409 `idempotency_in_progress` con `Retry-After: 2`. Una respuesta que no es 2xx (por ejemplo el limite de gastos o un `transit_id` ajeno) se envia pero no se recuerda: la clave sirve de nuevo cuando se corrige. La repeticion va despues de la autenticacion y de los permisos: quien ya no puede escribir recibe 403/404, no la respuesta guardada. Las claves son de la cuenta (`user_id`): la misma cadena en otra cuenta es otra clave.
- **Atomicidad**: con `node-postgres` (el servidor propio) reclamar la clave, crear la fila y guardar la respuesta van en **una transaccion**: dos peticiones iguales a la vez se serializan por la clave unica (la segunda espera y repite) y una caida no deja nada. Con el driver HTTP de Neon (sin transacciones interactivas) se reclama primero y se rellena despues; un fallo del alta libera la clave; solo una caida en los milisegundos entre crear y guardar deja una clave `in_progress` hasta que caduca (7 dias). La auditoria estatica de `tests/system/neon-http.test.ts` admite esta segunda transaccion con la misma regla que la de `importTrip`: se abre solo si `detectAtomicity()` ve node-postgres.
- **Caducidad**: `expires_at = created_at + 7 dias`. Una clave caducada se ignora (y se reemplaza al reclamarla) y los reclamos borran de a 50 las caducadas con un indice, asi que no hace falta ningun trabajo programado. El borrado de cuenta borra las respuestas guardadas (llevan una copia de un lugar o un gasto) en la misma sentencia que el resto de la cuenta; ademas la tabla cae con la fila del usuario (`ON DELETE CASCADE`).
- **Migracion `0031_idempotency_keys.sql`** (solo hacia adelante, idempotente, compatible con PostgreSQL 16: CI usa 16 y el servidor 16.15): una tabla nueva `idempotency_keys(user_id, key, request_hash, status, response, created_at, expires_at)` con clave `(user_id, key)` y un indice por `expires_at`. No cambia ninguna tabla ni columna existente. El guarda de esquema (`schema-guard.ts`) la lista: un backend nuevo sobre una base sin migrar responde `503 schema_not_migrated` como con las demas migraciones.
- **Despliegue** (`deploy/selfhost/scripts/update.sh` / `deploy.sh`): la imagen del backend se reconstruye y `db:preflight` + `db:migrate` corren antes de arrancar (ya es el camino de siempre); no hay paso nuevo. **Reversion**: desplegar la imagen anterior del backend; la tabla es aditiva y la ignora (una imagen vieja no la lee ni la escribe), asi que no hace falta deshacer la migracion. Si se quiere borrar: `DROP TABLE idempotency_keys;` (no hay nada mas que la use). CORS permite la cabecera `Idempotency-Key` y expone `Idempotent-Replayed`.

## Durabilidad del almacenamiento

- `navigator.storage.persist()` se pide **solo despues de encolar un cambio** (o de guardar el viaje, WP-10), nunca al cargar (`requestPersistentStorage`, una vez por navegador).
- **Base llena o bloqueada**: el cambio no se guarda y la hoja lo dice con palabras ("Este telefono no tiene espacio, asi que el cambio no se guardo. Libera espacio y proba de nuevo." / "Este navegador no puede guardar cambios en el telefono") y queda abierta; nunca se pierde en silencio.
- **El navegador borro la base** (el usuario limpia datos, Safari tras 7 dias sin abrir una web no instalada, presion de espacio): se detecta de dos formas, y se dice ("Este telefono elimino 2 cambios sin enviar antes de que salieran. Volve a agregarlos."): (a) con la pagina abierta, la conexion recibe el cierre o el `versionchange`, se reabre, y si la base nueva esta vacia (`oldVersion` 0) habiendo entradas conocidas, es una perdida; (b) tras recargar, un contador por cuenta en `localStorage` (`travelmap.queue.count.<sub>`) dice cuantos cambios habia, y una base recien creada y vacia con el contador por encima de cero es una perdida. No se declara perdida si otra pestana envio los cambios (la base no es nueva) ni para quien nunca encolo nada. **Limite honesto**: si el navegador borra tambien `localStorage` (lo habitual en una limpieza total), la segunda via no tiene contador y no puede saberlo: la primera cubre solo lo que ocurre con la pagina abierta.
- **Pestana descartada o cerrada**: probado ("a change queued while the server is down waits, survives a reload", y el de aceptacion con el worker real).

## Sesion, cuentas y borrado

- **401**: la cola se conserva y no se toca (los intentos y el estado quedan igual); la linea dice "Inicia sesion para enviar N cambios" con un boton Iniciar sesion; tras iniciar sesion la pagina se carga, monta la cola y envia. Nada de la cola se borra por un 401 (un test lo vigila sobre el codigo de `client.ts` y `expireSession`).
- **Cierre de sesion voluntario** y **borrado de cuenta**: `clearUserStorage()` borra la base entera, la cola incluida, como en WP-10. Antes de un cierre voluntario con cambios pendientes se pregunta (arriba).
- **Cuentas**: cada entrada lleva su `sub`; se lista y se envia solo con la sesion de esa cuenta. Si otra cuenta inicia sesion en el mismo navegador tras un 401 de la primera, las entradas de la primera siguen ahi, invisibles y sin enviar para la segunda, hasta que la primera vuelva o cierre sesion (riesgo declarado abajo).

## Privacidad: geolocalizacion

- Solo se pide **al tocar "Usar mi ubicacion"** dentro de la hoja "Anadir un lugar aqui", una vez (`getCurrentPosition`, `maximumAge: 0`, 12 s de espera). Nunca al cargar, nunca con un temporizador, nunca en segundo plano; **no existe `watchPosition` en ninguna parte de la app** (un test recorre el codigo fuente). Solo `geo.ts` llama a `getCurrentPosition` (otro test).
- La hoja escribe **antes** de cualquier aviso del navegador: "Se utiliza una sola vez para poner un pin donde estas. No se guarda ni se envia." y "Si agregas el lugar, su pin se guarda con el, como un pin que marcas en el mapa." (la frase de motivo mas la que dice, sin ambiguedad, lo unico que sale).
- La lectura se calcula y se queda en el telefono: no se guarda, no va en una URL, ni en eventos de producto ni en `clientErrors`. Sale **solo como `lat` y `lng` del lugar nuevo, si la persona toca "Anadir lugar"** (el mismo dato que un pin marcado en el mapa); la precision ("a unos 18 m") solo se muestra. Si el cambio queda en la cola, las coordenadas estan en IndexedDB como parte del cambio pendiente, igual que el nombre.
- Denegada, no disponible, tiempo agotado o sin soporte: una frase con salida ("agrega el lugar por nombre" y el enlace "Buscar un lugar en el editor"); el lugar se puede anadir por nombre siempre. `Permissions-Policy geolocation=(self)` ya estaba (Caddy del servidor propio); no se amplia a terceros.
- **Compartir** envia solo el enlace de Maps que la pagina ya mostraba (nombre y coordenadas del lugar), por la hoja del sistema que elige la persona; sin la hoja, se copia el enlace. No sube nada a nuestro servidor. **Wake Lock**: solo mientras la persona lo enciende y la pagina esta visible; se suelta al ocultarla, se vuelve a pedir al volver, y si el sistema lo quita lo dice (la pantalla puede apagarse). Detectado por caracteristica: sin la API no se ofrece.

## Interruptor de build y reversion

- `VITE_FEATURE_CHANGE_QUEUE` (por defecto activo; `false`, `0`, `off`, `no` lo apagan), `src/modules/changeQueueFlag.ts`; en el servidor propio `FEATURE_CHANGE_QUEUE=false` en `deploy/selfhost/.env` y reconstruir el frontend (`./scripts/update.sh`; Dockerfile ARG, `docker-compose.frontend.yml`, `.env.example`, como `FEATURE_TODAY` y `FEATURE_OFFLINE_TRIP`). Apagado: sin seccion de cola, sin fila de acciones rapidas, sin geolocalizacion ni Wake Lock, no se pide el chunk de la cola ni se abre el almacen `outbox`, y la pagina es la de WP-10 (`tests/e2e/mobile-change-queue.spec.ts` con `CHANGE_QUEUE_FEATURE_OFF=1`). Las entradas ya guardadas en un telefono quedan en su base, sin enviarse, hasta que se vuelva a encender (o se cierre sesion).
- **No existe un servicio de flags en tiempo de ejecucion** en este proyecto (la app solo lee ajustes de build; no hay `config.json` ni endpoint de configuracion), y no se invento uno. El "interruptor remoto" de este paquete es, por tanto, apagar en `.env` y reconstruir el frontend en el servidor propio (minutos, sin tocar el backend); en GitHub Pages (el respaldo) es una reconstruccion del workflow con la variable. El backend es inerte sin clientes que envien la cabecera. Si se quisiera apagar sin reconstruir, haria falta una configuracion en tiempo de ejecucion: es una decision del dueno, no se hizo.
- **Revertir el paquete entero**: `git revert -m 1` del merge (frontend y backend en un PR); la tabla nueva queda sin uso (se puede dejar o borrar). Una base IndexedDB ya en v2 con el codigo anterior: el codigo de WP-10 abre la base por nombre y por version; **atencion**: al revertir, `DB_VERSION` vuelve a 1 y un navegador ya en v2 recibe `VersionError` al abrir (IndexedDB no baja de version): la copia guardada de WP-10 dejaria de abrirse en esos telefonos hasta que se borre la base (cerrar sesion la borra). Esto es un limite real de revertir un paso de esquema de IndexedDB; si se prevee, apagar el interruptor en lugar de revertir el codigo.

## Tamanos y medidas

Medido con el build de CI (`CI=true`, mismas variables que `ci.yml`), gzip:

| que | resultado |
|---|---|
| Chunk de la cola (carga perezosa, solo en la pagina del viaje, despues de pintarla) | `mount` 9274 B (motor, almacen, hojas, acciones, estado); area de texto `queue` 4388 B entre ingles y espanol (el espanol solo se pide en una pagina en espanol); `change-queue.css` ~1.2 KB |
| Entrada de `trip.html` (JS de arranque, gzip) | 90296 a 91990 B (+1694 B; techo 135000): el gancho de la tarjeta Hoy, la importacion perezosa, el refresco tras enviar |
| Entrada de las demas paginas | +650 a +700 B cada una (el ayudante de precarga de Vite pasa a ser un chunk propio de 1.4 KB en vez de vivir en el chunk de i18n, y el aviso de cierre de sesion de la barra, 205 B); trip-edit +1023 B |
| Total JS / CSS | 379585 a 396176 / 39252 a 40422 B (techos 383500 a 400200 y 39800 a 40900, nota fechada en `bundle-budget.json`: cada uno medido mas 1 % al siguiente 100) |
| Precache de instalacion y `SAVE_ASSETS` | sin cambio de contenido: el chunk de la cola entra en la lista de "Guardar para el viaje" porque es una importacion perezosa de `trip.html` (la calcula el plugin del build) |
| Una entrada en IndexedDB | ~450 B de JSON (un lugar con coordenadas); 50 entradas ~22 KB |
| 50 cambios en la cola (unidad, almacen en memoria) | todos salen en orden en menos de 2 s (`change-queue-sync.test.ts`, cota de la prueba; medido 15 ms); con 8 respuestas perdidas a proposito, ninguna clave se envia con efecto doble |
| 50 cambios en IndexedDB real (Chromium, `mobile-change-queue.spec.ts`) | 1126 a 1215 ms en 10 corridas (mediana ~1180) desde abrir la pagina hasta "Se enviaron 50 cambios" (anotacion `queue-50-ms`, con el servidor falso local; no es una cifra de usuario) |

## Pruebas

- **Backend** (`backend/src/routes/idempotency.test.ts`, 32 pruebas sobre Postgres real, mas `migrations.test.ts`, `schema-guard.test.ts`, `neon-http.test.ts`, `cors.test.ts`): alta y repeticion, el mismo cuerpo con campos en otro orden, otra clave, sin cabecera, mismo cuerpo distinto, otra ruta, claves por cuenta, clave malformada, una respuesta rechazada no se recuerda, repeticion con el viaje ya en su limite, cinco peticiones simultaneas, caducidad (se toma de nuevo) y barrido, TTL de 7 dias, viewer, perdida de acceso, la ruta sin transacciones (driver HTTP simulado), el borrado de cuenta, la migracion (sobre una base 0030 con datos, idempotente, `when` creciente).
- **Frontend unitarias**: `change-queue-sync` (almacen en memoria y servidor falso: orden, por cuenta, sin red, backoff, 429, forzar, **respuesta perdida sin duplicar**, 401 conserva todo y reanuda, los cinco casos de conflicto, las tres salidas, bloqueo por fila, rechazos, **50 cambios con fallos**, un cambio que llega durante una pasada), `change-queue-controller` (persistencia solo tras encolar, sobrevive a cerrar la pagina, base llena, **base borrada por el navegador** en las cuatro combinaciones, disparadores), `change-queue-send`, `change-queue-geo-wake`, `change-queue-ui` (lineas de estado en ingles y espanol, la linea unica, la tarjeta de conflicto, las tres hojas, la tarjeta Hoy con y sin cola, roles, compartir), `change-queue-misc` (interruptor y cableado, el cierre de sesion y el 401, ningun token, la cabecera), y `offline-trip-store` actualizado (v1 a v2).
- **e2e** `tests/e2e/mobile-change-queue.spec.ts` (proyectos `mobile` y `mobile-android`, build de produccion; 18 pruebas): alta en dos toques, **aceptacion con el worker real** (guardado, sin red, cerrar la pestana, reabrir sin red, vuelve la red: un solo POST), el servidor caido, la respuesta perdida, el 401, conflicto (tres salidas), base borrada (abierta y tras recargar), **base v1 a v2 con el viaje guardado**, **cola de 50 en IndexedDB real**, geolocalizacion (nada antes del toque, una lectura, sin `watchPosition`; denegada), gasto rapido, compartir y Wake Lock (y sin ellos), lupa (44 px, sin desborde a 390/320/195 px, hojas incluidas), espanol en oscuro con movimiento reducido, el aviso al cerrar sesion.

## Lupa mobile

1. **Recorrido**: en destino sin red, anadir un lugar o un gasto y verlo pendiente (N04, U114, U74, N05, N06). Anadir un lugar: abrir la hoja, escribir el nombre, tocar "Anadir lugar" (**2 toques y el nombre**, medido por el spec); con la ubicacion, 3 toques. Gasto: abrir, importe, "Guardar gasto" (2 toques y el importe; la moneda y la categoria quedan como la ultima vez; estimado).
2. **Zona del pulgar y teclado**: las acciones rapidas estan en la tarjeta Hoy (no en el tercio inferior: la barra fija de 56 px es de navegacion y una acción mas competiria con ella, principio 9); el boton primario de cada hoja esta en el pie fijo de la hoja, sobre el teclado (`--jp-kb`, la `Sheet` de WP-06), y el campo enfocado queda visible; el spec comprueba que el boton cabe en la pantalla a 390, 320 y 195 px.
3. **Estados**: carga lenta (la cola se monta despues de pintar el viaje; sin ella la tarjeta es la de WP-09), vacio (la seccion esta oculta), error (cada rechazo con su frase y su salida: Reintentar, Descartar, Iniciar sesion; la base llena y la base borrada dichas), sin red ("N cambios esperando... Salen apenas vuelvas a tener conexion"), sesion caducada ("Inicia sesion para enviar N cambios"; la cola se conserva).
4. **Alternativas y reflujo**: todo es un boton (no hay gestos nuevos); objetivos de 44 px y reflujo a 320 y 195 px sin desplazamiento horizontal con la cola y la hoja abiertas (spec); la tarjeta de conflicto pasa a una columna por debajo de 480 px; el interruptor de pantalla es un casillero de 24 px con etiqueta de 44 px.
5. **Datos del usuario**: lo escrito (nombres, notas, importes) y, con la ubicacion, las coordenadas del lugar, en IndexedDB por cuenta, sin token, borrado al cerrar sesion voluntario o borrar la cuenta; la lectura de ubicacion nunca se guarda ni se envia salvo como pin del lugar que la persona agrega (privacidad, arriba).
6. **Nada repetido**: el numero de cambios pendientes se escribe una sola vez (`#change-queue`); cada accion rapida una vez en la pagina (el spec cuenta botones por nombre); la linea de edad de la copia (WP-10) no repite el numero; no se toco la cabecera ni la barra inferior.
7. **Fila de `COVERAGE.md`**: U74, U114, U115, U123, N04, N05, N06.

## Que NO cubre

- **El editor completo** (`trip-edit.html`: ciudades, dias, hotel, tramos, reordenar, mover, borrar) no pasa por la cola: sus guardados siguen directos con su aviso y su borrador de sesion. Solo se enrutaron las tres operaciones de arriba. Tampoco la edicion ni el borrado de gastos, ni el borrado de lugares, ni editar un lugar creado y aun pendiente (la nota exige que el lugar exista en el servidor).
- **Una sola nota pendiente por lugar** (una segunda esperaria la version de la primera): la hoja lo dice.
- **Sin Background Sync**: si la pagina esta cerrada cuando vuelve la red, los cambios salen la proxima vez que se abre la pagina del viaje (no desde el dashboard ni desde otra pagina: solo la del viaje monta la cola).
- **"Mi ubicacion" como pin para compartir** (solo se comparte un lugar del viaje), `watchPosition`, distancias a la parada ("Cerca de mi"): no.
- Un interruptor **remoto en tiempo de ejecucion**: no existe en el proyecto (ver arriba).
- Cambios de colaboradores en vivo: la cola resuelve las colisiones al enviar; no hay notificaciones push.
- Abrir el editor sin red (`SAVE_PAGES` de WP-10 no incluye `trip-edit`: +109 KB gzip): no se agrego.

## Riesgos y no verificado

- **Riesgo declarado**: tras un 401 las entradas quedan legibles en ese navegador por quien lo use (igual que la copia de WP-10); un cierre de sesion voluntario las borra y avisa. En un telefono compartido, si otra cuenta entra tras un 401 de la primera, sus entradas siguen ahi sin enviar hasta que la primera vuelva o cierre sesion.
- **No verificado**: telefonos reales (iOS y Android); la expulsion de IndexedDB por iOS tras 7 dias y por presion de espacio (se simula borrando la base; la via de contador no puede detectar un borrado que tambien limpie `localStorage`); el aviso de geolocalizacion real (el e2e concede o simula el permiso, no ve el aviso del sistema), la precision en interiores y la hoja de compartir real; el Wake Lock real (se simula la API); conflictos con companeros reales contra un backend vivo (el servidor falso aplica las mismas reglas de `If-Match` y de `Idempotency-Key`, y el backend tiene sus propias pruebas contra Postgres, pero no se probo la pila completa con dos cuentas); la ruta con el driver HTTP de Neon contra Neon (se simula quitando las transacciones sobre node-postgres); WebKit: la cola no esta en el reparto del job `e2e-webkit` (los specs `mobile-*` nuevos corren solo en `mobile` y `mobile-android`, Chromium); en WebKit local el Keycloak simulado no inicia sesion en la secuencia de WP-10, y esto sigue sin diagnosticar del todo (ver el PR), asi que el comportamiento de IndexedDB y de la cola en Safari NO esta probado.
