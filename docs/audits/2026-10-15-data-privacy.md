# Ampliación: datos, privacidad y coste de las consultas

Fecha: 2026-10-15. Snapshot de código: `3997901`. Diagnóstico sin cambios de producto ni escrituras en producción. Se aplicó la guía ECC security-review. Esta ampliación desarrolla áreas que la auditoría de identidad había dejado como pendientes; no vuelve a contar la republicación del mismo slug ni la ausencia de baja de cuenta como hallazgos nuevos.

## Resultado y alcance real

La separación por propietario y las restricciones SQL aportan una base sólida. Las brechas adicionales aparecen al combinar volumen, evolución del esquema, publicación y ciclo de vida de los datos. No se necesita saltar un control de autenticación para que una cuenta válida cause un coste desproporcionado o publique información que creía auxiliar.

Se revisaron las consultas de viajes/destinos/actividades, esquema Drizzle y migraciones SQL, proyección pública, validación de cargas, límites HTTP, limpieza OTP y scripts de backup. Se ejecutó un probe local del SQL generado con `drizzle.mock`, sin abrir conexiones a bases de datos. No se ejecutaron benchmarks, restauraciones, creación masiva, ni lectura de datos personales reales. Las prioridades siguientes son P2 salvo donde se indica P3; no son vulnerabilidades críticas ni evidencia de explotación.

## DP-01 — Coste acumulado sin presupuesto por cuenta (P2, disponibilidad)

`backend/src/routes/trips.ts:53` y `:83` limitan específicamente crear viajes, pero la creación de destinos, días y actividades depende del límite general por IP. El comentario de `:52` afirma que crear viajes es la única escritura de crecimiento ilimitado; las inserciones de `db/queries/destinations.ts:56` y `db/queries/activities.ts:47` muestran que los hijos también crecen sin cuota acumulada. Un viaje ya creado permite acumular indefinidamente actividades. El límite general existe (`backend/src/index.ts:27`); no se afirma tráfico ilimitado por segundo.

`backend/src/index.ts:32` impone 1 MiB por petición, una defensa positiva contra cuerpos arbitrarios. Sin embargo, `validation/schemas.ts:169` y `:232` no acotan individualmente descripción/notas. Repetir escrituras válidas debajo de ese límite no tiene presupuesto de almacenamiento por usuario, viaje o día. El límite por IP tampoco distribuye justamente el coste entre usuarios detrás de un NAT.

El efecto compuesto llega a las lecturas: `getTripsByUser` (`db/queries/trips.ts:30`) devuelve todos los viajes; `getTripListByUser` (`:58`) incorpora todas sus paradas y agrega días/actividades de todos ellos. Tener tres consultas en lugar de N+1 es bueno, pero no acota filas, bytes ni trabajo del JOIN. `getTripById` (`:118`) y `getTripBySlug` (`:221`) cargan el árbol completo. El límite de 60 lecturas públicas por minuto no limita el tamaño de cada respuesta.

Recomendación: definir presupuestos de datos y tamaños de campo acordes al producto, cuotas atómicas por usuario y agregados, paginación estable de tarjetas, y carga por sección para itinerarios grandes. Medir antes de materializar contadores. Fijar objetivos de bytes, latencia p95 y trabajo SQL, además de requests/minuto. Este enfoque coincide con [OWASP API4: consumo de recursos](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/).

Aceptación pendiente en entorno aislado: viaje con 1/100/1.000 actividades; usuario con 1/100/1.000 viajes; notas cerca del máximo permitido; concurrencia al llegar a cuota; cuenta A al límite mientras B navega. Esperar rechazo claro antes de superar presupuesto, paginación sin duplicar/perder registros, y ausencia de deterioro descontrolado para B. No se atribuye una demora concreta sin medirla.

## DP-02 — La respuesta pública depende del esquema privado por exclusión (P2, privacidad evolutiva)

`db/queries/trips.ts:223` excluye únicamente `user_id`; los árboles de hotel/día/actividad se seleccionan completos (`:229–234`). El probe de SQL confirmó `notes=true`, `hotelUrl=true`, `mapsUrl=true`, `ownerExcluded=true`. El contrato existente (`db/queries/trips-public.test.ts:20`) comprueba precisamente la exclusión de `user_id` y la inclusión del itinerario, pero no una lista exhaustiva de campos públicos.

Esto no contradice la decisión documentada de compartir fechas y hoteles. La brecha adicional es que notas libres y URLs son también datos publicados: pueden contener referencias de reservas, teléfonos, enlaces personalizados o información de terceros. Un enlace HTTP válido no implica que su query string sea apropiada para compartir. Además, una futura columna privada añadida al modelo puede incorporarse a la respuesta anónima por defecto. Que la UI no la renderice no evita que esté en el JSON.

Definir un DTO público con lista explícita de campos en cada nivel y una política para notas/enlaces; mostrar una vista previa del contenido efectivo antes de publicar. No intentar detectar secretos con una lista negra como control principal. Añadir un test de contrato exacto y un fixture con una propiedad privada futura que deba permanecer fuera. Mantener la comprobación SQL de `is_public=true` y el filtrado del propietario en rutas privadas: son guardas correctas.

## DP-03 — Los índices de relaciones no forman parte del esquema Drizzle (P2, reproducibilidad)

La migración inicial declara índices de `trips.user_id`, `destinations.trip_id`, `days.destination_id` y `activities.day_id` (`db/migrations/0000_initial.sql:38`, `:58`, `:86`, `:105`). El esquema actual no los declara: el probe de `getTableConfig` produjo `trips=[trips_public_slug_idx]`, `destinations=[]`, `days=[]`, `activities=[]` para los índices explícitos. Las claves primarias siguen existiendo; no se afirma que falten todos los índices.

Una instalación ejecutando la cadena SQL puede conservarlos correctamente. La discrepancia afecta la reproducción vía `db:push`, generación futura y comparación de entornos. `db/schema-guard.ts:20` vigila el índice único de hoteles por corrección funcional; no constituye una auditoría completa de índices de rendimiento. No se inspeccionó el catálogo de producción, por lo que no se declara una degradación activa allí.

PostgreSQL no crea automáticamente índices del lado que referencia una FK; documenta que deben evaluarse según las consultas y acciones referenciales. [Documentación de restricciones PostgreSQL](https://www.postgresql.org/docs/17/ddl-constraints.html). Aquí las consultas y borrados en cascada hacen especialmente relevante verificar esas columnas.

Cerrar alineando las fuentes de verdad y probando paridad de catálogos para instalación limpia, actualización y cualquier ruta `push` soportada. Después medir `EXPLAIN (ANALYZE, BUFFERS)` en datos sintéticos y considerar índices compuestos de filtrado/orden sólo si el plan lo justifica. No recomendar índices adicionales sólo por convención.

## DP-04 — Retención OTP oportunista y trabajo global en el camino de emisión (P3; P2 si crece el backlog)

Hay limpieza implementada: `db/queries/otp.ts:145` elimina códigos de todos los usuarios expirados y anteriores a la ventana del cap. Preserva acertadamente los usados dentro de esa ventana para no reabrir la cuota. `auth/otp-core.ts:124` la invoca antes de emitir cada código y registra errores sin bloquear el flujo intencionalmente.

El límite es operativo: sin nuevas solicitudes no existe una fecha máxima demostrada de purga; tras inactividad, la primera emisión puede pagar el borrado global. `.returning()` (`otp.ts:150`) trae todas las filas borradas sólo para contarlas, incluyendo sus columnas, con coste de memoria proporcional al backlog. El índice compuesto `(user_id, expires_at)` es útil para consultas por usuario, pero no demuestra un plan eficiente para esa purga global por fechas.

Propuesta: política explícita de retención y proceso periódico acotado por lotes, métrica de edad de la fila más antigua elegible, resultado contado sin materializar hashes innecesarios, y prueba de backlog. Mantener la ventana de cap intacta. Una política temporal que depende del próximo login no es una garantía de borrado en plazo.

## DP-05 — Backups: dos snapshots separados y rotación remota no declarada (P2, recuperación/privacidad)

`deploy/selfhost/scripts/backup.sh:61` toma los dumps de travelmap y Keycloak secuencialmente. Cada dump puede ser consistente por sí mismo; no acredita un único instante lógico entre IdP, datos de aplicación y estado Terraform. Una transición de recuperación o aprovisionamiento entre los dumps puede necesitar reconciliación al restaurar. No se ejecutó una restauración ni se afirma corrupción actual.

El script protege permisos (`umask 077`, directorio 700), valida que `pg_restore -l` lea cada archivo y usa staging antes de publicar el conjunto. Son defensas útiles. Incluye dumps, estado y `.env` (`:70–75`), por lo que el conjunto tiene credenciales y datos personales; los checksums (`:76`) detectan daños, pero por sí solos no aportan autenticidad ni confidencialidad.

La rotación local retiene por cantidad (`:81–88`); el offsite usa `rclone copy` (`:93`) sin borrar versiones antiguas. Puede existir lifecycle del proveedor o un remoto `crypt`, pero no se verificó. No se afirma que el offsite esté habilitado, sea público o carezca de cifrado. Falta evidencia de retención remota, control de claves, acceso y propagación de borrado.

Ampliar el runbook con política por clase de dato y copia, cifrado y claves separadas, manifiesto de versiones, reconciliación IdP/app y pruebas de restauración con una cuenta borrada, una recuperación en curso y un enlace revocado. El criterio relevante es que el restore no reactive acceso que debía permanecer revocado. Para borrado de cuentas, una cascada SQL sólo resuelve la BD viva: hacen falta tombstones/reaplicación tras restore o una política equivalente, además de la política de copias. No se establece un requisito legal sin conocer jurisdicción y tratamiento.

## Consistencia que aún requiere experimentos

`getTripListByUser` ejecuta tres SELECT secuenciales sin snapshot compartido: puede devolver el conjunto inicial de viajes y contadores/ruta de instantes posteriores. Es tolerable si el contrato admite consistencia eventual, pero debe probarse para no mostrar estados incoherentes tras borrar o mover elementos.

`reorderActivities` obtiene IDs (`db/queries/activities.ts:132`), valida la permutación y actualiza después (`:149`), sin transacción visible que cubra ambas fases. Si otra petición agrega o borra una actividad entre ellas, el contrato de “todas exactamente una vez” puede dejar de corresponder al conjunto vigente. La condición `day_id` del UPDATE evita escribir IDs ajenos; no se presenta como bypass de autorización. Requiere prueba con barreras de concurrencia para decidir bloqueo del padre, versión optimista u otra serialización. Una transacción por defecto sin bloqueo/versionado tampoco resolvería automáticamente todo el caso.

Los ordenamientos de árboles usan sólo `order_index` (`trips.ts:127`, `:131`, `:134`), y las creaciones admiten 0 por defecto. Con índices de orden repetidos el orden visual no está totalmente definido. Añadir desempate estable por ID mejora determinismo; no sustituye validar reglas de negocio cuando se requiera unicidad.

## Matriz pendiente para una auditoría realmente completa

| Área | Escenario pendiente | Criterio de cierre |
|---|---|---|
| Portabilidad | Exportar cuenta con viajes/notas/unidades temporales/caracteres Unicode | Contrato versionado, autorización reciente, contenido completo y documentado, sin secretos del IdP |
| Baja | Borrado durante edición, envío OTP y enlace abierto | Estado final reconciliable, ausencia de nuevo aprovisionamiento involuntario, revocación coherente |
| Publicación | Notas de terceros y enlaces con parámetros sensibles | Publicación consciente y DTO mínimo, revocación y caché verificadas |
| Escala | Árbol grande y usuarios concurrentes | Presupuesto por cuenta, p95/bytes/CPU/SQL medidos y recuperación tras carga |
| Migraciones | Clean install / upgrade / push permitido | Catálogos equivalentes, incluidas funciones, triggers, constraints e índices necesarios |
| Restore | Snapshot anterior a baja/cambio de autenticador | Sin resurrección silenciosa de acceso; runbook y evidencia repetible |
| Retención | Ausencia de tráfico y retorno después de meses simulados | Purga por plazo documentado y ejecución acotada |
| Concurrencia | Crear/borrar mientras se reordena o lista | Semántica explícita de versión/conflicto y resultado reproducible |

## Evidencia y límites

PASS del probe local: SQL público conserva `notes`, `url`, `maps_url`, excluye `trips.user_id`; metadatos Drizzle carecen de los cuatro índices de FK presentes en la migración inicial. Comando ejecutado con `tsx -e`, `drizzle.mock` y `getTableConfig`, sin conexiones ni datos reales. El primer intento falló por permisos del socket temporal de tsx; el segundo, autorizado fuera del sandbox, terminó con código 0. Esto valida propiedades del código generado, no la exposición efectiva de datos personales concretos ni el catálogo de producción.

Revisión estática: PASS en existencia de guardas de propietario/publicación, límites generales HTTP, cascadas e intención de preservar cap OTP. Pruebas dinámicas de volumen, concurrencia SQL, backup/restore y exportación/baja: pendientes, sin resultados inventados. No se midió cobertura en esta ampliación.
