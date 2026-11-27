# Cierre de la fase 2 de mejora movil (2026-11-26)

Estado al cierre: los paquetes WP-00 a WP-19 de `PLAN.md` estan en `main` (ultimo merge `907c330`, #197), con todos sus
chequeos del CI en verde al mergear. Cada paquete es un merge commit y se revierte solo con `git revert -m 1 <merge>`.
Este documento no reemplaza a los `WP-*.md` (el detalle de cada paquete esta ahi): resume lo que hay que saber para operar y
para decidir lo que sigue. Las cifras son las medidas por cada PR (rotuladas ahi como medidas o estimadas), no se midieron de nuevo.

## Que se entrego

| paquete | PR | merge | interruptor de build (`deploy/selfhost/.env`) |
|---|---|---|---|
| WP-00 practica "lupa mobile" y red de seguridad de pruebas | #171 | `1205ea6` | (practica, sin interruptor) |
| WP-09 vista Hoy | #172 | `a2a1b17` | `FEATURE_TODAY` |
| WP-04 superficies del editor contra la barra inferior | #173 | `08c985d` | |
| WP-02 mensaje honesto al abrir sin red una pagina nunca abierta | #174 | `53631de` | |
| WP-18 cabecera movil sin repetir la barra inferior | #175 | `7fbb8d2` | |
| WP-03 errores unificados y un solo aviso de sesion | #176 | `38ee660` | |
| WP-01 esqueleto estatico y layout estable | #177 | `1b30fbe` | |
| WP-05 reflujo a 195 px, region viva, contraste | #178 | `52f2f8d` | |
| WP-06 el editor muestra lo importante primero | #179 | `5fc8e3c` | |
| WP-08 rendimiento del editor | #181 | `364b05f` | |
| WP-07 atajos de fecha, horas tecleadas, Nuevo viaje en la zona del pulgar | #184 | `b829b3a` | |
| WP-10 guardar para el viaje y datos locales (incluye la opcion A de WP-12) | #185 | `61e0162` | `FEATURE_OFFLINE_TRIP` |
| WP-11 cola de cambios y acciones rapidas en Hoy | #186 | `dff9b4f` | `FEATURE_CHANGE_QUEUE` |
| WP-17 planificador con IA en el telefono | #187 | `1879b95` | `FEATURE_AI_REMEMBER` |
| WP-14 asa y modo Reordenar | #190 | `073cd82` | `FEATURE_REORDER_MODE` |
| WP-13 anadir lugar al dia en vista | #189 | `bf9225b` | `FEATURE_ADD_DEFAULT` |
| WP-16 colaboracion y gestion visibles | #191 | `43bf330` | `FEATURE_COLLAB_VISIBLE` |
| WP-19 documentos del viaje en el dispositivo | #195 | `e299455` | `FEATURE_TRIP_DOCS` |
| WP-15 hoja anclable (prototipo, apagado por defecto) | #197 | `907c330` | `FEATURE_MAP_SHEET` |

Correcciones y trabajo de apoyo mergeados en la misma fase: #180 (prueba de alertas intermitente), #182 (no mostrar "sesion
terminada" con cabecera de sesion iniciada), #183 (mapa de vista previa dibujado antes de poder tocarlo), #188 (panel de
guardar al final de la pagina y hora guardada en el idioma de la app), #192 (decisiones delegadas en el plan), #193
(auditoria del bundle y repintado minimo del editor), #194 (WebKit: causa de la sesion simulada, dos defectos de Safari, 8
specs en el CI), #196 (prueba con el anio fijo que fallaba desde el 22/11/2026).

WP-12 (mapa sin red): se entrego la opcion A dentro de WP-10 ("Mapa no disponible sin conexion" con lugares y "Abrir en
Maps"). La opcion B (mapa propio PMTiles) no se hizo, por decision (ver abajo).

## Que hay que hacer en el servidor

`cd ~/travelmap/deploy/selfhost && ./scripts/update.sh` trae todo. Hubo dos migraciones de backend, ambas aditivas y de solo
avance: `0031_idempotency_keys` (WP-11) y `0032_activity_authors` (WP-16). Se revierten desplegando la imagen anterior, que
las ignora.

## Como volver atras

- Un paquete: `git revert -m 1 <merge>`; o apagar su interruptor (`FEATURE_X=false` en `.env`) y reconstruir el frontend con
  `update.sh`. El interruptor es la salida mas segura.
- **Excepciones que importan** (la base local del navegador, IndexedDB, nunca baja de version):
  - WP-11 sube la base a v2 y WP-19 a v3. Revertir el merge dejaria el codigo en una version menor: un telefono que ya abrio
    v2 o v3 no puede abrir la base hasta que se borre (cerrar sesion la borra). Para WP-11 y WP-19 apagar el interruptor, no
    revertir. Si el codigo debe salir, hay que conservar el paso de version en `UPGRADES` o agregar un v4 vacio (ver
    `WP-19-trip-documents.md`).
  - WP-19: los documentos no estan en ningun servidor. Cerrar sesion a proposito los borra, por eso pregunta antes.

## Decisiones del dueno

Ver `PLAN.md` seccion 7, incluida la delegacion del 2026-11-24 (decisiones 12 a 15): la hoja anclable queda apagada por
defecto hasta que el dueno reporte que pasa la puerta en dispositivos reales; el mapa propio sin red no se hace por ahora;
los adjuntos locales se hacen solo en el dispositivo; las notificaciones push quedan fuera de la fase.

## Metricas medidas por los PR (lo que cambio)

| que | antes | despues | paquete |
|---|---|---|---|
| Crear un viaje con nombre y fechas | 7 toques | 5 | WP-07 |
| Primera fila de lugar en el editor (390x844) | y=755 | y=546 | WP-06 |
| Estado "guardado" visible sin desplazar | 5 de 13 tareas | 13 de 13 | WP-06 |
| Mover un lugar 5 posiciones | 10 toques | 1 gesto, o 5 toques en el modo | WP-14 |
| Anadir un lugar a otro dia tras la busqueda | 4 o mas (estimado) | 3 | WP-13 |
| Planificador con IA, entradas en pantalla | 14 | 9 la primera vez, 6 con la clave recordada | WP-17 |
| Compartir, duplicar o borrar un viaje desde su tarjeta | n/d | 2 toques cada uno | WP-16 |
| Abrir una entrada en el mostrador, sin red, en frio | no se podia | 1 toque | WP-19 |
| Abrir el viaje en frio sin red, tras guardarlo | pagina vacia | itinerario completo | WP-10 |
| Borrar un lugar con la vista previa, escritorio (mediana, 20 filas, CPU 6x) | 226 ms | 161 ms | #193 |
| JS total gzip del build | 396357 B (inicio de las olas C y D) | 430600 B (+8,6 %) | olas C y D |

El crecimiento del JS total es casi todo codigo de funciones que carga bajo demanda, detras de interruptores (auditoria en
`BUNDLE-AUDIT-WAVES-C-D.md`). El JS inicial por pagina casi no cambio y los techos de `bundle-budget.json` se subieron solo
por lo medido mas 1 %, con nota fechada.

## Lo que ningun agente ni el CI pueden probar (solo un telefono real)

Las filas estan en `DEVICE-CHECKLIST.md`. Lo mas importante: que el arrastre de la hoja anclable (WP-15) y del asa de
Reordenar (WP-14) no roben el scroll en iOS y Android; el teclado y la barra de URL de iOS; los selectores nativos de
archivos y de fecha; abrir PDF en Safari y en la app instalada; el desalojo del almacenamiento tras dias; la ubicacion, el
portapapeles, la hoja de compartir y Wake Lock reales; offline y "guardar para el viaje" en Safari (Playwright con WebKit no
puede afirmarlas). La pasada del dueno cubrio WP-10, WP-11, WP-13, WP-14, WP-16, WP-17 y WP-19 en iPhone; el resultado de
la puerta de WP-15 en iPhone, Android y Samsung sigue pendiente de reporte.

## Abierto al cierre

- Hoja anclable (WP-15): apagada por defecto. Se activa por defecto solo si pasa la puerta (iPhone Safari, Android Chrome,
  Samsung Internet); si falla en alguno queda el conmutador Plan | Map que ya existe.
- Pruebas intermitentes del CI con Keycloak real: resueltas (`CI-FLAKES-REAL-STACK.md`, #199).
- Cobertura de WebKit de `mobile-trip-docs` y `mobile-change-queue`: hecha (#200, 2026-11-27). La intermitencia era una carrera
  real de la cola de cambios (la actualizacion de una entrada podia reescribirla en una base recreada) y el contador de
  cambios pendientes quedaba desactualizado; ambos corregidos. Quedan dos `test.fixme` solo en WebKit (URL del PDF y la
  aceptacion sin conexion de documentos) y una intermitencia residual de ~1 en 300 corridas en el ultimo paso de la prueba de
  borrado de la cola, sin diagnosticar.
- Los textos de autenticacion en espanol (unos 2,2 KB gzip, estimado) viajan en el chunk `toast` a todas las paginas; sacarlos
  exige migrar `authMessages.ts` a los catalogos y arriesga el comportamiento de los mensajes de acceso. Decision: no tocarlo.
- Fuera de la fase por decision: mapa propio sin red (WP-12 B), notificaciones push.
