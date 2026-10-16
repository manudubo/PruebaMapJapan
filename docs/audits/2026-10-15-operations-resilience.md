# Ampliación: operaciones, restauración y garantías de identidad

Revisión estática y pruebas de scripts con dobles; no se ejecutaron backup, restauración, purga ni cambios de servicios de producción. Severidades contextuales, sin afirmar incidentes observados.

## Hallazgos concretos

### OPS-01 — Media: el drill no restaura Keycloak

`deploy/selfhost/scripts/restore.sh:78` restaura únicamente TravelMap en `travelmap_drill`; `:79` ejecuta `pg_restore -l` para Keycloak. La lectura del índice confirma formato legible, pero no que Keycloak pueda arrancar con esa DB, claves, configuración, versión, temas y state de Terraform. `:84` declara drill aprobado tras ese alcance limitado.

Impacto: se puede acumular evidencia verde de restauración sin haber ensayado recuperar el componente de identidad. Una restauración de la app tampoco demuestra que sus sujetos y verificaciones coincidan con el IdP restaurado.

Cierre: restaurar ambas bases en stack aislado y probar login, passkey de prueba, refresh, recuperación y referencias por sub. Mantener la distinción entre integridad de archivo, restauración SQL y recuperación funcional.

### OPS-02 — Alta / P1: restaurar puede eliminar la fuente y dejar vacía la base actual

`restore.sh:101-102` ejecuta el backup de seguridad antes de restaurar desde `$SRC`. `backup.sh:81-87` aplica rotación por antigüedad sin proteger la fuente seleccionada. Con `BACKUP_KEEP=1`, al restaurar el último backup, el nuevo backup de seguridad puede borrar el seleccionado. Con retenciones mayores ocurre al elegir uno que cae fuera del límite tras agregar la copia de seguridad. `restore.sh:105` detiene servicios antes de leer los dumps de `:109/:114`.

Escenario derivado del código, no ejecutado: fuente validada → backup de seguridad y rotación borran fuente → se paran servicios → `restore_db` elimina y recrea la base (`:68-69`) → la apertura del dump en `:71` falla porque la fuente ya no existe. La base restaurada puede quedar vacía y los servicios detenidos; no hay recuperación automática de ese camino. No es pérdida de toda copia: el backup de seguridad recién creado permanece y permite recuperación manual. La revisión independiente confirmó esta secuencia y su prioridad; no se probó sobre datos reales.

Cierre: fijar o copiar la fuente fuera del conjunto rotado antes de generar backup de seguridad, verificar de nuevo disponibilidad antes de detener servicios y probar retención mínima/restauración de copia antigua. No probarlo con datos reales.

### OPS-03 — Media si off-site es requisito: configuración de copia remota sin rclone termina con warning

`backup.sh:91-97`: si hay remoto configurado pero no existe rclone, se avisa que no hubo copia; no se devuelve error explícito. La ejecución puede parecer exitosa para un timer aunque se incumpla la durabilidad esperada. Además la rotación local sucede antes de completar copia remota (`:81-94`).

Cierre: política explícita de éxito local/remoto, salida o métrica diferenciada, alertas y retención suficiente ante remoto caído. No se comprobó la configuración real de rclone ni se afirma que el servidor carezca de él.

### OPS-04 — Riesgo de consistencia: dos dumps no son un snapshot de dominio compartido

`backup.sh:61-68` exporta bases de app e IdP secuencialmente con servicios operativos. Cada dump es consistente para su base; no representa necesariamente un mismo instante de identidad. `restore.sh:10-11` permite restauración parcial. Si cambian correo, verificación, credenciales o sujetos entre ambos momentos, pueden reaparecer estados discordantes.

Esto no exige detener cada backup: requiere decidir y probar reconciliación, orden de recuperación y autoridad de atributos. En este repo importa especialmente porque la app conserva verificación propia y sincroniza atributos desde JWT.

Cierre: ejercicio con cambio de correo/verificación/recuperación durante backup, restauración parcial deliberada y reconciliación por identificador estable. Documentar RPO de datos e identidad por separado.

## Áreas menos visibles que deben entrar en el modelo

- **Resurrección tras restauración.** Un snapshot de IdP puede reintroducir claves de firma, credenciales o sesiones persistidas revocadas posteriormente. Cuáles sobreviven depende de versión/configuración; no se validó aquí. Ensayar usuario eliminado, passkey retirada, contraseña cambiada y sesión revocada después del snapshot. Definir invalidación global/not-before y rotación posterior cuando el escenario lo requiera.
- **Copias como almacén de identidad.** `backup.sh:53-55` protege permisos locales; `:71-75` incluye Terraform y `.env`. Es una concentración de secretos, no una vulnerabilidad por sí sola. No hay cifrado implementado en este script; rclone o el almacenamiento podrían aportarlo, no inspeccionados. Revisar cifrado efectivo, identidad de acceso, copias inmutables, borrado y restauración de claves.
- **Disponibilidad de revocación.** Distinguir DB healthy, IdP ready y garantía de seguridad: una operación de recuperación puede funcionar mientras falla revocación. SLOs para autorización/revocación y no solo latencia HTTP.
- **Rate limit por proceso.** `backend/src/middleware/rate-limit.ts:44,:94` usa memoria con interfaz de store compartido `:99`. Reinicios reinician buckets; réplicas sin store compartido multiplican límites. Buscar uso real antes de escalar. Para el despliegue actual de un proceso es una restricción operativa, no un bypass distribuido demostrado.
- **Retención y privacidad.** Purga de no verificados no equivale a ciclo de vida completo: borrado de cuenta, viajes públicos, logs y backups requieren política conjunta. No se evalúa cumplimiento legal formal.
- **Continuidad del despliegue.** GitHub Pages y backend local tienen ciclos separados. Probar compatibilidad de un cliente viejo cacheado con backend nuevo y de uno nuevo con rollback de backend; mantener contratos durante ese intervalo.
- **Observabilidad de degradación.** Medir caída de JWKS en arranque frío y rotación, SMTP aceptando y luego no entregando, disco lleno, pool DB agotado y tareas de limpieza fallidas. Hacer estas inyecciones solo en entorno aislado.

## Verificación de esta ampliación

- PASS: `bash -n` sobre los 15 scripts de `deploy/selfhost/scripts`.
- PASS: `bash deploy/selfhost/tests/scripts.test.sh`, salida exitosa con 193 líneas de aserción `ok`; pruebas con dobles, no ensayo de restauración real. Evidencia `/tmp/travelmap-extended-ops-tests.log`.
- PASS: `bash deploy/selfhost/tests/purge-unverified.test.sh`: 34 passed, 0 failed; evidencia `/tmp/travelmap-extended-purge-tests.log`.
- No se ejecutó drill de Keycloak ni fault injection, no se comprobó cifrado remoto, no se verificaron backups históricos ni timers en esta ampliación. Los hallazgos OPS se basan en control de flujo inspeccionado; no se atribuyen a una reproducción real.
