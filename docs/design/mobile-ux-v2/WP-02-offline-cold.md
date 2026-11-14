# WP-02: offline en frio honesto

Estado: paso 1 hecho (guion en linea), paso 2 (precachear los chunks de entrada) **no se hizo, por numeros**. Evidencia de origen: `research/04`, D-04. Filas de `COVERAGE.md`: U113 y U115.

## Que cambia

- `frontend/build/bootGuardPlugin.ts` inyecta un `<script>` en linea en `dashboard.html`, `trip.html` y `trip-edit.html` (una sola fuente, no tres copias). CSP: `cspPlugin` ya calcula el hash de cada script en linea del HTML final, asi que `script-src` sigue sin `'unsafe-inline'`.
- Senal de "la pagina arranco": `body.ready`, que los tres modulos ya ponen (dashboard y trip al terminar `init()`, el editor al abrir o al mostrar el estado de "sin servicio de acceso"). El guion no toca los modulos.
- Disparadores (todos se cancelan con `body.ready`): sin red y fallo un script o una hoja de estilo, a 1 s; sin red y sin arrancar a 3.5 s; con red y sin arrancar a 8 s.
- Sin red: alerta "No connection / This page is not available offline because it was not opened before." (es: "Sin conexion / Esta pagina no esta disponible sin conexion porque no la abriste antes."), boton Try again (recarga) y enlace a Home; reemplaza la pagina. Con red y lento: bloque `role="status"` "This is taking longer than usual" sobre el esqueleto, que se queda.
- Desaparece solo cuando el modulo pone `body.ready`. En una carga sana no agrega nada al DOM (dos temporizadores y un oyente de errores): sin CLS ni parpadeo, 0 peticiones nuevas.
- Textos: minicatalogo en/es dentro del script (el catalogo es un modulo y puede ser lo que fallo). Idioma como `src/i18n/locale.ts`; los botones reusan las palabras del catalogo (`common.tryAgain`, `tripPage.backToHome`); un test lo ata.

## Medido (Chromium 1243, build de produccion, 3 corridas donde se indica)

| que | resultado |
|---|---|
| Pagina nunca abierta, sin red, worker controlando: mensaje visible desde `goto` | trip 1.52-1.58 s, trip-edit 1.52-1.58 s, dashboard 1.59 s (presupuesto del criterio: 4 s) |
| `body.ready` en carga sana, 3G (1.6 Mbps, 300 ms) + CPU 4x | dashboard 2.8 s, trip 3.3 s, trip-edit 4.9 s |
| `body.ready` en carga sana, 3G lento (400 kbps, 400 ms) + CPU 6x | dashboard 4.9 s, trip 5.7 s, trip-edit 9.3 s |
| `body.ready` sin red desde la cache, CPU 6x | dashboard 0.39 s, trip 0.77 s |

Por que 8 s con red: es 1.6 veces el peor caso de 3G + 4x (4.9 s). Solo el editor en 3G lento + CPU 6x (9.3 s) pasaria de 8 s, y alli el bloque es veraz ("tarda mas de lo habitual") y se retira solo al llegar. Sin red el fallo se conoce de inmediato (la peticion falla), por eso 1 s de gracia tras el error; 3.5 s es el respaldo si no llega ningun evento de error, y una carga sana sin red tarda menos de 1 s incluso con CPU 6x.

## Paso 2: precachear los chunks de entrada (no se hace)

Precache actual medido en el build de este paquete (la suma que mide `sw-precache-budget.test.ts`, gzip por archivo): **221 543 B (216.4 KiB) antes**, contra el techo de 204 800 B del test. Con el guion en linea: **226 391 B (221.1 KiB)**, +4 848 B (cada HTML crece ~1.6 KB gzip, 0 archivos nuevos). El test ya fallaba antes con `SW_BUDGET_DIST=dist` (no corre en el CI, que no define esa variable, como dice `HANDOFF.md`).

Costo extra de precachear lo que cada pagina pide y no esta ya en el nivel 1 (gzip): trip +27.1 KB, dashboard +22.4 KB, trip-edit +67.4 KB (leaflet 43 KB entre ellos). No cabe sin subir el techo, y el dueno prefiere un mensaje honesto a un precache mayor. Recomendacion: dejar el nivel 2 como esta; el contenido sin red de una pagina nunca abierta llega con WP-10 (guardar para el viaje), que puede cachear esos chunks a peticion del usuario y no en cada instalacion.

## Pruebas

- Unitarias: `frontend/tests/boot-guard.test.ts` (script tal como se publica, en jsdom; plugin; hash CSP; palabras).
- e2e: `tests/e2e/mobile-offline-cold.spec.ts` (proyecto `mobile`, worker real): (a) mensaje en trip, editor y dashboard nunca abiertos, en <= 4 s, con Try again y Back to home; en es; (b) trip abierto una vez recarga sin red con su contenido (copia guardada) y sin guion; (c) dashboard sin red con su mensaje y Retry; (d) de vuelta en linea, Try again carga la pagina; con red y lento; carga sana sin guion tras agotar los temporizadores.
- `tests/e2e/mobile-offline.spec.ts` no se toco (solo afirma que existe `#main-content`). Si WP-00 ya fusiono su `test.fail` para este defecto, quien fusione segundo debe quitar esa anotacion: el defecto ya no existe.

## No verificado

iPhone y Android reales (el worker de iOS y su politica de almacenamiento se comportan distinto); WebKit local se corrio con el motor del contenedor, ver el reporte del PR. Sin cambios para `profile.html`: su `body.ready` se pone al final de varias esperas de red, asi que un guion igual mostraria el aviso de lentitud en cargas sanas pero lentas; queda para quien lo pida.
