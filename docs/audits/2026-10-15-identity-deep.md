# Identidad: segunda revisión del ciclo de vida

Actualización: ID-D01 y el vínculo OTP/dirección ahora tienen [reproducciones con Postgres real](2026-10-15-concurrency-fault-validation.md); las secciones siguientes conservan la naturaleza de evidencia de la revisión inicial. También se añadió [validación de recuperación con Keycloak real](2026-10-16-real-identity-validation.md), con alcance y rama comprobada explícitos.

Fecha: 15/10/2026. Revisión estática especializada, adicional a `2026-10-15-IAM-AUDIT.md`. No cambia producto, realm ni datos. Se aplicó ECC security-review. Este documento separa comportamiento visible en código, inferencias que requieren reproducción y escenarios todavía no ejecutados. No atribuye a esta ampliación las pruebas del primer informe.

## Qué faltaba realmente

La primera auditoría cubría bien la entrada al sistema y varias defensas locales: JWT, PKCE, autorización por propietario, OTP, recuperación y configuración declarada de Keycloak. Eso no demuestra la integridad del ciclo completo. Faltaba probar transiciones entre estados y entre sistemas: correo antiguo/nuevo, dos tokens simultáneos, cuenta deshabilitada/eliminada, recuperación parcialmente aplicada, credenciales creadas mientras se recupera, vuelta atrás desde un backup y enlace público republicado. Es ahí donde pueden contradecirse dos controles individualmente correctos.

Tampoco se ejecutó una certificación de autenticadores reales en esta ampliación: passkey sincronizada, llave física, dispositivo sin biometría, pérdida de dispositivo, recuperación entre navegadores y confirmación de reautenticación en la versión desplegada de Keycloak. La presencia de tests de tema o mocks del Account API no prueba esas garantías.

## Hallazgos y límites defendibles

### ID-D01 — Las peticiones con tokens antiguos pueden revertir el correo local (P1, inferencia directa del código)

`backend/src/middleware/user.ts:42` aprovisiona/sincroniza el perfil desde el JWT en cada petición. `backend/src/db/queries/users.ts:197` cambia el correo si difiere, sin comparar `iat`, versión del perfil ni fecha de cambio en Keycloak. `UserClaims` en ese mismo archivo:138 sólo transporta subject, email y nombre. Un token firmado y todavía válido es evidencia de una emisión anterior, no un registro actualizado del perfil.

Secuencia que debe convertirse en prueba de integración: emitir T1 con A; cambiar a B en Keycloak y emitir T2; enviar T2, luego T1 desde otra pestaña; observar B→A en DB. Repetir en paralelo y alternar respuestas. El nombre también puede oscilar. La revisión estática demuestra la ausencia de orden causal; esta ampliación no ejecutó ese escenario contra el IdP.

Esto amplía IAM-B01: aunque se corrigiera el timestamp de verificación al cambiar correo, un token antiguo podría restaurar A y reiniciar el ciclo. Además `recovery.ts:157` resuelve por el correo almacenado mientras `keycloak-admin.ts:150` busca por el correo actual de Keycloak. Resultado posible: recuperación indisponible o correo de recuperación dirigido a un estado obsoleto. No se demuestra toma de otra cuenta: el reset exige coincidencia exacta en Keycloak y rechaza ambigüedad.

Cierre: definir una fuente/versionado de atributos, impedir regresiones por tokens antiguos y probar T1/T2 en ambos órdenes. No basta añadir una comparación de strings ni confiar en que el frontend siempre refresque.

### ID-D02 — El challenge prueba una cuenta, sin quedar ligado al correo que debe verificar (P1; extensión de IAM-B01)

`backend/src/db/schema.ts:218` modela OTP por `user_id`, hash, caducidad y propósito, sin dirección destino/versionado de identidad. `routes/auth.ts:112` lo envía al email del token; `routes/auth.ts:138` lo valida por usuario y propósito; `routes/auth.ts:147` marca al usuario verificado. `markEmailVerified` (`db/queries/users.ts:107`) registra una prueba permanente para ese usuario.

Secuencia pendiente: solicitar código para A; cambiar a B antes de confirmar; confirmar el código de A con sesión B. La verificación debe quedar ligada a A o invalidarse, nunca heredar B. Repetir también con `password_change`, donde el challenge se comprueba por userId y propósito (`password-change.ts:114`) y el cambio se aplica por subject (`:124`). Esto último mantiene bien el destinatario de la operación, pero no demuestra que la prueba de correo siga siendo actual tras una mutación del perfil.

Cierre: challenge ligado a dirección normalizada/versión, invalidación atómica con cambio y comparación al consumir. El propósito separado ya evita reutilizar directamente un código de recuperación como código de cambio de contraseña; debe conservarse.

### ID-D03 — Deshabilitar/eliminar usuario no revoca inmediatamente los JWT aceptados por la API (P2; límite arquitectónico verificable)

`middleware/auth.ts:48` sólo llama a `verifyJwt`. No consulta estado enabled, sesión actual, introspección ni una marca de revocación. El aprovisionamiento local parte del subject firmado. La configuración declarada limita access tokens a cinco minutos (`terraform/keycloak/main.tf:111`), pero este documento no vuelve a medir el lifespan efectivo del realm.

Por tanto el backend no puede distinguir un JWT válido emitido antes de bloquear/eliminar al usuario de otro emitido para una cuenta activa. Finalizar refresh/SSO no equivale a revocar lo ya emitido. No es una falla de firma, y puede ser una decisión razonable si se acepta explícitamente esa ventana. Para una referencia IAM se necesita un SLA de revocación por operación: lectura habitual, escritura, cambio de credenciales y respuesta a compromiso.

Prueba pendiente: T válido, bloquear/eliminar en realm de pruebas, ejecutar GET y PATCH con T, repetir tras logout global, cambio de contraseña, `notBefore` y expiración. Verificar también que una petición antigua no recrea una fila eliminada localmente. Solución posible: expiración corta más estado local/eventos de seguridad para operaciones críticas; la elección requiere decidir disponibilidad versus revocación inmediata.

### ID-D04 — No hay garantía de nivel/frescura de autenticación en operaciones de negocio (P2, brecha de objetivo)

La búsqueda de `acr`, `amr`, `auth_time` en backend y Terraform no encontró una política que los exija. El cambio de contraseña sí tiene un OTP específico y actúa sobre `sub`, lo cual es una defensa concreta. Sin embargo eso no expresa una garantía general de autenticación reciente o resistente a phishing. Un login con passkey y uno con contraseña recuperada desembocan en el mismo modelo de autorización de la API.

No se propone añadir MFA a cada click. Definir operaciones sensibles y su prueba requerida: publicar itinerarios privados, gestionar recuperación y autenticadores, exportar/borrar datos y cambiar atributos de contacto. Confirmar qué contexto emite Keycloak y exigirlo en servidor cuando corresponda; un `prompt` solicitado sólo por UI no constituye enforcement del backend. No afirmar AAL2 por usar WebAuthn: importa UV, recuperación y política completa.

### ID-D05 — La protección de última passkey observada es una decisión de UI (P2 pendiente de validar en Keycloak)

`frontend/src/pages/profile.ts:194` decide con `credentialCount === 1`, obtenido antes de abrir el diálogo. Para borrar usa AIA `delete_credential:<id>` (`:224`); para registrar usa AIA estándar (`:213`). Eso es preferible a implementar WebAuthn propio. Pero el conteo de UI puede quedar obsoleto entre pestañas y no constituye una garantía del servidor.

No se afirma que Keycloak permita eliminar la última credencial: debe probarse en el realm aislado, incluyendo dos borrados concurrentes y entrada directa al flujo AIA sin la pantalla. También distinguir última passkey de último método utilizable: una contraseña presente, recovery accesible o segunda passkey sincronizada no significan necesariamente un dispositivo independiente. La descripción “another device” no puede deducirse sólo del número de credenciales.

### ID-D06 — Publicar de nuevo reutiliza la capacidad de acceso anterior (P2 privacidad; comportamiento de producto)

`db/schema.ts:75` crea `public_slug` al insertar. `db/queries/trips.ts:176` actualiza los campos recibidos sin rotarlo; la lectura exige `is_public=true` (`:224`). Hacer privado sí corta lecturas posteriores en origen, y hay prueba existente en `routes/public.test.ts:48`. Pero privado→público restaura acceso al mismo enlace a quien lo obtuvo antes. No hay ACL por destinatario ni invitación autenticada en esa ruta.

Un UUID aleatorio reduce enumeración; no garantiza confidencialidad frente a destinatarios anteriores, historial, copia del enlace o cachés. La proyección pública excluye user_id pero incluye deliberadamente hoteles/fechas/coordenadas (`queries/trips.ts:211`). Cierre: decidir entre “pausar publicación” y “revocar enlace”, ofrecer rotación y explicar alcance de datos antes de compartir. Añadir tests republicación/revocación/cache y verificar qué política reciben respuestas anónimas: `middleware/security.ts:55` aplica no-store automáticamente cuando hay Authorization, condición que no cubre esta ruta pública.

## Consistencia distribuida y operaciones parcialmente aplicadas

`recovery.ts:170` consume el código antes de cambiar contraseña y `keycloak-admin.ts:181` llama después a limpieza best effort. Si reset se aplicó pero se perdió la respuesta, el servidor puede liberar el OTP como retryable; no hay transacción atómica entre PostgreSQL y Keycloak. Un segundo intento puede aplicar otra contraseña. Es un caso de incertidumbre distribuida, no una prueba de doble consumo del OTP: el consumo SQL sí es atómico.

La limpieza de credenciales y sesiones también puede fallar tras éxito del reset. IAM-B02 ya documentaba la falta de revocación general; falta además medir estados parciales y reconciliación, no sólo contar respuestas HTTP. `keycloak-admin.ts:259` enumera sesiones y borra una por una: nuevas sesiones creadas entre ambas etapas requieren una política específica. Para squatting, enumerar credenciales y después borrarlas tiene la misma ventana si el atacante conserva acceso durante el proceso.

Probar con proxy simulado: aplicar reset y cortar respuesta; fallar el tercer DELETE; timeout de logout; deshabilitar usuario entre GET y PUT; cambiar correo entre búsqueda por email y reset por id; crear una sesión/credencial entre listado y borrado. Aceptación: respuesta honesta, estado final comprobable, código no reutilizable fuera del flujo autorizado, evento de reconciliación y revocación según SLA. No esconder estos casos bajo un simple “try again”.

## Desaprovisionamiento y control del titular: cobertura funcional ausente

`backend/src/routes/users.ts` expone GET/PATCH `/me` y GET `/me/trips`; no hay un flujo DELETE de cuenta en ese router. El esquema local de usuario (`db/schema.ts:29`) no tiene estado de suspensión, tombstone de identidad ni fecha de eliminación. No se encontró un flujo de producto que coordine borrar identidad Keycloak, perfil, itinerarios, OTP y enlaces compartidos. Esto no demuestra incumplimiento legal: demuestra que la auditoría no puede atribuir una garantía integral de desaprovisionamiento o ejercicio de borrado a la aplicación actual. El informe operativo general debe cubrir backups/retención por separado.

Además, un correo reciclado debe producir una identidad nueva sin acceso a la anterior, y a la vez existir un procedimiento legítimo de recuperación/migración para quien conserve su subject. La protección actual contra auto-merge por email es correcta, pero no sustituye ese procedimiento: puede bloquear el aprovisionamiento del nuevo subject si una fila antigua sigue reservando el correo. Documentar quién resuelve el conflicto y con qué pruebas, sin mover propiedad de viajes por mera coincidencia de dirección.

## Matriz de cobertura y escenarios que faltan

| Área | Evidencia inspeccionada | Lo que todavía no se ha demostrado | Escenario/criterio de referencia |
|---|---|---|---|
| Alta passkey-first | Terraform flow y tests de tema existentes | Dispositivo real, abandono de alta y squatting completos | Alta interrumpida; dueño del buzón recupera; antiguo actor no conserva sesiones ni métodos |
| UV/discoverable | `main.tf:188` declara UV required | Garantía efectiva en todos los autenticadores | Intentar UV ausente y verificar rechazo server-side |
| Registro de otra passkey | AIA de `profile.ts:97` | Reautenticación, cancelación, expiración y múltiples pestañas | No añadir autenticador con contexto insuficiente; retorno correcto tras cancelar |
| Borrado y rename | UI y AIA inspeccionados | Último método y carreras en IdP | Dos borrados concurrentes; acceso directo AIA; credencial ajena |
| TOTP/recovery codes | Sin flujo específico encontrado en Terraform/app | No puede atribuirse soporte auditado | Si se habilita: enrolamiento confirmado, secreto no logueado, codes de un uso, reset separado |
| Email | Código y tests locales previos | Mutaciones y tokens simultáneos | A→B con challenge A; T2→T1; conflictos de email y distintas mayúsculas |
| Recuperación | Implementación, tests adversariales existentes inspeccionados | Limpieza real y respuesta perdida | Mailbox perdido, passwordless-only, actor concurrente, retry tras reset aplicado |
| Sesiones | JWT offline, Account/AIA y logout | Bloqueo/desaprovisionamiento y cascada efectiva | Dos navegadores/dispositivos; JWT capturado; refresh reuse concurrente |
| Cuentas borradas | Subject estable y no auto-merge por correo | Purga/orfandad, retención y restauración | Eliminar usuario KC; recrear mismo correo con nuevo sub; no heredar itinerarios |
| Federación/linking | Sin recursos de proveedores federados encontrados | Fuera del alcance funcional actual | Antes de añadir: no auto-link por email no verificado, unlink con método restante y reautenticación |
| Invitaciones | Referencia a `scripts/add-user.sh`, emailVerified=true | Prueba de posesión real y entrega segura de bootstrap | Diferenciar invitación administrativa de buzón demostrado; token ligado a destinatario, TTL y uso único |
| Compartición | Capacidad UUID e is_public | Revocación fuerte y semántica republicación | Enlace viejo no revive si usuario pidió revocarlo; caché y previews respetan política |
| Privacidad | Datos públicos explícitos, user_id excluido | Exportación, borrado, retención, backups | Catálogo de datos, destinatarios, eventos y propagación de borrado con política declarada |
| Operador/administrador | Cliente recovery con manage-users | Separación de funciones efectiva y respuesta a abuso | Cuenta de servicio no puede modificar admin/otro realm; registrar operaciones y alertas sin secretos |
| Migración/restore | Constricción de email evita auto-merge | Consistencia temporal entre KC y DB restaurados | Restore a instantes distintos; códigos/sesiones previos no recuperan autoridad descartada |

## Qué preservar y cómo priorizar

Preservar la identidad por subject, el rechazo de auto-merge por email (`users.ts:122`), separación de propósitos OTP, límites atómicos de intentos, filtrado de propietario dentro del UPDATE (`trips.ts:186` en queries) y el uso de los flujos nativos del IdP. Son decisiones buenas y concretas, no conviene reemplazarlas por abstracciones locales menos probadas.

Orden recomendado: (1) modelar email como atributo versionado con verificación ligada al valor y desafíos; (2) explicitar SLA de revocación y cerrar recuperación/limpieza con evidencia de estado final; (3) pruebas reales del lifecycle de autenticadores y carreras; (4) semántica privacidad de enlaces, retención y desaprovisionamiento; (5) matriz de contexto/frescura para operaciones sensibles. Federación, SCIM, wallets o nuevos protocolos deben entrar sólo con una necesidad y un threat model: añadir superficie no transforma por sí solo la web en referencia IAM.

## Verificación de esta ampliación

Se inspeccionaron código, Terraform y suites existentes; no se cambió producción ni se ejecutaron operaciones destructivas. Se intentó `npm test --workspace=backend -- src/auth/keycloak.test.ts src/auth/keycloak-token-type.test.ts src/middleware/auth.test.ts src/routes/auth-flows-contract.test.ts`: **no ejecutó pruebas**, porque globalSetup exige Postgres y el sandbox rechazó conexión a localhost:5432 (EPERM). No equivale a una regresión del producto ni a PASS. Los resultados de las suites anteriores permanecen en el informe original y no se reinterpretan como cobertura de los escenarios nuevos. Cobertura de esta ampliación no medida.
