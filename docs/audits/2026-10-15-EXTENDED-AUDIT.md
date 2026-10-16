# Ampliación de auditoría: identidad, experiencia y arquitectura

Esta ampliación responde qué faltó revisar en la primera auditoría y amplía el análisis hacia calidad de experiencia, rendimiento percibido, modularidad y resiliencia. El objetivo es explicar garantías y fallos entre componentes, no sumar recomendaciones genéricas ni declarar que una batería grande de tests prueba todos los flujos.

Reconciliación posterior: main avanzó a `3997901` antes de publicar estos documentos. La corrección SW para Authorization ya está en código. [Estado final y tercera ampliación](2026-10-15-COVERAGE-AND-STATUS.md) separa ese cierre de los demás hallazgos, de la evidencia histórica y del despliegue todavía no comprobado.

## Qué faltó en la primera pasada de identidad

Se revisó bastante código de JWT, autorización por propietario, OTP y recuperación. Se ejecutaron pruebas unitarias/integración aisladas y E2E con IdP simulado. Eso dejó brechas concretas:

| Área | Pregunta que quedó abierta | Prueba decisiva |
| --- | --- | --- |
| Recuperación y compromiso | ¿Una cuenta recuperada expulsa de verdad al atacante? | Dos sesiones reales, recuperar desde una tercera, probar refresh y access token antiguos, fallo de logout y revocación parcial. |
| Identidad mutable | ¿Qué dirección y qué prueba de posesión son autoritativas? | Cambios A→B con OTP pendiente, tokens viejos y nuevos intercalados, conflicto de email entre sujetos y callback tardío. |
| Alta y abandono | ¿Un registro incompleto puede recuperarse sin atajos o borrarse durante una transición válida? | Registro interrumpido, correo tardío, reenvío, purga concurrente con verificación y reintento de alta. |
| Autenticadores | ¿Qué pasa al perder dispositivo o retirar el último factor? | Alta/retiro de passkeys, múltiples factores, último factor, contraseña ausente, recuperación y operación desde otro navegador. |
| Sesión y nivel de garantía | ¿La API exige la garantía que comunica la UI? | Llamadas directas sin OTP, ACR/AMR/auth_time, step-up cancelado, expiración durante operación y varias pestañas/dispositivos. |
| Baja, bloqueo y reactivación | ¿Qué autoridad prevalece tras deshabilitar/eliminar usuario? | JWT aún vigente, refresco, recursos públicos, reprovisionamiento accidental y limpieza de datos. |
| Delegación pública | ¿Compartir equivale a una capacidad revocable y acotada? | Enlace revocado, republicación, caché, indexación, filtración por referer y datos incluidos en respuesta. |
| Recuperación del sistema | ¿Restaurar backups conserva la revocación y el vínculo entre app e IdP? | Restaurar snapshots anteriores a cambio de correo/factor/baja, reconciliar sujetos y comprobar sesiones. |
| Federación y cuentas vinculadas | ¿Existe linking, broker o alta por invitación y qué garantías tiene? | Primero inventariar soporte real. No atribuir al producto protocolos no configurados; si se incorporan, probar colisiones, vinculación y reautenticación. |

Una parte de estas brechas puede resolverse con tests aislados. Las garantías del IdP y del autenticador requieren stack real; no se sustituyen con mocks. La primera auditoría tampoco certificó el flujo completo de correo, entrega real ni protección de ramas y entornos en GitHub.

## Informes de esta ampliación

- [Identidad: ciclo de vida, estados y concurrencia](2026-10-15-identity-deep.md).
- [UX/UI, accesibilidad y rendimiento percibido](2026-10-15-ux-performance.md).
- [Arquitectura, modularidad y calidad del código](2026-10-15-architecture-quality.md).
- [Operaciones, restauración y resiliencia](2026-10-15-operations-resilience.md).

## Cómo evaluar UX sin quedarse en una captura bonita

Una pantalla estática no muestra los problemas de transición. La matriz debe cruzar contenido y condiciones de ejecución:

- Carga fría/caliente, red lenta, conexión interrumpida y chunk que falla después de un despliegue; distinguir shell visible de interacción disponible.
- Navegación rápida A→B→A y solicitudes que terminan fuera de orden; no permitir que datos o errores de la pantalla anterior ocupen la nueva.
- Guardado que llega al servidor pero pierde respuesta: evitar duplicados, mensajes engañosos y reintentos destructivos.
- Expiración de sesión con edición local, dos pestañas y cambio de cuenta; impedir que el estado visual prometa un guardado inexistente.
- Responsive con contenido largo real, traducciones, teclado virtual, zoom, orientación y áreas seguras; medir controles y overflow después de abrir modales y errores.
- Teclado y lector de pantalla durante carga/error/éxito: foco, anuncios, cierre de diálogos y retorno al disparador. Tener atributos ARIA no demuestra accesibilidad funcional.
- Mapas: carga del código, datos y tiles son fallos diferentes. Cada uno necesita feedback y recuperación; interacción táctil y scroll de la página deben coexistir.

Para afirmar mejoras de rendimiento hacen falta mediciones repetibles: entorno, caché, red, CPU, conjunto de datos y cantidad de muestras. Un tiempo local en Chromium no es RUM ni demuestra percentiles de usuarios reales. Las métricas de laboratorio y sus límites se registran en el informe UX.

## Conclusiones nuevas que cambian la prioridad

| Hallazgo | Por qué importa | Calidad de evidencia |
| --- | --- | --- |
| Restauración puede rotar y eliminar su propia fuente, y vaciar la base antes de detectar la ausencia | Riesgo serio de disponibilidad durante la operación que debería recuperar el sistema; P1 | Orden real de operaciones revisado por dos agentes. Sin ejecutar destrucción. OPS-02. |
| Perfil local se sincroniza desde cualquier JWT vigente, sin versión de atributos | Tokens antiguos pueden revertir el correo tras un cambio; afecta a dónde se envían challenges | Inferencia directa del camino de sincronización; falta prueba integral con IdP. ID-D01. |
| Reintento de creación tras respuesta perdida no reconcilia el resultado | Puede duplicar recursos cuando las restricciones lo permiten, o recibir un conflicto en el segundo intento pese al éxito del primero | Mecanismo reproducido con SaveQueue real y efecto simulado; revisión detectó trigger anti-solapamiento en destinos fechados, que impide generalizar duplicados. AQ-01 detalla los caminos. |
| Checklist de contraseña y política del servidor discrepan | La UI dice requisitos cumplidos y luego el servidor rechaza; perjudica especialmente recuperación | Cuatro casos reproducidos con funciones de frontend/backend. AQ-02. |
| Transporte HTTP, UI de sesión y verificación forman un ciclo runtime | Las políticas de identidad no se pueden reutilizar o probar sin arrastrar presentación | Grafo AST TypeScript, imports de tipo excluidos. AQ-05. |
| Tiempo de espera visual no cancela trabajo de red | Puede haber tareas obsoletas aún activas y operaciones con resultado desconocido | Código y contratos inspeccionados; no medición de agotamiento en producción. AQ-03. |
| Republicar puede reactivar el enlace de acceso anterior | La expectativa de revocación permanente puede no coincidir con la semántica real | Flujo de publicación inspeccionado; decisión de producto que debe explicitarse. ID-D06. |
| Diálogo de crear viaje deja foco detrás y no responde a Escape | role=dialog no basta para una interacción accesible y predecible | Reproducción en Chromium. Informe UX. |
| Fallo de importación lazy del mapa deja el área vacía | La degradación de tiles no cubre el fallo del propio código del componente | Chunk bloqueado con SW desactivado para no evadir la intercepción; error de importación y mapa vacío reproducidos. Informe UX. |

Las prioridades de integridad/disponibilidad se distinguen de severidad de seguridad. Un hallazgo importante no implica por sí mismo una toma de cuenta.

## Qué significa modularidad útil aquí

El criterio no es fragmentar cada archivo: es poder cambiar una regla sin que varias implementaciones discrepen. Examinar:

1. Autoridad única para correo verificado, recuperación, política de contraseña y garantías de sesión.
2. Contratos de dominio y errores compartidos o verificados entre frontend/backend, sin acoplar UI a detalles de almacenamiento.
3. Propiedad explícita del estado y limpieza de efectos: listeners, observers, timers, peticiones y colas al abandonar pantalla o cuenta.
4. Operaciones con semántica clara de reintento, cancelación e idempotencia; no confundir timeout con operación no ejecutada.
5. Separación entre adaptación Keycloak, decisiones de negocio y presentación; extracción guiada por invariantes, no solo por líneas de archivo.
6. Pruebas que contrasten contratos y garantías, además de reproducir mocks de la implementación. Señalar dependencias del harness y tests que dan falsa tranquilidad.
7. Configuración y artefacto runtime como parte de arquitectura: defaults, IaC, versión desplegada, bundle y dependencias efectivas.

## Otras áreas del repositorio que conviene auditar

| Área | Profundización útil | Resultado esperado |
| --- | --- | --- |
| Datos y migraciones | Estados legacy, unicidad, concurrencia, borrado en cascada y compatibilidad con cliente viejo | Invariantes de datos comprobadas, no solo migración sin error. |
| API y recursos compartidos | Cotas, paginación, consultas costosas, exposición de atributos y modelos de permisos futuros | Presupuesto de abuso y contratos explícitos. |
| Servicios externos | Geocoding, tiles, correo, fallos parciales y privacidad de solicitudes | Degradación por dependencia y límites claros de datos enviados. |
| Operación | Restauración integral, disco lleno, SMTP/JWKS/DB caídos y límites por proceso | RTO/RPO medidos y recuperación de garantías de identidad. |
| Releases | Pages, SW y API desplegados en distintos momentos; rollback y chunks viejos | Compatibilidad entre versiones y recuperación de actualización fallida. |
| Observabilidad | Correlación de journeys y operaciones fallidas, sin secretos | Distinguir disponibilidad de autenticación, autorización y revocación. |
| Privacidad | Exportación/baja, enlaces públicos, logs/backups y retención | Ciclo de datos completo; la purga de registros abandonados no lo sustituye. |
| Accesibilidad y localización | Autenticación accesible, password managers, pegado/OTP/autofill, errores comprensibles | Poder completar el journey, no solo pasar un escáner. |

No todas estas áreas implican un defecto actual. Son superficies concretas de revisión, con escenarios y criterios de aceptación; los informes enlazados separan hallazgos observados, inferencias y trabajo pendiente.

## Verificación adicional y cómo leer sus resultados

- Arquitectura: cinco pruebas temporales aprobadas que **reproducen** cuatro discrepancias de contraseña y el mecanismo de reintento; no significan que esos defectos estén corregidos. Los probes se retiraron de la suite de producto.
- Operaciones: 193 aserciones `ok` en la suite de scripts con dobles; purga 34/34; sintaxis de 15 scripts aprobada. No se ejecutaron restauraciones ni purgas de producción.
- Identidad profunda: revisión estática y matriz de integración. El intento focalizado de tests no llegó a ejecutar pruebas por no disponer de Postgres accesible en esa ejecución; no se suma como PASS ni se atribuye a defecto de producto.
- Las pruebas frontend/backend de la primera auditoría siguen siendo evidencia previa, no se volvieron a ejecutar todas en esta ampliación. La ampliación UX documenta su propia batería y mediciones.
- UX: ejecución focalizada inicial 119/122 aprobadas; tres fallos de harness al ejecutar casos táctiles sin configuración móvil correcta. Repetición con soporte táctil: 36/36 aprobadas. No sumar ambas cifras como pruebas únicas ni reportar esos tres fallos como defectos de producto. Probes adicionales reprodujeron problemas de foco y carga lazy.
- Revisión independiente: confirmó operaciones y detectó que el trigger anti-solapamiento de destinos limita el escenario de duplicación. Esa corrección se incorporó al análisis; distinguir invariantes de DB de idempotencia de operación es parte del resultado.
- No hubo fixes, publicación ni cambios en usuarios de producción. El resultado es diagnóstico y criterios de aceptación; los hallazgos quedan abiertos hasta implementar y verificar las correcciones.
