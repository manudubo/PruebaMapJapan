# Validación adicional: concurrencia, identidad y fallos parciales

Fecha: 15/10/2026, ejecución final 19:56 UTC. Complementa `2026-10-15-identity-deep.md`, `2026-10-15-data-privacy.md` y `2026-10-15-architecture-quality.md`: convierte varias inferencias anteriores en reproducciones contra PostgreSQL real. No incorpora correcciones de producto.

## Método y límites

Probe versionado opt-in: `docs/audits/probes/backend-deep-faults.probe.ts`, con configuración `backend-deep-faults.config.ts` en la misma carpeta. Se excluye de la suite habitual: sus aserciones describen defectos históricos y no deben preservar esos bugs como contratos de producto. Se reutilizó el harness adversarial y el `globalSetup` del proyecto. PostgreSQL 16 Alpine efímero, puerto loopback 35433, contenedor `travelmap-audit-deep-pg`; base exclusiva creada, migrada y eliminada por el harness. Sin conexiones ni escrituras a producción. El contenedor se elimina después de las pruebas.

Reales: aplicación Hono, middlewares, autorización y comprobaciones de ownership, firma/verificación RSA de JWT, validación Zod, Drizzle, constraints, locks y escrituras de PostgreSQL. Simulados: respuesta JWKS y envío de correo Mailpit. Las llamadas entran por `app.request`, sin socket HTTP ni proxy. Los JWT son emitidos por el harness, **no por un Keycloak real**. Las pruebas de cambio de email demuestran qué acepta el backend ante tokens firmados de ese estado; no prueban que la UI de Keycloak permita cualquier secuencia arbitraria. El rate limiting está desactivado por el setup de pruebas existente; no se infieren garantías antiabuso de este run.

Comando reproducible, con PostgreSQL efímero disponible:

```sh
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:35433/postgres ./node_modules/.bin/vitest run --config docs/audits/probes/backend-deep-faults.config.ts
```

Resultado final: **7/7 probes PASS**, 3,61 s totales, sin cobertura medida. PASS significa que se reprodujo exactamente el comportamiento documentado, incluidos defectos; no significa siete garantías de seguridad satisfechas. Log local: `/tmp/travelmap-deep-faults.log`.

## Resultados y relación con hallazgos previos

| Caso | Resultado observado | Interpretación |
| --- | --- | --- |
| Mismo POST de creación, mismo cuerpo y `Idempotency-Key` | 201, 201; IDs distintos | No existe deduplicación para esa operación. |
| Reorder bloqueado, INSERT intercalado, liberar lock | INSERT 201; reorder 200; índices `[0,0,1,2]` | Ventana TOCTOU reproducida; respuesta contiene tres actividades y DB cuatro. |
| OTP emitido a A; confirmar con token mismo `sub`, email B no verificado | Emisión 201; confirmación 200; perfil B verificado | Binding insuficiente entre prueba de email y dirección concreta. |
| Perfil T1=A, después T2=B, después reutilizar T1 aún vigente | 200, 200; email local vuelve a A | Tokens antiguos pueden revertir atributos persistidos. |
| `REQUIRE_VERIFIED_EMAIL=flase` con usuario no verificado | 403 `email_not_verified` | El typo permanece fail-closed en una ruta real. |
| Slug privado, publicar, consultar sin auth | 404 antes, 200 después; `user_id` excluido; notas y URL con query incluidos | Ownership interno protegido; proyección pública amplia confirmada. |
| Trigger SQL provoca excepción durante UPDATE del reorder | 500; índices originales `[0,1,2]` intactos | La sentencia es atómica frente a fallo de ejecución. |

### CF-01 — P1: OTP A→B confirma una dirección que no recibió ese challenge

Amplía IAM-B03 e ID-D02; no contabilizar como vulnerabilidad independiente duplicada. Se genera un token sin email verificado para A y se solicita código. El correo capturado confirma que el destinatario fue A. Se genera otro token con el mismo `sub`, email B y `email_verified=false`. Confirmar el código de A con B devuelve 200. `GET /api/users/me` devuelve B con `email_verified=true`.

Se revisaron guardas: token autenticado, sujeto igual, propósito `email_verify`, OTP correcto y vigente; no se cambiaron hashes ni tablas a mano. El gate de email está activado explícitamente. El defecto es que usuario+propósito no identifican la dirección cuya posesión se probó. No demuestra acceso a otra cuenta ni control del buzón B. Impacta la integridad del atributo verificado, los gates y los flujos que confían en él.

Aceptar una solución exige guardar dirección normalizada/versionado de identidad dentro del challenge; confirmar sólo contra ese estado y retirar challenges al cambiarlo. Evitar marcar una cuenta verificada permanentemente sin vincular esa prueba a la dirección. Repetir la secuencia con Keycloak real y con dos sesiones para cerrar toda la cadena.

### CF-02 — P1: claims válidos pero viejos revierten el perfil

Eleva ID-D01 de inferencia a reproducción backend+DB. T1 tiene `iat` 120 s anterior a T2; ambos permanecen vigentes y comparten sujeto. Tras leer B con T2, reutilizar T1 persiste A. No se viola la firma: se comprueba que el backend trata cada access token como fuente actual de atributos, sin control de frescura.

La corrección debe definir autoridad y versionado de atributos. Comparar `iat` sin diseñar cómo representar eventos, sesiones y concurrencia puede reemplazar un defecto por otro. La aceptación requiere impedir regresión T2→T1 y coordinar revocación, email verificado, recuperación y conflictos de email. Este run no usa refresh tokens ni demuestra comportamiento del endpoint de refresh de Keycloak.

### CF-03 — P2: validación y aplicación del reorder no comparten una vista estable

Confirma la hipótesis del documento de datos. Barrera determinista: una transacción auxiliar bloquea las filas existentes con `FOR UPDATE`; el reorder pasa su SELECT de IDs y se espera en el UPDATE; se confirma un INSERT nuevo con índice 0; se libera el bloqueo. El reorder acepta el conjunto anterior y devuelve 200, dejando índices `[0,0,1,2]`.

No es escritura en actividades ajenas: el UPDATE conserva `day_id` y IDs autorizados. Tampoco demuestra corrupción parcial de una sentencia: CF-06 confirma rollback completo ante error SQL. La inconsistencia está entre operaciones concurrentes legítimas. El test previo de veinte reorders concurrentes no cubre INSERT entre validación y UPDATE.

Opciones: versión optimista del agregado que incluya inserts/deletes/reorder y 409 ante versión vieja; o bloqueo del día compartido por todas las operaciones que cambian el conjunto. Una transacción READ COMMITTED aislada que sólo envuelva SELECT/UPDATE no elimina automáticamente la ventana. Definir además si índices deben ser únicos, qué ocurre al borrar y cómo se inserta por defecto.

### CF-04 — P2: retry del POST con resultado desconocido puede duplicar creación

El probe ejecuta un POST que confirma en DB, descarta su resultado a efectos del flujo y repite cuerpo+`Idempotency-Key`; obtiene dos viajes distintos. Es una simulación del **reintento tras resultado desconocido**, no una pérdida física de respuesta TCP. No se inyectó corte de red ni se usó la cola frontend. Confirma ausencia de deduplicación backend para crear viajes, condición que hace peligroso generalizar retries automáticos.

No extrapolar a que todo destino fechado se duplica: los triggers anti-solapamiento de destinos pueden impedirlo. Una constraint de negocio tampoco sustituye idempotencia: puede convertir el retry de una operación ya exitosa en error, sin devolver el recurso original.

Aceptación: clave estable por operación, usuario y tipo; registro atómico del resultado; misma clave con payload distinto produce conflicto; replay devuelve resultado original; política de retención y concurrencia definida. Cubrir también dos requests simultáneos con la misma clave y fallo entre commit y respuesta.

### CF-05 — P2 / privacidad: proyección pública amplia confirmada

Amplía DATA-P01. Con datos sintéticos, tras publicar el viaje aparecen notas de actividad y una URL de mapas cuya query incluye `booking=secret`. Se mantiene excluido `user_id`; el slug privado antes de publicar responde 404. No se encontró bypass de privacidad de viajes privados en este caso.

La decisión de producto pendiente es si todo lo editable debe volverse compartible. Una nota puede contener información distinta del itinerario que se desea mostrar y una URL puede llevar identificadores de reserva. No afirmar filtración real de datos personales: se usó exclusivamente un marcador artificial. Recomendar proyección pública por allowlist, campos privados explícitos y preview del resultado anónimo antes de publicar.

### CF-06 — Control favorable: fallo dentro del UPDATE no deja reorder parcial

Un trigger temporal `BEFORE UPDATE` de la base efímera lanza una excepción al tocar una actividad elegida. El endpoint devuelve 500; al releer la DB permanecen IDs e índices originales. El trigger y función se eliminan en `finally`. Los logs locales muestran el error con parámetros redactados. Este probe no incluye una aserción específica sobre el cuerpo del error. Valida la atomicidad de la sentencia SQL, no una transacción general entre todas las operaciones de negocio.

## Qué sigue sin quedar cubierto por este run

- Pérdida física de respuesta después del commit, cortes TCP y comportamiento real de la cola frontend ante ese error.
- Reinicio del proceso y DB durante escrituras, agotamiento del pool, disco lleno, failover y reconexión. Sólo se inyectó fallo SQL de una sentencia.
- Email change/OTP y atributos viejos con tokens emitidos por Keycloak real, refresh token rotation, logout y múltiples sesiones reales.
- Presión sostenida con múltiples réplicas, rate limiting distribuido, equidad de cuotas y SLO de latencia.
- Vista consistente de lecturas multi-query del dashboard mientras otras sesiones borran/publican/editan.
- Restore y pruebas de recuperación destructivas, reservas de disco, réplica y PITR.
- Mutaciones parciales entre Keycloak, backend y correo; outbox, compensación y retry de administración IdP.

Estas limitaciones requieren laboratorios aislados o una ventana operativa explícita para fallos disruptivos. Crear usuarios de producción puede validar flujos normales, pero no es necesario ni suficiente para simular de forma segura caída de DB, red o proceso.

## Incidencias del propio ensayo

El primer intento no pudo conectarse a loopback por el sandbox y no ejecutó pruebas. Se repitió con permiso de conexión. El siguiente ejecutó 5/6 probes: el de OTP falló porque el harness no había declarado entorno de desarrollo para el transporte Mailpit simulado. Se corrigió únicamente el probe (`ENVIRONMENT=development`, `REQUIRE_VERIFIED_EMAIL=true` explícito); luego pasaron 6/6. Se añadió el control de fallo SQL y se ejecutó el archivo completo: 7/7. Esos fallos iniciales no se contabilizan como bugs de producto.
