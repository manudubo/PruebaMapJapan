# Cuarta ampliación: validación real, concurrencia y cierre de evidencias

Continúa la auditoría pedida por el propietario. Esta pasada busca reducir inferencias con experimentos controlados, no aumentar la cantidad de hallazgos por reiteración. Código base `914441c`; ensayos 15/10 y consolidación 16/10/2026.

## Qué se amplió

| Área | Evidencia nueva | Documento |
| --- | --- | --- |
| Identidad integrada | Keycloak, frontend, backend, Postgres y Mailpit reales; 70 PASS/1 SKIP en batería y 11 journeys PASS | [Identidad real](2026-10-16-real-identity-validation.md) |
| Persistencia y carreras | Siete probes con app, firma RSA y PostgreSQL real; JWKS y correo simulados | [Concurrencia y fallos](2026-10-15-concurrency-fault-validation.md) |
| Navegador y estado de sesión | Seis probes principales ejecutados; séptimo offline falló en laboratorio y sigue sin atribución a producción | [Navegador profundo](2026-10-15-browser-deep-validation.md) |
| Artefacto y operación | Composición del bundle, aislamiento efectivo de contenedores y deadline de apagado | [Runtime y artefacto](2026-10-15-runtime-artifact-validation.md) |

No sumar conteos entre ejecuciones como cobertura única. Una prueba diagnóstica que confirma un comportamiento inseguro no es aprobación del requisito de seguridad. Los probes históricos se mantienen opt-in bajo `docs/audits/probes`, fuera de la suite normal de producto.

## Qué cambió en la confianza de los hallazgos

1. **OTP y dirección: de inferencia a reproducción con DB real.** El challenge emitido para A puede verificar el estado de B tras el cambio. Son funciones/rutas de aplicación y persistencia reales; correo y JWKS simulados. No se confunde con un flujo completamente emitido por Keycloak real.
2. **Atributos antiguos: de inferencia a reproducción.** Un token anterior puede revertir el correo local después de uno más nuevo. El riesgo es la autoridad y orden de atributos, no la firma JWT: ambos contextos del ensayo tenían firma aceptada.
3. **Recuperación: autorización residual comprobada con IdP real.** Un contexto previamente no verificado ganó acceso a viajes al completarse recuperación, aunque su refresh fue rechazado y su passkey retirada. RI-01 es una manifestación específica de las garantías de recuperación, no un duplicado para inflar el conteo.
4. **Reorder concurrente: inconsistencia comprobada.** Con inserción intercalada durante el reordenamiento se observó una lista con posiciones repetidas y diferencia entre entidades reportadas y almacenadas. No equivale a pérdida de atomicidad de todo UPDATE: una inyección de fallo SQL a mitad de la operación sí se revirtió por completo.
5. **Idempotency-Key no es un contrato implementado.** Repetir creación con la misma cabecera generó dos viajes. Eso valida ausencia de deduplicación, no una pérdida TCP real. Para destinos fechados siguen aplicando los triggers descritos en AQ-01.
6. **Estado visual después de terminar sesión.** Un perfil tardío volvió a mostrar el saludo anterior aunque la UI estaba anónima. Se reprodujo exposición de estado obsoleto, no establecimiento de una nueva sesión autorizada.
7. **Retry-After en UI.** El escenario observado permitió reintentos inmediatos pese a una espera indicada por servidor. No demuestra bypass del rate limiter backend; sí interacción y presión evitables.

## Resultados favorables que se conservaron

- Viaje privado no accesible por la ruta pública; owner_id excluido de la proyección pública observada.
- Configuración de verificación con valor erróneo falla de forma restrictiva en el probe.
- Rollback SQL completo ante fallo inyectado dentro del reordenamiento.
- Control de sesión en el callback pageshow persistido sintético y rechazo de una respuesta tardía de viajes en los escenarios concretos del probe browser; no equivalen a BFCache real probado ni a todas las respuestas protegidas.
- Sin overflow horizontal observado a 320 px con el contenido Unicode/RTL ensayado. No certifica todos los idiomas ni tecnologías asistivas.
- Aislamiento del backend desplegado confirmado: usuario node, filesystem de solo lectura, capabilities eliminadas y límites. Existen filtros de contexto por Dockerfile: se descartó una presunta fuga basada solo en la ausencia de .dockerignore raíz.

## CI y despliegue: comprobación posterior del commit anterior

Para `914441c`, GitHub informó CI y Security & Accessibility Scans exitosos; Keycloak flow fallido. El workflow de Pages completó correctamente pese al fallo de Keycloak. El workflow llamado Deploy Backend to Cloudflare Workers también terminó exitoso, **pero sus logs indicaron despliegue omitido por configuración ausente**: no se afirma despliegue de backend ni del backend local.

Esto confirma que el workflow independiente de identidad no bloquea el de publicación. La recomendación de gates deja de ser una observación únicamente del YAML. Runs de referencia: [Keycloak fallido](https://github.com/manudubo/PruebaMapJapan/actions/runs/38796882586), [CI](https://github.com/manudubo/PruebaMapJapan/actions/runs/38796882684), [Pages](https://github.com/manudubo/PruebaMapJapan/actions/runs/38797824102), [backend omitido](https://github.com/manudubo/PruebaMapJapan/actions/runs/38797823693).

## Límites y continuidad

La coordinación se interrumpió por cuota de un agente y el propietario comunicó avisos de controles de plataforma. Se recuperaron archivos/logs existentes; no se cambió configuración de acceso ni se intentó eludir controles. La consolidación posterior no añade ensayos activos ni convierte las pruebas pendientes en aprobadas.

El cierre incluyó una revisión separada de consistencia, sintaxis y enlaces locales. La validación adicional de RI-01 no recibió una segunda reproducción independiente tras la interrupción: se basa en el ensayo y log preservados. No se presenta como revisión independiente nueva ni como remedio implementado.

Quedan por completar las brechas de la [matriz anterior](2026-10-15-COVERAGE-AND-STATUS.md), con avances parciales en identidad real, concurrencia y artefactos. En particular: recuperación de cuenta ya verificada con sesión anterior, dispositivos físicos, BFCache real, offline en Pages, cambio de cuenta completo, expiración residual medida, restauración funcional completa, carga/EXPLAIN y análisis de capas OS/proveniencia. Cada documento indica qué parte se hizo y qué parte no.

La prioridad práctica ahora es corregir P1 conocidos con regresiones y criterios de cierre. No hace falta seguir acumulando auditorías para justificar la remediación de garantías ya reproducidas. Este cambio publica diagnóstico y reproductores opt-in, sin modificar producto ni configuración de producción.
