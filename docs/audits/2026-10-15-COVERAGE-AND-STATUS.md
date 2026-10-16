# Cobertura adicional y estado final de la auditoría

Actualización posterior: [cuarta ampliación con stack real, concurrencia y artefactos](2026-10-16-DEEP-VALIDATION.md). Este documento conserva el estado de la tercera etapa; parte de sus brechas ahora tiene evidencia adicional y el resultado remoto de Actions ya se pudo consultar.

Fecha: 15/10/2026. Tercera ampliación solicitada por el propietario. Continúa el diagnóstico, incorpora datos del repositorio remoto y prepara la publicación en main. No incluye correcciones de producto.

## Lo que faltaba y ahora se revisó

| Área | Profundización y resultado | Informe |
| --- | --- | --- |
| Datos y privacidad | Coste acumulativo de recursos hijos, árboles completos, proyección pública, índices y borrado/retención. Sonda de SQL/metadata sin DB real. | [Datos y privacidad](2026-10-15-data-privacy.md) |
| Integraciones y releases | Geocoder, mapas, correo, SW, actualizaciones y contratos entre frontend/API; pruebas de SW aisladas. | [Integraciones y releases](2026-10-15-integrations-releases.md) |
| Fidelidad de pruebas | Rutas no reconocidas aceptadas por mocks, snapshots semánticamente incompletos, diferencias same-origin y evidencia de retries. | [Confianza en pruebas](2026-10-15-test-assurance.md) |
| Configuración remota GitHub | Protección de main, rulesets y metadatos de análisis de seguridad consultados por API de solo lectura. | Este documento. |
| Vigencia de hallazgos | Reconciliación contra el commit remoto incorporado mientras se auditaba. | Este documento y notas en informes previos. |

## Resultados nuevos a priorizar

1. **Mocks permisivos pueden fabricar un verde.** La sonda del mock genérico devolvió 200 para POST a una ruta inventada y DELETE de usuario no implementado. Las pruebas concretas sí pueden comprobar payloads y estados; el defecto es el fallback exitoso para interacciones no especificadas. Hacer fallar explícitamente lo no modelado y contrastar contratos con servidor real.
2. **El coste de datos crece fuera de una petición individual.** Límites de body/rate limit no equivalen a cuotas de destinos/días/actividades ni a paginación. El usuario puede construir gradualmente un árbol que encarece lecturas, serialización y render. No se hizo prueba de carga ni se demostró agotamiento de producción.
3. **Publicación mediante exclusiones requiere más disciplina de evolución.** La consulta pública excluye user_id, pero devuelve notas y URLs, y las columnas futuras podrían incorporarse. Puede ser el contrato deseado; fijarlo como allowlist/DTO público y probar qué datos nunca salen. No se afirma filtración de una cuenta privada.
4. **Schema e índices versionados no son una única fuente coherente.** La revisión encontró diferencias entre índices FK de migración y metadata Drizzle. La sonda prueba drift del repositorio; no que producción carezca de esos índices. Evitar regeneración o db:push que altere garantías sin revisión.
5. **Actualizar la web es un flujo distribuido.** SW, HTML, chunks, frontend y API no cambian simultáneamente. Probar compatibilidad N/N-1 y carga con pestaña vieja, no solo instalación nueva. Las conclusiones y probes de SW se detallan en el informe de integraciones.

Estas filas no son todas vulnerabilidades de seguridad independientes: hay riesgos de disponibilidad, privacidad por contrato, calidad de evidencia y mantenimiento. Se conserva esa distinción en los informes.

## Controles remotos confirmados

Consultas de solo lectura realizadas con GitHub CLI contra el repositorio público `manudubo/PruebaMapJapan`:

- `gh api repos/manudubo/PruebaMapJapan`: repositorio público, default branch main. `security_and_analysis` informa `dependabot_security_updates`, `secret_scanning`, `secret_scanning_push_protection`, `secret_scanning_non_provider_patterns` y `secret_scanning_validity_checks` con estado disabled.
- `gh api repos/manudubo/PruebaMapJapan/branches/main/protection`: 404 con mensaje **Branch not protected**.
- `gh api repos/manudubo/PruebaMapJapan/rulesets`: lista vacía.

Esto permite afirmar ausencia de protección clásica/rulesets devueltos para main y esos estados concretos de análisis, no ausencia de toda protección de GitHub. No se deduce el estado de Dependabot alerts desde el campo de actualizaciones automáticas. El workflow propio de gitleaks sigue existiendo: es distinto del servicio secret scanning de GitHub.

Consecuencia: no hay en esos mecanismos remotos un gate que exija review/CI antes de un push directo a main. Recomendación: reglas de cambios y checks requeridos, decisión explícita sobre bypass de administradores, guardas para despliegue y habilitar las capacidades de análisis aplicables. La autorización del propietario en esta sesión pide publicar directamente en main; no se alteraron protecciones ni preferencias para hacerlo.

## Reconciliación de snapshots

La auditoría inicial y primera ampliación usaron `eb312e5`. Antes de versionar se consultó origin y se integró por fast-forward `39979016ac6a939763e732820f875ea72072ea58` (PR #45). Ese commit es ajeno a esta auditoría y ya aporta:

| Cambio | Estado correcto al publicar |
| --- | --- |
| SW excluye peticiones con Authorization | FE-03 corregido en código para ese escenario. Regresión nueva 2/2 PASS. No prueba limpieza de cache antigua ni sesiones futuras con cookie. |
| Timeout de fetch JWKS de 5 s | Defensa presente en código actual; las referencias históricas de disponibilidad deben leerse con esta mejora. No equivale a tener deadlines en el cliente frontend. |
| Rechazo de cabeceras JWT crit no soportadas | Defensa presente en código actual. No modifica la comparación de exp. |
| Challenge WWW-Authenticate para 401 sin credenciales | Presente en código actual; evita atribuir a código actual esa ausencia. |
| Auditoría de sesiones y prueba real-stack ajustada | Evidencia complementaria en `docs/design/SESSION-AUDIT.md`. Su mención de Browser-Based Apps como draft debe leerse con RFC 10017, ya publicada en agosto de 2026. |

**No** se corrigió `exp == now` en ese commit. Tampoco se infiere que backend o navegador de usuarios ya estén ejecutando 3997901. Los sondeos runtime de la primera auditoría conservan su propia fecha y alcance.

## Pruebas adicionales de esta pasada

- PASS: nueva regresión SW de Authorization, 2/2 pruebas frontend; ver informe de fidelidad.
- PASS como reproducción de defecto: sonda del mock genérico devuelve 200 ante dos contratos no implementados. No es un PASS de seguridad del producto.
- PASS: sonda Drizzle sin conexión a DB para inspeccionar proyección e índices; no sustituye consulta al catálogo de producción ni EXPLAIN.
- PASS: 14/14 pruebas frontend de geocoder y sonda VM aislada del SW que reproduce activación con chunks opcionales fallidos y borrado de cachés ajenas; ver informe de integraciones. PASS del probe significa comportamiento reproducido, no corrección.
- PASS: `terraform/keycloak/tests/import.test.sh`: 48 passed, 0 failed, con dobles; evidencia temporal `/tmp/travelmap-final-import-tests.log`.
- PASS: `scripts/ci/docker-pull-retry.test.sh`: 46 passed, 0 failed, con dobles; evidencia `/tmp/travelmap-final-pull-tests.log`.
- Terraform CLI no disponible en esta ejecución: no se atribuye validación HCL/provider ni terraform test.
- No se repitieron las suites completas frontend/backend por ser una publicación documental. Los resultados anteriores no se presentan como ejecución nueva sobre 3997901. No se midió cobertura adicional.

## Zonas que siguen sin validar de extremo a extremo

La ampliación reduce huecos, pero deja trabajo concreto que requiere otro entorno o metodología:

| Pendiente | Qué falta producir | Por qué no lo prueba esta auditoría |
| --- | --- | --- |
| Lifecycle real Keycloak | Usuario desechable, registro→passkey→pérdida→recovery→revocación, varios dispositivos, A→B con OTP y tokens cruzados | Código, mocks y sondas públicas no ejercitan las decisiones reales del IdP/autenticador. |
| Autenticadores/navegadores reales | Safari/iOS, Android, gestores de contraseñas, sincronización de passkeys y llaves externas | Las ejecuciones locales de esta auditoría con Chromium y emulación móvil no representan esos motores ni hardware. Hay configuración WebKit en CI, pero no se ejecutó aquí. |
| Accesibilidad completa | Lector de pantalla, WCAG por journey, contraste/zoom y comprensión con usuarios | Foco y geometría automatizados no sustituyen uso asistido ni pruebas de comprensión. |
| Rendimiento de campo | RUM percentiles LCP/INP/CLS por dispositivo/red/dataset, memoria y long tasks | Una muestra rápida de laboratorio no es evidencia poblacional. |
| Carga, abuso y carreras DB | Cuotas, EXPLAIN sobre volumen, varias réplicas y conexiones, writes/reorders concurrentes | No se hizo carga ni inyección de fallos sobre producción. |
| Recuperación operativa integral | Restaurar app+IdP+secrets aislados y probar revocación/RTO/RPO | Scripts con dobles e índice legible no prueban recuperación funcional. |
| Privacidad/baja completa | Inventario de datos, exportación, eliminación propagada, logs/backups/terceros | Revisión de rutas no demuestra política completa ni cumplimiento legal. |
| Secretos y supply chain profundos | Historial completo, permisos de credenciales, SBOM del bundle, proveniencia de imágenes y runtime desplegado | Búsqueda dirigida de documentos y npm audit son alcances menores. |
| Seguridad de host/perímetro | Configuración integral SO, firewall, TLS por origen, túnel, acceso administrativo y parches | Esta auditoría es del proyecto; inventario y health no son hardening completo del servidor. |
| Protocolos futuros | Linking/federación, organizaciones/multitenancy, SCIM, identidades de máquinas, VC/FAPI según necesidad | No atribuir soporte ni cumplimiento de protocolos no implementados/configurados. |

No conviene resolver esta lista instalando todos los protocolos. El siguiente paso de mayor valor es cerrar P1 conocidos con regresiones y montar un stack aislado que ensaye garantías reales de identidad, recuperación y actualización.

## Publicación y alcance del cambio

El paquete documental tiene un [índice](README.md), evidencia resumida y enlaces entre informes. Los archivos /tmp son temporales; no se versionan logs de usuarios, credenciales ni capturas crudas. Se revisaron los documentos con búsqueda dirigida de secretos y consistencia de enlaces; no equivale a un escaneo exhaustivo de historial.

El commit de esta auditoría modifica únicamente `docs/audits`. Publicar en main activa los workflows existentes de CI y los deploys que dependan de su resultado; no se cambian sus reglas. La publicación del commit y el resultado de Actions son evidencias distintas y deben comunicarse por separado.
