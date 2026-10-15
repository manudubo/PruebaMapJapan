# Ampliación de auditoría: arquitectura y calidad del código

Fecha: 15 de octubre de 2026. Alcance: revisión estática de frontend, backend, contratos, persistencia del editor, integración con identidad y mecanismos de prueba. Se aplicaron `ecc:coding-standards` y la guía `agents/code-reviewer.md`. No se modificó código de producto ni producción.

## Dictamen

El repositorio tiene una base mejor que la que sugeriría una lectura superficial de sus archivos grandes: TypeScript estricto, validadores centrales, consultas de ownership reutilizables, lógica pura del editor separada de las vistas, cola de guardado, manejo central de errores del servidor y pruebas de fidelidad de los dobles. La deuda más importante está en las fronteras: el contrato HTTP no es la fuente del tipado frontend, la infraestructura HTTP importa presentación, distintas llamadas autenticadas siguen políticas distintas y el mecanismo de retry no expresa si una operación se puede repetir con seguridad.

No recomiendo una reescritura ni introducir un framework para resolverlo. Recomiendo hacer explícitos esos contratos y conservar las piezas ya reutilizables. Dividir un archivo por número de líneas no resolvería ninguno de los dos defectos reproducidos abajo.

## Hallazgos priorizados

| ID | Prioridad | Naturaleza y confianza | Resultado |
|---|---|---|---|
| AQ-01 | Alta | Riesgo de integridad; mecanismo reproducido en simulación unitaria | Reintentar una creación cuya respuesta se perdió puede duplicarla o desincronizar el modelo local si una guarda rechaza el segundo INSERT. |
| AQ-02 | Media | Defecto UX reproducido | El checklist de contraseña acepta casos que la política real rechaza. |
| AQ-03 | Media | Riesgo de disponibilidad confirmado por código | Las llamadas generales y de códigos no ofrecen deadline ni cancelación; una petición pendiente bloquea la cola. |
| AQ-04 | Media | Deuda contractual demostrable | Los tipos de respuesta mienten sobre IDs y se reutilizan como tipos de escritura. |
| AQ-05 | Media | Deuda de arquitectura demostrable | Un ciclo runtime enlaza HTTP, UI de sesión y verificación de correo. |
| AQ-06 | Media | Inconsistencia de integración demostrable | Perfil y geocoder evitan parte de la política común de sesión y errores. |
| AQ-07 | Baja | Deuda de reuso, no fuga demostrada en navegación actual | El editor montable carece de contrato completo de desmontaje. |
| AQ-08 | Baja | Deuda de prevención | Los checks de tipos no sustituyen reglas automáticas de fronteras/imports ni pruebas de contratos evolutivos. |

### AQ-01: reintento de una creación con resultado desconocido

Evidencia: `frontend/src/pages/trip-edit/saveQueue.ts:177` ejecuta la operación y solo la retira cuando su promesa resuelve; en `:211` programa un nuevo intento ante errores transitorios. `store.ts:243` encola `createDestination` y solo en `:256` incorpora el ID del resultado. `backend/src/db/queries/destinations.ts:61` hace un INSERT nuevo por llamada; el schema de destinos no contiene clave de idempotencia ni unicidad que represente esta operación.

Caso concreto: el servidor confirma el INSERT, pero el cliente no recibe la respuesta por una interrupción de conexión. El `fetch` falla, la cola conserva la operación y vuelve a ejecutar la creación. El resultado depende de las guardas del recurso; no todos los destinos se pueden duplicar:

- Para un destino con fechas completas y duración positiva, el trigger de `backend/src/db/migrations/0008_date_coherence.sql:148` rechaza el segundo INSERT por solapamiento con el primero, mediante `DC001`. El middleware lo convierte en 422; `SaveQueue` lo clasifica permanente y ejecuta `onDrop`, que en `store.ts:259` elimina el destino local. El destino del primer intento permanece en servidor: el usuario ve un fallo y la entidad desaparece localmente aunque se guardó. El default de dos noches hace que este caso sea relevante.
- Para un destino sin fechas, o un intervalo de cero noches sin otro solapamiento, esa guarda no deduplica: comprueba fechas no nulas y usa desigualdades estrictas. `model.ts:232` permite sugerir fechas nulas si el viaje no tiene inicio, o un fin igual al inicio al limitarse por el final del viaje. En esos casos el segundo INSERT puede producir dos destinos y el modelo local conocer solo el último.
- Para actividades, `backend/src/db/queries/activities.ts:52` inserta una fila por llamada y `schema.ts:186` no contiene unicidad de operación; el trigger de coherencia citado cubre trips/destinations/days, no actividades. También existe el camino de duplicación al repetir una creación confirmada cuya respuesta se perdió. No se afirma que todas las creaciones de días tengan el mismo resultado sin analizar sus guardas específicas.

El retry SQL de deadlocks no protege contra este escenario: reintenta otra clase de fallo, dentro del servidor. Las restricciones de negocio son valiosas, pero no sustituyen recuperar el resultado del primer intento.

Se reprodujo la semántica de `SaveQueue` con una operación simulada que añade una fila y luego pierde la respuesta en el primer intento: la cola termina en idle y hay dos filas simuladas. Esto demuestra el mecanismo, no afirma que se hayan observado duplicados reales ni que se haya cortado una conexión de producción.

Corrección propuesta: incluir una clave estable por operación de creación y deduplicarla de forma atómica en el backend, asociada al usuario y operación; rechazar reutilización de la misma clave con contenido incompatible. Alternativamente, usar IDs de recurso generados por cliente y una escritura con semántica idempotente. No deduplicar por nombre de ciudad: dos visitas a la misma ciudad pueden ser legítimas. La API de la cola debería expresar `safe-to-retry`/resultado desconocido en lugar de asumir que todo error transitorio permite repetir cualquier operación.

Criterio de aceptación: probar commit con respuesta perdida, reintentos concurrentes, clave repetida con payload diferente y usuario diferente. El resultado debe ser una sola entidad y un resultado recuperable. No añadir abort/timeouts a mutaciones sin resolver también esta ambigüedad.

### AQ-02: la política de contraseña se duplicó y ya divergió

Evidencia: `frontend/src/auth/passwordRules.ts:27` compara correo y contraseña con trim y minúsculas, exige longitud y coincidencia. `backend/src/auth/password-policy.ts:32` además rechaza NUL, blanco, normaliza NFKC y prohíbe que una parte contenga a la otra. El comentario frontend dice que refleja el servidor, pero no lo hace completamente.

Cuatro casos ejecutados con confirmación igual a contraseña y correo `ana@example.com`:

| Entrada | Checklist frontend | Backend |
|---|---|---|
| 12 espacios | Todos cumplidos | `blank` |
| `prefix-ana@example.com` | Todos cumplidos | `matches_email` |
| `ＡＮＡ＠ＥＸＡＭＰＬＥ．ＣＯＭ` | Todos cumplidos | `matches_email` |
| 11 dígitos seguidos de U+0000 | Todos cumplidos | `contains_nul` |

La seguridad se conserva porque el servidor rechaza; falla la promesa UX de requisitos cumplidos. Esto afecta recuperación y cambio de contraseña. Solución: una política pura compartida o casos de conformidad compartidos que ambos entornos deban satisfacer; mapear motivos al checklist y mensajes accesibles. El backend continúa siendo autoridad. No importar módulos de infraestructura backend en el bundle para compartir estas reglas.

### AQ-03: timeout visual y cancelación de transporte son contratos distintos

Evidencia: `frontend/src/api/client.ts:42` no acepta `signal` ni deadline; el `fetch` en `:141` carece de ambos. `frontend/src/api/authFlows.ts:62` tiene la misma limitación. La cola espera `await op.run()` en `saveQueue.ts:185`, por lo que no puede avanzar si la promesa nunca termina.

Conectividad TCP existente no garantiza una respuesta HTTP oportuna. En ese caso la pantalla puede conservar el estado de envío/guardado sin opción efectiva de recuperar la petición. El código sí contempla errores, offline y reintentos; el hueco es la ausencia de una transición cuando no llega ningún resultado.

El índice de búsqueda ya limita concurrencia, presupuesto y esperas (`frontend/src/modules/userSearchIndex.ts:95`, `:190`); es un buen patrón local. Su timeout resuelve/rechaza la espera mediante un timer, pero no cancela el `fetch` subyacente: las dependencias `getTrip`/`listTrips` no reciben `AbortSignal` (`:46`). Por ello limitar el número de promesas esperadas no equivale a limitar todas las solicitudes de red que siguen activas tras timeouts sucesivos.

Solución: transporte con AbortSignal y deadlines por operación, clasificación separada de timeout, cancelación del usuario, pérdida de red y error de protocolo. GET cancelable puede reintentarse bajo política acotada; POST ambiguo requiere AQ-01. Verificar un fetch que no resuelve, cancelar búsqueda, abandonar pantalla y conexión lenta con respuesta tardía; asegurar que una respuesta obsoleta no cambia el estado actual.

### AQ-04: tipos de DTO manuales y tipos de comandos demasiado amplios

Evidencia: `frontend/src/types/index.ts:91` y `:154` tipan IDs como string, mientras `frontend/src/pages/trip-edit/model.ts:12` documenta explícitamente que el servidor devuelve numbers y `:46` los convierte. El cliente parsea el envelope mediante aserción y retorna `envelope.data as T` (`frontend/src/api/client.ts:190`); no valida su estructura. Los tipos dan seguridad dentro del compilador, no verifican el contrato recibido.

Además, `createTrip`/`updateTrip` (`client.ts:208`, `:216`) derivan el payload de un DTO de respuesta con `Partial<Omit<...>>`. Ese DTO incorpora `public_slug`, timestamps y resúmenes que no son campos de escritura. `updateMe` (`:435`) permite al compilador enviar `email_verified`, `onboarding` y `email`, aunque el schema del servidor delimita qué acepta. No se demostró una escalada de privilegios: el servidor valida. Sí es una API de programación que acepta llamadas imposibles y desplaza los fallos a runtime.

Solución: separar `TripListItem`, `TripDetail`, `PublicTrip`, `CreateTripInput`, `UpdateTripInput` y `UpdateUserInput`; inferir inputs desde esquemas compartidos o generar contratos OpenAPI. Normalizar IDs/fechas/coordenadas una vez al entrar en dominio frontend. Para endpoints críticos, validar la respuesta en runtime y clasificar un fallo de contrato distinto de un fallo de red. No usar un schema de persistencia completo como contrato público: public sharing debe seguir excluyendo campos privados.

Criterio de aceptación: el compilador debe rechazar escrituras de campos de solo lectura; un fixture con ID equivocado, data ausente o HTML inesperado debe dar error de protocolo controlado. Los contratos deben cubrir también respuestas públicas y lista/detalle, no solo happy path de una entidad completa.

### AQ-05: dependencia circular runtime entre transporte y presentación

Se construyó un grafo mediante el AST de TypeScript, excluyendo `import type` y `export type`, y se calcularon componentes fuertemente conexos. Resultado: 87 módulos frontend con 232 aristas estáticas runtime y 59 módulos backend con 164. Son métricas del análisis, no del bundle ni todos los imports dinámicos.

El ciclo frontend real es:

`api/authFlows.ts → api/client.ts → auth/authStatusUI.ts → auth/verifyEmail.ts → api/authFlows.ts`.

El inicio está en reutilizar `apiUrl` desde un cliente que ya importa la UI para mostrar sesión terminada. Así, consumir configuración/HTTP arrastra conocimientos de DOM, aviso de sesión y flujo de correo. No se demostró un crash de inicialización actual; ESM puede resolver este ciclo porque muchas referencias se consumen después. La deuda es que pruebas, reutilización en otros contextos y cambios de efectos de importación quedan atados a este orden.

En backend existe otro ciclo real: `db/index.ts → db/queries/otp.ts → db/index.ts` (`otp.ts:2` importa `asPgDatabase` runtime). El barrel exporta las consultas y simultáneamente provee infraestructura que una consulta importa. Los ciclos más grandes detectados por regex fueron descartados al reconocer imports de tipo; no se presentan como bugs.

Solución acotada: `api/config.ts` para URL pura; transporte sin DOM que emita un resultado o evento tipado; una capa de aplicación traduce sesión inválida a presentación. En DB, mover tipos/factory/adaptador a un módulo inferior independiente y dejar el barrel solo como fachada externa. Añadir una regla de grafo que impida que transport/queries importen sus capas superiores. No crear un event bus genérico para todo: eventos explícitos y pocos son suficientes.

### AQ-06: políticas de sesión repartidas entre canales HTTP

`api/client.ts:149` centraliza revalidación de 401 y estado de sesión. `authFlows.ts` devuelve resultados crudos intencionalmente: los formularios deben mostrar errores sin redirección. Esta distinción es razonable y debe conservarse.

Sin embargo, `frontend/src/modules/geocoder.ts:29` hace su propio fetch y convierte cualquier status no exitoso en un Error genérico; pierde la clasificación 401/403/429, Retry-After y el aviso de correo pendiente del cliente. `frontend/src/pages/profile.ts:68` toma `keycloak.token` directamente para listar credenciales y ante fallo solo muestra que no se pudo cargar la lista. No usa `getToken()` para refrescar antes del request como las llamadas generales. La renovación proactiva del adaptador puede mitigar el caso normal, pero las políticas son distintas y una carrera de expiración queda fuera de este canal.

La mejora es compartir transporte, adquisición de credencial, timeout, parseo y metadatos de error, con políticas explícitas para recuperación anónima, API protegida y Account API de Keycloak. No se debe convertir cualquier 401 en login automático ni aplicar el retry de una consulta a una operación sensible con OTP. Añadir pruebas transversales: token expira durante listado, geocoder responde correo no verificado, Keycloak responde 403/429 y devuelve JSON incompatible tras actualización.

### AQ-07: el ciclo de vida del editor no es todavía reutilizable

`mountEditor` publica `store` y `go` (`frontend/src/pages/trip-edit/app.ts:62`, `:445`), mientras registra `popstate`, online/offline, beforeunload, pagehide, visibilitychange, keydown, media query y resize (`:409`–`:430`) sin un `destroy` de shell. `EditorStore` sí posee mecanismos propios para timers/suscripciones y las vistas tienen piezas de limpieza. Falta cerrar el contrato a nivel aplicación.

En la web multipágina actual, descargar el documento elimina estos listeners: no se afirma una fuga en cada navegación. Sí impide reutilizar el editor como widget montable o remonterlo en el mismo documento sin conservar listeners y referencias anteriores. Antes de convertirlo en SPA/dialogo/editor embebido: `destroy()` idempotente, retirar listeners y media query, cancelar búsquedas/mapas, disponer vistas, decidir qué hacer con guardados pendientes. Probar montar/desmontar/montar y un solo handler por evento. Un AbortController de listeners simplifica el contrato sin imponer un framework.

### AQ-08: las buenas fronteras todavía dependen de disciplina manual

Los dos tsconfig activan strict, noUnusedLocals, noUnusedParameters y control de fallthrough; es una fortaleza real. No encontré configuración ESLint/Prettier/Knip/dependency-cruiser ni scripts de lint de aplicación en los package.json revisados. No significa que el código esté mal formateado o que exista dead code probado: significa que esas propiedades y las fronteras descritas no están protegidas por esos checks. `noUnusedLocals` no detecta exports públicos nunca consumidos ni rutas conceptualmente muertas.

Priorizar reglas que prevengan defectos: promesas no esperadas, exhaustividad de estados de identidad, imports de capa superior, dependencias cíclicas runtime y tipos de payload/resultado. El formateador es secundario. Un análisis de exports muertos debe respetar entradas multipágina de Vite, imports dinámicos, scripts operativos, Terraform y temas Keycloak; borrar por búsqueda textual sería inseguro.

## Diseño que conviene preservar

- `pages/trip-edit/model.ts` contiene transformaciones sin DOM/red y `store.ts` recibe un API inyectado. Es una separación útil; sus mutaciones internas son una decisión explícita del store, no un motivo automático para migrar todo a inmutabilidad.
- `db/queries/ownership.ts` centraliza resolución de jerarquías; evita que cada ruta invente cómo comprobar pertenencia. Los tests de concurrencia/OTP ejercitan contadores y claims atómicos, no solo mocks felices.
- `middleware/errors.ts` separa errores conocidos de fallos inesperados y evita devolver mensajes SQL crudos. Las rutas no necesitan capas service/repository adicionales para simples operaciones CRUD; añadirlas sin una regla de negocio compartida solo aumenta navegación.
- `userSearchIndex.ts` tiene presupuesto, deduplicación de carga e invalidación. Completar cancelación de transporte es preferible a sustituirlo entero.
- `docs/design/TEST-FIDELITY.md` reconoce discrepancias históricas de mocks y vincula contratos al stack real. Conservar esta disciplina al actualizar Keycloak: un test UI con falso IdP no certifica el protocolo ni la forma nueva del Account API.

## Líneas de investigación adicionales, sin presentarlas como fallos encontrados

| Área | Pregunta no trivial | Evidencia que falta producir |
|---|---|---|
| Edición concurrente | ¿Dos pestañas editando el mismo campo pierden una actualización sin avisar? ¿Se necesita versión/ETag o última escritura es el contrato de producto? | Test de dos clientes con barrera de concurrencia y aceptación explícita de la semántica. |
| Evolución de contratos | ¿Una versión de Pages en caché funciona con backend nuevo y viceversa? | Matriz N/N-1, datos nuevos leídos por cliente anterior, rollback realista. |
| Estado sensible | ¿Toda caché e índice del usuario A se invalida al pasar a B en la misma pestaña, incluida una respuesta tardía? | Pruebas de carrera logout/login con GET atrasado; no basta probar storage vacío. |
| Recuperación del editor | ¿Cambios no confirmados sobreviven cierre móvil/BFCache? ¿Cómo se informa resultado desconocido? | Navegadores reales; kill/resume y pérdida de respuesta con reconciliación, sin prometer que pagehide finalizará fetch. |
| Runtime dual | ¿Se mantiene compatibilidad real Node/Postgres y Workers/Neon o una rama solo compila? | Smoke por runtime declarado, no inferir fallo porque el build genérico use Wrangler. |
| Dependencias | ¿La actualización de Keycloak JS y servidor puede hacerse independiente? ¿Account API está encapsulada como contrato versionado? | Pruebas canary de IdP y migraciones de fixtures con datos reales. |
| Design system | ¿Los controles compartidos conservan mismos estados loading/disabled/error/aria y traducción? | Inventario visual y conductual, no extracción indiscriminada de HTML similar. |
| Observabilidad de cliente | ¿Se puede distinguir fallo de identidad, protocolo, CDN y backend sin registrar credenciales? | Taxonomía de error con request ID y trazas de navegación sanitizadas; retención definida. |

## Verificación realizada y límites

Se ejecutó `npm run test:run --workspace=frontend -- tests/audit-architecture.probe.test.ts`: **5/5 PASS**, 11 ms de pruebas, 1,57 s totales. Cuatro pruebas fijaron la divergencia de contraseñas y una la duplicación de una operación simulada ante respuesta perdida. PASS aquí significa reproducción del comportamiento observado, no ausencia de defecto. El archivo temporal de pruebas fue retirado tras la ejecución para no incorporar tests que canonizan bugs a la suite de producto.

El grafo inicial basado en regex se contrastó con AST de TypeScript para no confundir dependencias solo de tipo con ciclos runtime. Una revisión independiente identificó la guarda SQL de solapamiento y se precisó AQ-01: el caso fechado puede desincronizar cliente/servidor en vez de duplicar destinos. Esta variante se fundamenta en el trigger y los handlers inspeccionados; no se ejecutó como integración con DB. No se midió cobertura nueva, no se ejecutaron suites completas en esta rama de análisis y no se probaron mutaciones reales en producción. No se declara ningún incidente de datos duplicados, crash de ciclo o fuga de memoria de producción a partir de estas simulaciones.

## Orden de trabajo propuesto

1. Especificar idempotencia y resultados desconocidos de creaciones; reproducir con API/DB aisladas y pérdida de respuesta, implementar sin romper las creaciones legítimas repetidas.
2. Alinear política de contraseña con casos de conformidad y mensajes de UI; separar DTO de lectura/comando de escritura.
3. Extraer transporte puro y configuración; compartir adquisición de token y taxonomía de errores con políticas por endpoint. Incorporar deadlines/cancelación de forma segura con el punto 1.
4. Cortar los dos ciclos runtime y cerrar el contrato de desmontaje del editor. Añadir checks de arquitectura mínimos que impidan reintroducirlos.
5. Medir comportamiento N/N-1, carreras entre pestañas y recuperación móvil antes de afirmar que la arquitectura es una referencia de identidad y resiliencia.
