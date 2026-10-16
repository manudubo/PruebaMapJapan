# Ampliación: fidelidad de pruebas y garantías de entrega

Fecha: 2026-10-15. Auditorías anteriores basadas en `eb312e5`; esta revisión relee la configuración y los casos citados sobre `3997901`, incorporado desde main durante el trabajo. Alcance: código de tests y workflows, una reproducción aislada del mock y dos pruebas del service worker. No se repitió toda la suite ni se ejercitó producción.

## TA-01 — El mock convierte rutas y métodos no soportados en éxito (P2, reproducido)

`tests/e2e/fixtures/mockApi.ts:191` tiene un fallback `200 {success:true,data:[]}` para cualquier ruta que no reconoce. Además `/users/me` entra al mismo bloque con cualquier método: únicamente PATCH y GET tienen tratamiento particular. Una sonda que invoca el handler real con objetos request/route mínimos produjo:

| Petición simulada | Resultado del mock |
|---|---|
| POST `/trips/1/publish-typo` | 200, success=true, data=[] |
| DELETE `/users/me` | 200, success=true, objeto de usuario |

Esto demuestra aceptación indebida del harness, no una vulnerabilidad del servidor real. Una regresión que cambia un endpoint o verbo puede conservar la confirmación visual de éxito si el test no valida explícitamente la petición. `fake-fidelity.spec.ts` comprueba muchos contratos válidos y errores seleccionados, pero eso no implica equivalencia para entradas que nunca ejercita. El documento `docs/design/TEST-FIDELITY.md` afirma “There is no silent drift in either direction”: debe acotarse a los escenarios comprobados.

Cierre: fallback que falle el test con método/ruta sanitizados, allowlist de métodos por recurso y pruebas negativas del propio fake. Excepciones deliberadas deben declararse en cada escenario. Para acciones mutables comprobar verbo, URL y payload, y contrastar al menos un read-back real después de la mutación. Añadir un contrato por “endpoint desconocido” y “método no soportado”; el status exacto debe provenir del servidor, no inventarse en el mock.

## TA-02 — Los snapshots de tema certifican IDs, no equivalencia del formulario (P2, inspección)

`tests/e2e/contract-theme-snapshots.spec.ts:24-28,44-54` elimina scripts y compara conjuntos ordenados y deduplicados de IDs. Los tres casos son username, error y error-client. Dos documentos con esos mismos IDs pasan aunque cambien el orden del formulario, action, method, campos hidden, labels, autocomplete, tabindex, disabled, ARIA, validación, CSS o código de interacción. Deduplicar también oculta IDs duplicados.

Es un detector útil de selectores obsoletos; llamarlo contrato de la página completa sobreestima su garantía. Un upgrade de Keycloak puede preservar los IDs y cambiar semántica o timing. No se ha demostrado una regresión de producto por este mecanismo.

Cierre: conservar el chequeo barato de IDs y complementarlo con un contrato semántico de formulario y navegación real: action esperado y ligado a sesión, método, campos, labels/nombres accesibles, comportamiento de submit y errores. Separar screenshots visuales de snapshots HTML: uno no sustituye al otro. Verificar también los estados de recuperación, enrollment y required actions que no aparecen en esos tres snapshots.

## TA-03 — La fidelidad del cuerpo no valida el borde entre orígenes (P2, límite comprobado)

`fake-fidelity.spec.ts:33,58` hace fetch de host y API bajo el mismo origen localhost:5173. Por tanto ese contrato de respuestas del fake no ejercita preflight, CORS, TLS, política de cookies ni proxy del despliegue Pages → backend → IdP. Otros E2E usan puertos separados y `csp.spec.ts` sí conserva CSP activa y escucha violaciones: son controles positivos distintos, que conviene mantener. Un `route.fulfill` tampoco certifica el comportamiento real de Caddy/Keycloak frente a OPTIONS.

Cierre: matriz pequeña con navegador real y servicios efímeros en orígenes separados: origen permitido y ajeno, preflight con Authorization, respuesta de error antes/después de autenticación, Vary y caché intermediaria, logout/redirect y recursos del tema con CSP real. Agregar smoke no destructivo contra hosting real para headers y carga de recursos. Los probes HTTP sirven para headers; por sí solos no prueban lo que el navegador permite leer.

## TA-04 — Un verde tras reintento puede perder la evidencia del glitch inicial (P2, configuración)

`tests/playwright.config.ts:35,44-45` configura dos reintentos en CI y trace/video en el primer reintento. `.github/workflows/ci.yml` sube el reporte solamente con `if: failure()`. Un caso que falla una vez y pasa al reintentar puede dejar el workflow verde; el primer fallo carece de trace por esa política y el reporte con la clasificación flaky puede no publicarse. Esto no demuestra flakiness presente, pero sí un canal concreto por el que un fallo intermitente queda fuera de la evidencia retenida.

Cierre: publicar reporte incluso en verde y visibilizar el número de casos flaky; retener trace del primer fallo para escenarios críticos. Definir presupuesto de flakiness y una ejecución sin retries para esos journeys, sin confundir retry de infraestructura con tolerancia al fallo funcional. La suite real de Keycloak ya usa retries=0: conservarlo. `reuseExistingServer:true` permite además reutilizar un servidor previo en el puerto esperado; ligar el servidor a un marcador del build evita atribuir sus respuestas a otro SHA en ejecuciones locales o runners persistentes.

## Qué garantiza hoy UX y qué contrato falta

Las pruebas de layout, accesibilidad, mobile y carga lenta existentes tienen valor; no son una medición de estabilidad durante toda la interacción. La búsqueda dirigida en tests no encontró aserciones de `toHaveScreenshot`, ni observadores de layout-shift/longtask/LCP. Esto es un límite del conjunto inspeccionado, no una medición de que esos indicadores sean malos.

Para detectar glitches que una captura final oculta: observar la transición skeleton → contenido, la aparición del header de identidad y fuentes, zoom/texto largo, menú abierto durante resize, retorno de bfcache y cambio de cuenta con peticiones en vuelo. Establecer presupuestos distintos para contenido útil y mapa interactivo, con red/CPU/dispositivo fijados y varias muestras. No usar `networkidle` como equivalente a interactividad: puede alcanzarse después de un salto visible o demorarse por una conexión ajena al componente evaluado. Añadir un caso con datos grandes reales, no únicamente multiplicar objetos simplificados del fake.

La validación visual debe revisar hit testing y focus durante animaciones, capas de mapa frente a overlays y teclado móvil; una geometría sin overflow no garantiza que el botón visible reciba el toque. El acceptance gate debe distinguir funcionalidad, accesibilidad, estética y tiempos medidos.

## Reconciliación de la auditoría previa con main actualizado

`3997901` añadió exclusión explícita de peticiones con Authorization en SW, timeout de JWKS, rechazo de extensiones crit no soportadas y challenge WWW-Authenticate cuando falta bearer. FE-03 ya tiene corrección en código y `frontend/tests/sw-authorization-bypass.test.ts` pasó aquí: 1 archivo, 2 tests, 0 fallos. Esto no certifica que ese código esté desplegado ni invalida el resultado histórico reproducido sobre `eb312e5`. El commit no cambia el criterio `exp == now`; no cerrar IAM-B05 como parte de esos fixes.

La revisión de `docs/design/SESSION-AUDIT.md` encontró una diferencia temporal importante: su prueba loopback describe rotación desactivada; la auditoría IAM registró rotación activada en el realm efectivo de producción. No son observaciones equivalentes ni necesariamente contradictorias. Etiquetar siempre entorno, SHA y hora antes de usar una como estado actual de la otra.

## Publicación y límites de revisión

La búsqueda dirigida en `docs/audits` de correos, IPs, rutas personales y términos de credenciales no identificó credenciales concretas ni tokens bearer completos en los resultados examinados. El correo de ejemplo de las pruebas de contraseña usa example.com. Esto no es una certificación exhaustiva de ausencia de secretos. No adjuntar logs crudos, reports/traces de navegador ni respuestas del Admin API sin sanitización: pueden incorporar direcciones, cookies, códigos y tokens aunque el resumen sea inocuo. Las rutas temporales citadas son ubicaciones de evidencia local, no artefactos disponibles para lectores de GitHub.

Verificación adicional: sonda mock PASS (los dos falsos éxitos reproducidos); regresión SW PASS (2/2). Backend/Keycloak real, suite completa, cobertura, rendimiento y dispositivos físicos: no ejecutados en esta ampliación. No se modificó comportamiento de producto.
