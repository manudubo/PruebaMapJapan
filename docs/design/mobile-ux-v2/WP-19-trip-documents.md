# WP-19: Documentos del viaje en el telefono

Entradas, codigos QR, PDF y confirmaciones de reserva, guardados **solo en el telefono**. Decision 7 de `PLAN.md` (adjuntos locales, despues de WP-11) y `research/05-platform-and-in-trip.md` secciones 3.2, 4 y 5.4: en el mostrador es lo critico y hoy no hay donde ponerlo. Subirlos al servidor exigiria un diseno de cifrado, retencion y borrado de cuenta que no se justifica: **no hay subida, no hay cambio de backend**.

## Que cambio

- **Pagina del viaje**: seccion "Documents" al final de la pagina, junto al panel de WP-10 y con el mismo lenguaje visual. Un solo boton "Add document" (44 px, un selector de archivos `image/*,application/pdf`, sin `capture`: en iOS ofrece Fototeca, Tomar foto y Elegir archivo; se puede elegir varios). Cada fila: "Open" (toda la fila) y "Details" (hoja con nombre, dia del viaje, "Save" y "Remove from this phone"). Quitar un documento no pide confirmacion: lo dice y ofrece "Undo" (los bytes quedan en memoria hasta el proximo cambio). Estado vacio con una sola accion. Texto fijo "Only on this phone. Not uploaded, not synced and not part of the saved trip."
- **Tarjeta Hoy**: UNA entrada "Documents (N)" solo si N > 0, en la fila de acciones rapidas de WP-11 (o en una fila propia si la cola esta apagada o no cargo). Abre la hoja existente con los documentos del dia primero ("For today") y luego el resto. No hay boton de agregar ahi (principio 9).
- **Visor**: imagenes en la propia pagina, pantalla completa sobre blanco, al ancho de la pantalla, zoom con dos dedos del navegador, "Close" grande abajo (zona del pulgar; la X de la hoja se oculta), y la linea "To scan a QR, raise your screen brightness." (solo texto: un navegador no puede cambiar el brillo). PDF: se abre la ventana dentro del toque (antes de leer los bytes) y se apunta a un `blob:`; si el navegador la bloquea, la hoja ofrece "Open PDF" (un enlace real) y "Download". Las URL `blob:` se revocan al cerrar o a los 60 s. Las imagenes se leen como `data:`, que el CSP de la pagina ya permite: **el CSP no cambia**.
- **Cerrar sesion** (extiende la advertencia de WP-11, sin un segundo sistema de dialogos): si el contador local dice que hay documentos, abre una hoja `alertdialog` con "Cancel" enfocado y "Sign out and remove"; un solo mensaje cuando tambien hay cambios sin enviar ("Signing out removes 3 changes that were not sent and 2 documents from this phone. They are not saved anywhere else."). Sin documentos nada cambia (sigue el `confirm` de WP-11). La pregunta vive en un chunk lazy (`auth/signOutAsk.ts`).
- Idiomas: area `tripDocs` en ingles y espanol (voseo), sincronizados por el compilador.

## Esquema v3 (IndexedDB `travelmap-offline`)

Un paso nuevo en `UPGRADES` (`modules/offlineTrip/store.ts`), sin tocar los anteriores: v1 `saved`, v2 `outbox`, **v3 `documents` + `docblobs`**, ambas con `keyPath: 'key'` = `<sub>/<tripId>/<docId>`.

| almacen | contenido |
|---|---|
| `documents` | metadatos chicos: `label`, `kind` (`image`/`pdf`), `mime`, `size`, `day` (`YYYY-MM-DD` o null), `addedAt`. La lista solo lee este almacen |
| `docblobs` | `{ key, blob }`: los bytes originales, leidos de a uno al abrir. Si el motor no acepta un `Blob` en IndexedDB (el WebKit de Linux de Playwright lo aborta sin motivo; iOS antiguos tuvieron fallos parecidos) se guarda `{ key, buffer, type }` con los mismos bytes y se lee de vuelta como `Blob`; un navegador lleno no se reintenta |

Alta y baja tocan los dos en **una** transaccion (nunca queda medio archivo). Un telefono con v2 conserva el viaje guardado y la cola (prueba: `trip-docs-store.test.ts`, "a phone with a v2 database keeps...", con una IndexedDB en memoria `tests/helpers/fakeIdb.ts`). Los datos por cuenta se separan por el prefijo de la clave; el primer archivo de una cuenta borra los de otra (un dueno a la vez, como el viaje guardado).

## Topes (en bytes, antes de escribir)

15 MB por archivo, 60 MB por viaje, 100 MB por cuenta en el telefono. Las imagenes **no se recodifican** (un QR debe seguir siendo legible): se guardan los bytes originales como `Blob`. SVG se rechaza (puede llevar script).

## Reglas de privacidad y de perdida de datos

1. Solo en este telefono: sin subida, sin sincronizar, no entra en la copia del viaje guardado, ni en exportaciones, no se envia a ningun lado y no se escribe en registros. Prueba de guardia: `trip-docs-wiring.test.ts` (sin `fetch`, sin `XMLHttpRequest`, sin beacon, sin `console`, nada en `offlineTrip/`, ni en `sw.js`, ni en `backend/`) y `mobile-trip-docs.spec.ts` (ninguna peticion que no sea GET).
2. localStorage guarda **solo un numero** por cuenta (`travelmap.docs.count.<sub>`), para preguntar antes de cerrar sesion sin abrir IndexedDB y para detectar que el navegador vacio la base. Nunca nombres ni tipos. Esta bajo `USER_STORAGE_PREFIXES`.
3. Cerrar sesion a proposito y borrar la cuenta borran la base entera (ya lo hacian), y ahora el cierre **pregunta antes**. Una sesion caducada (401) **los conserva** (misma persona, mismo dispositivo). "Remove saved copy" de WP-10 **no** los borra (prueba en unitario y en e2e).
4. `navigator.storage.persist()` se pide **una vez, justo despues del primer archivo agregado** (nunca al cargar) y la pagina dice con palabras si el navegador acepto o no. Si el navegador vacio la base (contador > 0, base nueva y vacia): "This phone removed your documents. Add them again."
5. Un lector o editor de un viaje ajeno puede agregar sus propios documentos a ese viaje, localmente (clave por cuenta y viaje). La pagina publica (enlace) no muestra nada de esto.
6. Con el interruptor apagado los documentos que ya hay quedan intactos en la base (y vuelven al encender); un cierre de sesion voluntario igual borra la base.

## Estados

| situacion | que dice la pagina |
|---|---|
| Sin documentos | "No documents yet." y un boton "Add document" |
| Agregando | "Adding..." (boton `aria-disabled`, region `role=status`) |
| Agregado | "Added N documents. They stay only on this phone." + uso "This trip uses X of 60 MB. This phone uses Y of 100 MB..." |
| El navegador acepto conservar / no | "Your browser agreed to keep these documents on this phone." / "Your browser did not promise to keep these documents. It may remove them... Keep the original in Photos or Files too." |
| Tipo no admitido, vacio | `"x" is not a photo, a screenshot or a PDF, so it was not added.` / `is empty` |
| Archivo mayor de 15 MB | `"x" is bigger than 15 MB... Choose a smaller file, or take a screenshot of the ticket.` |
| Tope de viaje o de cuenta | `was not added: this trip already holds close to 60 MB...` / `...100 MB...` y que quitar |
| Navegador lleno (`QuotaExceededError`) | `was not saved: this phone has no room left. Free some space... or remove a document` |
| Almacenamiento bloqueado (privado) | seccion con el aviso y sin boton Agregar |
| Archivo ilegible (nube) | `could not be read. If it is in the cloud, download it to the phone first` |
| Quitado | `Removed "x" from this phone.` + Undo (foco en Undo) |
| Undo que ya no cabe | el mensaje del tope correspondiente |
| El navegador borro todo | "This phone removed your documents. Add them again." |
| Imagen que el navegador no decodifica (HEIC fuera de Safari) | "This browser cannot show this image. Use Download..." |
| PDF bloqueado | "Your browser did not open the PDF. Use Open PDF, or Download." |

## Lupa mobile (7 puntos)

1. Zona del pulgar: "Add document" y las filas al final de la pagina; el visor tiene "Close" de 56 px abajo; la hoja de detalles tiene sus acciones en el pie fijo.
2. Estados: tabla anterior; cada uno en palabras, nunca solo color o simbolo.
3. Reflujo: probado a 390, 320 y 195 px (sin desborde horizontal, objetivos >= 44 px) en espanol, oscuro y movimiento reducido.
4. Nada repetido: Add solo en la seccion; la tarjeta Hoy solo abre; Open solo en la fila; Close una vez en el visor.
5. Teclado, foco y lector: etiquetas visibles, `role=status` y `role=alert`, foco devuelto al origen, `alertdialog` con Cancel enfocado.
6. Fuera de linea: todo es local; prueba de aceptacion en frio sin red con el service worker real.
7. Cobertura: filas N20 a N23 de `COVERAGE.md` y la Ola E de `DEVICE-CHECKLIST.md`.

## Tamanos medidos (build tipo CI, gzip nivel 9)

- Pagina del viaje (`trip.html`, JS hasta la primera carga): 92577 B antes, 92844 B despues (+267 B: el interruptor y un `import()` dinamico). CSS de la pagina sin cambio.
- Cabecera de todas las paginas (guardia de cierre de sesion): index +110 B, profile +107 B, recover +110 B, dashboard +114 B.
- Lazy: chunk del modulo ~6.9 KB, catalogos en/es ~1.6 KB cada uno (el espanol solo se baja en una pagina en espanol), hoja de cierre de sesion 0.6 KB, CSS 1.0 KB.
- `bundle-budget.json`: `totalJs` 421700 a 433100 y `totalCss` 43500 a 44500 (medido +1 %, nota con fecha). Ningun tope por pagina cambio.

## Interruptor y reversion

`VITE_FEATURE_TRIP_DOCS` (por defecto encendido): `FEATURE_TRIP_DOCS=false` en `deploy/selfhost/.env` y `update.sh` reconstruye el frontend. Apagado: sin seccion, sin entrada en Hoy, sin aviso de documentos al cerrar sesion; los documentos ya guardados siguen intactos en la base. Reversion del codigo: un PR, `git revert -m 1 <merge>`. **Advertencia honesta**: IndexedDB no baja de version. Un telefono que ya abrio la base en v3 y recibe codigo que pide v2 recibe un `VersionError`: el viaje guardado y la cola de cambios (que usan la misma base) dejan de abrir en ese telefono hasta que se borra la base (cerrar sesion a proposito, o borrar los datos del sitio) o vuelve el codigo con v3. Por eso la salida segura despues de publicar es el **interruptor** (`FEATURE_TRIP_DOCS=false`), que no toca la base. Si hiciera falta quitar el codigo de verdad, la reversion debe conservar el paso v3 de `UPGRADES` (revertir todo menos esa linea) o agregar un paso v4 vacio. Antes de que alguien lo use en produccion la reversion simple no tiene este problema.

## Lo que NO cubre

- Sin sincronizacion entre dispositivos y sin copia en el servidor: si el telefono se pierde o el navegador borra los datos, los documentos se pierden (se dice).
- Sin OCR ni lectura del QR: es una imagen que se muestra.
- Sin control del brillo (los navegadores no pueden): solo la linea de texto.
- Solo dias con fecha del viaje; sin dias sin fecha.
- WebKit (motor del Playwright de Linux, `MOBILE_ENGINE=webkit`): 7 de 11 casos pasan (agregar, visor, Details/Undo, Today, cierre de sesion, idiomas y reflujo); no pasan el PDF en ventana (la ventana queda en `about:blank` en WebKit sin visor de PDF), el enlace publico (`Loading trip...` en WebKit con este fixture, ajeno a este paquete) y la prueba en frio sin red (el emulador sin red de WebKit no alcanza al worker, como dice la cabecera de `mobile-offline-trip.spec.ts`). Lo que WebKit si mostro: no acepta un `Blob` en IndexedDB, de ahi el respaldo con `ArrayBuffer`.
- No probado aqui: selector real de iOS, Tomar foto, PDF en Safari y en la PWA instalada, desalojo del almacenamiento tras dias en segundo plano, `Blob` en IndexedDB en iOS real (`DEVICE-CHECKLIST.md`, Ola E).
- El contador de cerrar sesion puede quedar desactualizado si el navegador borra la base sin que la pagina lo vea; entonces la pregunta menciona documentos que ya no estan (inofensivo).
