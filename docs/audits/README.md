# Auditorías de TravelMap

Auditorías del 15–16/10/2026 y posteriores. Son diagnósticos con evidencia y límites, no una certificación ni una declaración de ausencia de vulnerabilidades.

## Lectura sugerida

1. [Auditoría IAM inicial](2026-10-15-IAM-AUDIT.md): prioridades, pruebas, runtime observado y Keycloak.
2. [Ampliación de identidad, UX, arquitectura y operaciones](2026-10-15-EXTENDED-AUDIT.md): brechas de la primera pasada y riesgos entre componentes.
3. [Cobertura adicional y estado final](2026-10-15-COVERAGE-AND-STATUS.md): datos/privacidad, integraciones/releases, fidelidad de pruebas y lo que todavía no se validó.
4. [Validación profunda y cierre de evidencias](2026-10-16-DEEP-VALIDATION.md): stack real, concurrencia, estado de navegador y artefacto. Actualiza la evidencia y los pendientes de las etapas anteriores.
5. [Auditoría Gemini: IDP, Identidad Moderna, UX End-to-End, Evolución v4.2 y Catálogo de Pendientes](2026-10-26-AUDITORIA-GEMINI.md): Diagnóstico exhaustivo y unificado sobre Keycloak 26.8.1, referentes de mercado, modelo Passwordless, arquitectura BYOK de IA, y sección 16 con la radiografía operativa y la matriz completa de pendientes reales a noviembre 2026.
6. [Auditoría Crítica de Arquitectura, Repositorio, Runtime y Procesos](2026-11-05-AUDITORIA-CRITICA-ARQUITECTURA-Y-PROCESOS.md): Diagnóstico exhaustivo ejecutado directamente en el servidor anfitrión (`legion-server`), evaluación de 8.834 tests automatizados con 100% de éxito, smoke test E2E en producción, métricas del host y contenedores Docker, radiografía de PostgreSQL/Keycloak y matriz de riesgos P0–P3 (timer de backups, script de tests y migración de recuperación).

## Informes por área

| Área | Informe |
| --- | --- |
| Backend IAM | [JWT, autorización, OTP y recuperación](2026-10-15-backend-iam.md) |
| Frontend y CI | [OIDC, navegador y GitHub Actions/Pages](2026-10-15-frontend-ci.md) |
| Keycloak y estándares | [Versiones, roadmap y recomendaciones](2026-10-15-keycloak-research.md) |
| Ciclo de vida de identidad | [Estados, carreras y garantías](2026-10-15-identity-deep.md) |
| UX/UI y rendimiento | [Pruebas visuales, interacción y laboratorio](2026-10-15-ux-performance.md) |
| Arquitectura | [Contratos, modularidad y mantenibilidad](2026-10-15-architecture-quality.md) |
| Operaciones | [Backups, restauración y resiliencia](2026-10-15-operations-resilience.md) |
| Datos y privacidad | [Persistencia, proyección y ciclo de datos](2026-10-15-data-privacy.md) |
| Integraciones y releases | [Dependencias externas y compatibilidad](2026-10-15-integrations-releases.md) |
| Confianza en pruebas | [Mocks, stack real y falsos verdes](2026-10-15-test-assurance.md) |
| Identidad en stack real | [Recuperación y contexto de autorización residual](2026-10-16-real-identity-validation.md) |
| Concurrencia y fallos | [Pruebas con PostgreSQL real](2026-10-15-concurrency-fault-validation.md) |
| Navegador profundo | [Respuestas tardías, espera y offline](2026-10-15-browser-deep-validation.md) |
| Artefacto y runtime | [Composición, aislamiento y apagado](2026-10-15-runtime-artifact-validation.md) |
| Auditoría Crítica de Arquitectura y Runtime (05/11/2026) | [Servidor, Procesos, IA BYOK, Tests y Operaciones](2026-11-05-AUDITORIA-CRITICA-ARQUITECTURA-Y-PROCESOS.md) |

## Fechas y trazabilidad

La primera auditoría y su primera ampliación se realizaron sobre `eb312e5`. Antes de versionarlas se actualizó main por fast-forward a `39979016ac6a939763e732820f875ea72072ea58`, que incorporó una auditoría de sesiones y correcciones independientes. La revisión final distingue hallazgos históricos de estado actual del código. Las observaciones de producción corresponden al momento de las sondas, no al último commit remoto por inferencia.

Las rutas `/tmp/...` citadas identifican evidencia temporal de ejecución y no forman parte de este repositorio. No deben interpretarse como scripts duraderos que otro clon tendrá disponibles. Se conservan en los informes los comandos, escenarios y resultados relevantes; donde falta un reproductor versionado o stack real se declara ese límite. Las cifras de tests pertenecen a sus ejecuciones descritas y no se suman entre repeticiones como cobertura única.

La publicación de estos documentos no corrige los problemas. Los cierres deben incluir commit de implementación, prueba de regresión y evidencia del entorno aplicable. Los cambios incorporados desde `3997901` no fueron hechos por esta auditoría y su presencia en git no prueba que el servicio desplegado ya los ejecute.

La cuarta etapa se ejecutó sobre `914441c`. Los [probes](probes/) son diagnósticos opt-in: algunos describen intencionalmente defectos observados y no deben incorporarse como pruebas de aceptación que canonizan esos defectos. El caso offline mantiene un resultado fallido sin atribución confirmada a producción. La limpieza del stack de prueba se verificó el 16/10.
