# Validación del artefacto, aislamiento y apagado

Base de código: `914441c` (cambios de producto de `3997901`). Inspección de metadatos de producción de solo lectura y compilación local; no reconstrucción ni sustitución de imágenes desplegadas.

## Qué se comprobó realmente

| Contenedor observado | Usuario configurado | Root filesystem | Capacidades / no-new-privileges | Límite memoria / CPU |
| --- | --- | --- | --- | --- |
| Backend | node | Solo lectura | cap_drop ALL; no-new-privileges | 256 MiB / 1 CPU |
| Keycloak | 1000 | Escritura | no-new-privileges; sin cap_drop declarado | 1 GiB / 2 CPU |
| Proxy Caddy | Sin USER explícito en configuración | Solo lectura | cap_drop ALL; no-new-privileges | 128 MiB / 0,5 CPU |
| Postgres | Sin USER explícito en configuración | Escritura | no-new-privileges; sin cap_drop declarado | 512 MiB / 1 CPU |

Todos informaron privileged=false y restart=unless-stopped. Backend ejecuta Node **22.23.3**. Un USER vacío en metadata **no demuestra** que el proceso servidor siga como root: los entrypoints pueden bajar privilegios. No se interpretó cap_drop ausente como explotación ni se inspeccionaron variables de entorno con secretos.

El backend tiene un aislamiento razonable para este despliegue. Para Keycloak/Postgres, evaluar reducción de capacidades y permisos usando sus necesidades reales y pruebas de arranque/escritura; no copiar el mismo perfil sin validar. No se comprobó AppArmor/seccomp efectivo, permisos completos de volúmenes ni exposición integral del host.

## RA-01 — P2 de trazabilidad: etiquetas locales no vinculan de forma inequívoca imagen y commit

`deploy/selfhost/backend/Dockerfile` y `deploy/selfhost/keycloak/Dockerfile` usan tags de imagen base y no añaden una revisión del proyecto al runtime. Las imágenes observadas tienen ID/digest local, pero las etiquetas del backend son de Compose; las de Keycloak describen principalmente el upstream 26.6.1. Ese revision de upstream no es el commit de TravelMap ni de sus themes.

Consecuencia: conocer el SHA actual del checkout o la fecha de creación no permite demostrar qué fuentes del proyecto ejecuta un contenedor. Hay digest local: no afirmar ausencia de toda identidad del artefacto. Faltan manifest de build y vínculo verificable fuente→dependencias→imagen→despliegue.

Cierre: registrar commit del proyecto, identidad de builder, digest de bases y del resultado, lockfile y parámetros públicos de build; SBOM/proveniencia vinculadas a ese digest. Exponer versión sanitizada en health o metadatos internos y conservar manifest de release. No añadir secretos de build a labels ni a endpoints.

## RA-02 — P2 de superficie: el bundle conserva transportes alternativos y SDKs no usados por cada configuración

Se compiló `backend/src/server.ts` con esbuild y metafile, a `/tmp/travelmap-audit-server.mjs`, sin reemplazar el bundle de producción. El archivo resultante mide **1.432.630 bytes** sin minificar; no es tamaño gzip ni memoria residente. Hay **26 paquetes** con bytes retenidos en el output.

| Paquete | Versión local | Bytes retenidos atribuidos por esbuild |
| --- | --- | --- |
| svix | 1.92.2 | 278.923 |
| drizzle-orm | 0.45.2 | 221.653 |
| @neondatabase/serverless | 0.10.4 | 193.172 |
| zod | 3.25.76 | 121.004 |
| postal-mime | 2.7.4 | 106.384 |
| pg | 8.20.0 | 85.308 |
| hono | 4.12.32 | 70.190 |
| resend | 6.12.3 | 35.476 |
| @hono/node-server | 1.19.14 | 19.159 |

El resto incluye los adaptadores y parsers de pg y dependencias de webhooks. Esto confirma que `npm audit --omit=dev` no es un inventario del backend desplegable: pg y @hono/node-server figuran como devDependencies pero llegan al bundle. También se retiene código de Neon y Resend aunque esta configuración de producción observada use pg y SMTP. Retención no prueba que cada parser sea accesible desde una ruta HTTP; el riesgo requiere análisis de llamadas y configuración.

Mejora: comparar entrypoints/artefactos por runtime o carga condicional de adaptadores, sin fragmentar innecesariamente una app pequeña. Criterio útil es menos superficie y claridad de mantenimiento, no perseguir bytes por estética. El bundle declara imports externos opcionales `pg-native` y `@react-email/render`; comprobar que las ramas que los necesitan no se habiliten accidentalmente en runtime sin módulos. El flujo de correo actual usa HTML y no se demostró fallo por esos imports.

Reproducción de análisis, desde raíz:

```sh
./node_modules/.bin/esbuild backend/src/server.ts --bundle --platform=node --target=node22 --format=esm --outfile=/tmp/travelmap-audit-server.mjs --external:pg-native --metafile=/tmp/travelmap-audit-server-metafile.json
```

Los bytes son de esta compilación de análisis, sin el banner del build oficial. No se afirma igualdad binaria con `/app/server.mjs` de producción, ni es un SBOM completo del sistema operativo de la imagen.

## Alcanzabilidad: dos avisos que no deben inflarse

- El aviso [Hono CORS ReDoS](https://github.com/advisories/GHSA-8j4g-w8fx-2239) afecta la ruta que refleja Access-Control-Request-Headers cuando allowHeaders está vacío/no configurado. `backend/src/middleware/cors.ts:114` declara Content-Type y Authorization. El paquete local está en rango afectado, pero esa ruta descrita no se alcanza bajo esta configuración. Actualizar igualmente por el resto de avisos y mantenimiento; no atribuir DoS reproducido.
- El aviso [@hono/node-server serve-static Windows](https://github.com/advisories/GHSA-frvp-7c67-39w9) afecta versión local 1.19.14; el backend observado corre Linux y no se encontró serveStatic en su entrypoint. No se demuestra exposición a ese traversal. La presencia de paquete afectado y explotación concreta son afirmaciones diferentes.

No se ejecutaron payloads de agotamiento contra producción. Los otros avisos del informe inicial requieren análisis individual de funciones y versiones, no extrapolación de estos dos descartes.

## RA-03 — P2 de disponibilidad: el plazo de apagado no limita la limpieza posterior

`backend/src/node/runtime.ts:100-119` limita la espera de conexiones HTTP y luego hace `await cleanup()` sin deadline. `backend/src/server.ts:59` pasa `closeDbPools`; `backend/src/db/index.ts:105-108` espera `pool.end()` de los pools. Una consulta/cliente que no termina puede extender la limpieza más allá de SHUTDOWN_TIMEOUT_MS. No se observó ese bloqueo en producción.

Reproducción ejecutada con la función real, servidor simulado y limpieza que nunca resuelve: timeout de drenaje=25 ms; a 101 ms la promesa seguía pendiente. El probe versionado [shutdown-cleanup.mts](probes/shutdown-cleanup.mts) no abre conexiones ni altera datos. Resultado esperado del diagnóstico: cleanup_still_pending. Eso reproduce la falta de deadline total, no un fallo real de pg.

La cancelación forzada del runtime por Docker puede poner otro límite externo; no garantiza cierre limpio ni que el plazo configurado por la aplicación sea total. Definir deadline de ciclo completo, tratamiento de queries y límites de shutdown del orquestador. Evitar liberar conexiones antes de que commits válidos terminen o presentar respuesta como no ejecutada cuando el resultado es incierto.

## Controles que evitaron falsos positivos

- No hay `.dockerignore` raíz, pero sí `deploy/selfhost/backend/Dockerfile.dockerignore` y el equivalente Keycloak. Ambos aplican allowlist del contexto y excluyen archivos no necesarios; no hay evidencia para afirmar que el build copie `.env` por esa ausencia.
- El Dockerfile final de backend copia bundles, no todo node_modules ni el workspace completo, y ejecuta USER node. La imagen tools sí contiene dependencias de construcción para tareas operativas; no confundir targets.
- Configuración se valida antes de abrir el socket, incluyendo transporte de correo. Se preserva como fortaleza: una auditoría no debe proponer un nuevo framework para reemplazar un control ya existente.
- Timeouts HTTP entrantes y de conexión a DB no equivalen a deadline de una query, de una operación sensible ni de todo el apagado. Deben tener nombres, métricas y pruebas separados.

## Verificación y límites

PASS compilación de análisis y lectura de metafile; PASS ejecución del probe como reproducción; metadata Docker y versión Node consultadas sin secretos. No se escanearon capas OS con Trivy/Grype, no se verificó firma/proveniencia upstream, no se hizo benchmark de arranque o memoria ni prueba de parada de producción. Estas brechas siguen abiertas y no se sustituyen con este inventario.
