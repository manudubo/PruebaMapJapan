# Identidad: configuración Keycloak, estándares y actualización

Fecha de consulta: 15 de octubre de 2026. Alcance: revisión estática de configuración versionada, investigación de fuentes primarias y contraste con evidencia runtime obtenida por el auditor principal mediante consulta PostgreSQL de sólo lectura. No se aplicó Terraform ni se actualizaron contenedores. Los valores por defecto del repositorio no prueban el estado de producción.

## Resultado

La base usa decisiones correctas: OIDC Authorization Code con PKCE S256, cliente público sin secret, grants implícito y password desactivados, redirects explícitos, access tokens de cinco minutos y passkeys con verificación de usuario obligatoria. Los tokens del navegador permanecen en memoria. Las mejoras prioritarias son protección de refresh tokens, reducción del privilegio del servicio de recuperación, auditoría del ciclo completo de autenticadores y actualización controlada de Keycloak.

La imagen fijada es **26.6.1** en `keycloak/Dockerfile:1`, `keycloak/docker-compose.yml:21` y `deploy/selfhost/keycloak/Dockerfile:8`. El último permite sustituir `KC_IMAGE`; comprobar la imagen efectiva antes de asumir versión instalada.

## Versiones y fechas comprobadas

| Referencia | Estado al consultar | Interpretación |
|---|---|---|
| 26.6.1 | Fijada en el repositorio | Punto de partida declarado |
| 26.7.0, 9 julio 2026 | Publicada | Siguiente minor estable respecto de 26.6 |
| 26.8.0, 1 octubre 2026 | Publicada | Minor posterior ya disponible |
| **26.8.1, 13 octubre 2026** | **Estable actual anunciada** | Candidata a validar en staging, incluyendo correcciones de seguridad |
| 27.0, hito 31 marzo 2027 | Planificación abierta | No es una release publicada ni compromiso contractual |

Fuentes: [descargas actuales](https://www.keycloak.org/downloads), [26.7.0](https://www.keycloak.org/2026/07/keycloak-2670-released), [26.8.0](https://www.keycloak.org/2026/10/keycloak-2680-released), [26.8.1](https://www.keycloak.org/2026/10/keycloak-2681-released), [hitos públicos](https://github.com/keycloak/keycloak/milestones). No encontré evidencia primaria suficiente para prometer una 26.9 ni atribuirle funciones.

Advertencia de calidad de fuente: la ruta `docs/latest/upgrading` consultada devolvió contenido identificado como 26.7.3 mientras descargas ya anuncia 26.8.1. La ruta versionada 26.8.1 no fue accesible mediante el navegador de investigación. Por tanto, **la revisión completa de migración 26.8.1 queda pendiente**: descargar la documentación de la distribución/tag y revisarla antes de cualquier cambio. Las noticias verifican releases, no sustituyen la guía de migración.

## Hallazgos sobre configuración versionada

### IAM-KC-01 — Media: divergencia entre default declarativo y protección runtime de refresh tokens

`terraform/keycloak/variables.tf:375` deja `revoke_refresh_token=false`; `main.tf:123` lo aplica al realm. No se encontró configuración DPoP en Terraform. Sin embargo, la consulta runtime del realm `japan-trip` confirmó **`revoke_refresh_token=true`, `refresh_token_max_reuse=1` y `access_token_lifespan=300`**. Por tanto, **producción sí tiene rotación**; el hallazgo es deuda en el default y riesgo de regresión al reprovisionar, no falta demostrada de rotación en el servidor. RFC 9700 requiere rotación o sender constraint para clientes públicos. [RFC 9700, secciones 2.2.2 y 4.14](https://www.rfc-editor.org/rfc/rfc9700.html).

Acción propuesta: alinear el default declarativo con la rotación activa, medir concurrencia de refresh y probar reutilización del token anterior. `refresh_token_max_reuse=1` es una tolerancia del proyecto, no una garantía de detección estricta; preferir 0 si la serialización de refresh y comportamiento de red lo permiten. Probar respuesta perdida, múltiples pestañas, dos requests simultáneos, sesión caducada y recuperación tras reiniciar el backend. Verificar que el replay realmente produce el efecto esperado sobre la familia/sesión en la versión elegida. No asumirlo por la existencia de una opción.

Incluir específicamente una carrera entre refresh y revocación: la release 26.8.1 lista la corrección **#51312** relativa a esa concurrencia. Convertirla en prueba de regresión sobre la candidata; la nota no basta para afirmar que 26.6.1 esté afectada. [Correcciones de 26.8.1](https://www.keycloak.org/2026/10/keycloak-2681-released).

### IAM-KC-02 — Alta: servicio de recuperación con `manage-users`

`terraform/keycloak/main.tf:382-424` crea `travelmap-recovery`, con `service_accounts_enabled=true` y `realm-management/manage-users`; `full_scope_allowed=false` limita el scope emitido, pero no reduce lo que concede ese rol. Un compromiso del backend o de esa credencial puede modificar otras identidades del realm. El ejemplo de producción crea este cliente por defecto.

Acción propuesta: inventariar llamadas Admin API realmente necesarias y sustituir privilegio general por permisos FGAP v2 comprobados contra esa operación y población. Separar recuperación, alta y administración; restringir egress/acceso al Admin API y rotar credencial. Si se conserva el rol temporalmente, documentar excepción, supervisar operaciones y eliminar grupos que concedan roles administrativos a usuarios ordinarios.

La release 26.8.1 corrige, entre otros, un caso donde `manage-users` podía escalar mediante grupos administrativos y un bypass de enforcement de 2FA. Esto refuerza la urgencia de actualizar y revisar grupos, **sin demostrar explotación ni aplicabilidad exacta a 26.6.1 en este despliegue**. [Nota oficial de 26.8.1](https://www.keycloak.org/2026/10/keycloak-2681-released).

### IAM-KC-03 — Media: aseguramiento de contraseña incompleto

`terraform/keycloak/main.tf:68` propone producción con longitud 12, máximo 128, sin username/email e historial 3. No hay blocklist de contraseñas comprometidas en esa policy. Si la contraseña permite iniciar sesión sin segundo factor, aumentar mínimo a 15 y añadir blocklist. Si siempre forma parte de MFA, documentar y demostrarlo por cada rama, incluyendo recuperación y dispositivos sin WebAuthn. Mantener gestores, pegado y ausencia de reglas de composición en producción. No presentar esta policy como cumplimiento NIST por su comentario. [NIST SP 800-63B-4, sección 3.1.1](https://pages.nist.gov/800-63-4/sp800-63b.html).

### IAM-KC-04 — Recomendación de portabilidad y ciclo de vida de passkeys

`terraform/keycloak/main.tf:177-193` exige `platform`, ES256, credencial discoverable y user verification requerida. La elección platform reduce opciones para llaves físicas y otros autenticadores; no equivale a una vulnerabilidad. Evaluar retirar la restricción de attachment para ofrecer un autenticador de reserva. Conservar RP ID y origen: cambiarlos puede dejar inutilizables las credenciales existentes.

Aceptar una passkey no prueba AAL3, identidad civil ni resistencia de la recuperación. Las passkeys sincronizables requieren un análisis distinto de claves no exportables. Evitar afirmar un nivel AAL sin probar autenticador, enrolamiento, recuperación y sesión completos. [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html).

### IAM-KC-05 — Media: auditoría del IdP no declarada en Terraform

La búsqueda en `terraform/keycloak` no encontró `events_enabled`, `admin_events`, `events_expiration` ni listeners. Además, la consulta runtime del realm confirmó **`events_enabled=false` y `admin_events_enabled=false`**: el almacenamiento de esos eventos en el realm está deshabilitado. Esto no implica ausencia de todas las líneas de log del servidor o del proxy. Definir eventos de login, fallo, cambio y retirada de credenciales, recuperación, creación/borrado de usuarios, cambio de roles, consentimientos y acciones administrativas. Definir retención, acceso restringido, redacción y alertas; evitar cuerpos con credenciales o PII innecesaria.

### IAM-KC-06 — Media: CSP del IdP sin restricción de scripts

`terraform/keycloak/main.tf:155` configura sólo `frame-src`, `frame-ancestors` y `object-src`; no limita `script-src` ni `default-src`. No es evidencia de XSS existente, pero deja sin esa defensa las pantallas de identidad. Inventariar scripts del tema, adaptar nonces/hashes conforme al motor, probar en report-only y activar CSP restrictiva. No habilitar `unsafe-eval` como solución rutinaria.

### IAM-KC-07 — Baja: amplitud de scopes del frontend

`terraform/keycloak/main.tf:453` usa `full_scope_allowed=true`. Revisar roles y protocol mappers que aparecen realmente en access e ID tokens; limitar los scopes al API y claims mínimos. Contrastar `aud`, `azp`, `iss`, expiración y tipo de token con validación backend. Un ID token no es autorización de API; email no es identificador estable ni prueba de identidad civil. Mantener la clave local derivada de emisor y `sub` si se incorporan múltiples emisores.

## Estándares y dirección de la comunidad

| Concepto | Madurez comprobada | Aplicación propuesta |
|---|---|---|
| OAuth Security BCP | RFC 9700 publicado | Baseline actual; cerrar replay de refresh y mínimo privilegio |
| OAuth 2.1 | Internet-Draft activo, revisión 16, septiembre 2026 | Adoptar prácticas consolidadas; no declarar conformidad con una RFC inexistente |
| DPoP | RFC 9449 | PoC opcional para vincular tokens a clave de cliente |
| FAPI 2.0 Security Profile | Final OpenID | Referencia exigente; adoptar requisitos pertinentes sin afirmar certificación |
| BFF | Arquitectura descrita en RFC 10017, BCP publicada agosto 2026 | Candidato para retirar OAuth tokens del JavaScript |

Fuentes: [OAuth 2.1 actual](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/), [DPoP](https://www.rfc-editor.org/rfc/rfc9449.html), [FAPI 2 final](https://openid.net/specs/fapi-security-profile-2_0-final.html), [RFC 10017 Browser-Based Applications](https://www.rfc-editor.org/rfc/rfc10017.html). La RFC publicada reemplaza la referencia de trabajo al draft 27.

Para este sitio, un BFF puede concentrar intercambio y almacenamiento de tokens en el servidor y entregar una cookie de sesión HttpOnly/Secure con protección CSRF. GitHub Pages y API en otro sitio complican cookies y bloqueo de terceros; la opción preferible a evaluar es dominio propio con frontend/API bajo el mismo sitio y proxy del BFF. Cambiar de arquitectura requiere diseño y pruebas, no basta agregar cookies a los endpoints actuales. Es una recomendación arquitectónica inferida del modelo de amenazas y de RFC 10017; no se afirma que toda SPA esté obligada a adoptar BFF.

DPoP requiere soporte del cliente **y validación en el resource server**: firma, `htm`, `htu`, frescura, replay de `jti`, hash del access token y binding de clave. La presencia de soporte en Keycloak no protege automáticamente este backend. Una clave accesible por JavaScript tampoco elimina operaciones maliciosas durante XSS. [Guía oficial DPoP](https://www.keycloak.org/securing-apps/dpop).

La dirección útil es autenticación resistente a phishing, autorización por recurso y contexto, gobierno del ciclo de identidad, credenciales de workloads sin secretos estáticos y señales de revocación. No implica que toda aplicación de viajes necesite wallets, SPIFFE o un PDP remoto. Esos añadidos deben responder a casos reales y evitar una superficie operativa desproporcionada.

## Qué incorporar al actualizar: soporte frente a preview

Passkeys, DPoP y perfiles FAPI 2 ya eran soportados desde 26.4; **no son razones exclusivas para esperar la siguiente versión**. En 26.6 ya son soportados workflows y autenticación federada de clientes; SPIFFE continúa preview. [26.4](https://www.keycloak.org/2025/09/keycloak-2640-released), [26.6](https://www.keycloak.org/2026/04/keycloak-2660-released).

| Función | 26.7 | 26.8 | Prioridad para TravelMap |
|---|---|---|---|
| WebAuthn discoverable credential | Soportado; opción moderna | Disponible | Alta: cambiar variable existente tras migración |
| Broker API v2 | Soportado, opt-in | Disponible | Si se incorporan IdPs externos |
| SCIM API | Preview | Soportado | Baja salvo aprovisionamiento corporativo |
| Client Secret Rotation | Preview previo | Soportado | Alta para credencial de recuperación |
| Login failures persistentes | Revisar migración | Por defecto en DB | Alta: resiliencia del bloqueo |
| Client Admin API v2 | Experimental | Preview | Laboratorio; no reemplazar Terraform aún |
| OID4VCI | Experimental | Preview | Exploración aislada |
| OID4VP y SSF/CAEP/RISC | Experimental | Experimental | PoC de señales; wallets sin necesidad actual |
| Delegación token exchange | Revisar alcance | Preview | Sólo si aparecen agentes delegados |
| Stateless/multi-cluster v2 | Preview | Soportado | Baja para servidor único |

Fuentes de la matriz: [26.7](https://www.keycloak.org/2026/07/keycloak-2670-released), [26.8](https://www.keycloak.org/2026/10/keycloak-2680-released), [catálogo de features](https://www.keycloak.org/server/features). AuthZEN aparece experimental en 26.7 y merece seguimiento para interoperabilidad PDP/PEP; no migrar la autorización por viaje sólo por disponibilidad de una API experimental. Los hitos 27.0 son planificación; no se atribuyen a esa versión capacidades sin release o compromiso verificable.

## Plan de migración propuesto, sin ejecutar

1. Inventariar versión efectiva, digest, variables no secretas, providers, temas y export declarativo del realm. Obtener guía exacta 26.8.1 y revisar diferencias 26.6→26.7→26.8 y todos los parches aplicables.
2. Preparar clon aislado de datos minimizados y backup verificable de PostgreSQL, Terraform state, configuración, providers y temas. Documentar restauración completa. Un downgrade de imagen sobre un esquema ya migrado no constituye rollback seguro. [Guía de actualización consultada](https://www.keycloak.org/docs/latest/upgrading/index.html).
3. Construir imagen 26.8.1 fijada por digest. Actualizar los tres puntos de versión y CI de forma coherente. No asumir actualización independiente de JavaScript adapter y servidor con el mismo número: se distribuyen por separado.
4. Cambiar `webauthn_discoverable_credential=true` únicamente después de confirmar servidor >=26.7 y revisar plan Terraform para descartar sustitución del realm, flujos y credenciales. Mantener RP ID.
5. Comparar tema personalizado contra las plantillas nuevas. Probar login con passkey, contraseña, cancelación, sin WebAuthn, verificación de correo, recuperación y enrolamiento obligatorio; los comentarios del flujo documentan comportamientos sensibles observados en 26.6.1, que deben reproducirse en la candidata.
6. Ejecutar controles negativos: código reutilizado, PKCE ausente/erróneo, redirect no registrado, grant password/implicit, token vencido/audiencia errónea/ID token en API, challenge WebAuthn reutilizado y recovery token reutilizado. Probar downgrade de método, reautenticación reciente y retirada del último autenticador.
7. Medir expiración, logout y revocación con token ya emitido. No prometer revocación instantánea con JWT offline de cinco minutos. Evaluar introspección o mecanismo de denylist para operaciones que requieran inmediatez; SSF experimental no es sustituto de un control estable.
8. Probar reinicio, backup/restore y rollback. Para salto minor en este servidor único planificar ventana; rolling updates de patches dentro del mismo minor no garantizan cero downtime entre 26.6 y 26.8.

Aceptación: ninguna autenticación sin prueba válida; política de refresh demostrada; account recovery no permite retirar o sustituir autenticadores de terceros; secretos fuera de logs; eventos trazables; sesiones y passkeys existentes funcionan; rollback restaurado en ensayo. No se declara conformidad FAPI ni NIST sin evaluación completa.
