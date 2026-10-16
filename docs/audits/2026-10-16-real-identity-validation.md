# Validación de identidad contra un stack real aislado

Ensayos ejecutados el 15/10/2026; consolidación y retirada del entorno el 16/10/2026. Base: `914441c`. No se modificó producto ni se crearon cuentas de producción. El propietario autorizó estas últimas si fueran necesarias, pero se pudo trabajar con cuentas efímeras locales.

## Entorno y evidencia

Se reutilizaron `scripts/ci/keycloak-flow.sh` y `scripts/ci/registration-stack.sh` con nombres y puertos propios: Keycloak 26.6.1, Mailpit, PostgreSQL 16, backend con migraciones y frontend compilado. Terraform 1.9.8 se instaló temporalmente y se verificó contra el checksum fijado por CI; el apply de la configuración del repo creó 42 recursos. Los secretos fueron generados para ese entorno y no se publican.

El aislamiento fue de datos, cuentas y recursos de prueba, **no una segmentación de red completa**. Los runners CI reutilizados publicaron el puerto de Keycloak y el backend de pruebas en todas las interfaces según ss; Postgres y Mailpit usaron loopback. No se comprobó exposición externa a través del firewall. Antes de reutilizar esos runners en un servidor compartido, limitar bindings a loopback o a una red de pruebas explícita. No hay evidencia aquí de acceso externo indebido; todos esos servicios de prueba se retiraron al cerrar la auditoría.

Chromium requerido por el workspace de tests no estaba instalado. Se instaló el binario oficial usando la plataforma Ubuntu 24.04 como override porque el host no era reconocido por el instalador. Es una diferencia de laboratorio, no un defecto de la web ni una certificación de soporte del host.

| Ejecución | Resultado observado | Alcance |
| --- | --- | --- |
| idp-flow, idp-config, idp-hardening, idp-registration, idp-reauth, idp-passkey-last, Chromium | 70 PASS, 1 SKIP; 51,7 s | Suite dirigida al stack real; incluye también invariantes estáticas. No son 70 journeys integrales independientes. |
| real-stack-journeys, Chromium, un worker, sin retries | 11 PASS; aproximadamente 1,3 min | Registro/passkey, frontend/API/DB reales, sesiones, recorridos de viajes y refresh según casos de la suite. |
| Diagnóstico adicional del escenario de recuperación de registro no verificado | 1 probe ejecutado; 4,4 s | Se añadió observación de la autorización residual que el caso original no verificaba. PASS del probe no significa garantía de recuperación cumplida. |

Evidencia temporal: `/tmp/travelmap-kc-real-tests.log`, `/tmp/travelmap-real-journeys.log`, `/tmp/travelmap-recovery-probe.log`. Se conservan aquí conteos, condiciones y resultados relevantes; los archivos temporales no son artefactos garantizados de otro clon.

## RI-01 — Alta / P1: una sesión anterior no verificada gana acceso después de recuperar la cuenta

El ensayo adicional conservó una sesión emitida antes de la recuperación de una cuenta cuyo correo todavía no estaba verificado. Antes de recuperar, la ruta de viajes rechazaba ese contexto con 403. La recuperación completó el cambio de credenciales y eliminó la passkey anterior.

Resultados posteriores observados con el contexto previo:

| Control | Resultado |
| --- | --- |
| Lista de credenciales | Solo la contraseña nueva; passkey anterior eliminada. |
| Refresh anterior | 400, rechazado. |
| Access token anterior en perfil | 200. |
| Access token anterior en viajes | 200, frente al 403 previo a recuperar. |

La autorización adicional proviene de combinar un JWT todavía vigente con el estado de verificación local que la recuperación acaba de habilitar. La API valida el JWT offline y no invalida ese contexto por el cierre de la sesión del IdP. Por eso no basta con observar que desapareció la passkey o que el refresh ya no funciona.

Alcance: se comprobó acceso admitido a la ruta de datos en un entorno de prueba, no lectura de datos privados de una persona real ni acceso indefinido. El límite depende del vencimiento restante del access token; la configuración versionada usa 300 segundos. No se midió mediante espera la expiración efectiva ni se demostró que un atacante pueda mantener acceso después de ella.

Prioridad alta por tratarse de recuperación de control de cuenta: un contexto que se pretendía neutralizar pasa de restringido a autorizado. No se etiqueta como toma permanente ni como afectación demostrada de todas las cuentas de producción.

### Criterio de cierre

La recuperación debe establecer una frontera de autorización que la API pueda comprobar, además de revocar credenciales/sesiones en el IdP. Un contexto anterior a esa frontera no debe obtener las garantías nuevas de correo o recuperación. Evaluar época de seguridad por sujeto, prueba de sesión vigente o validación selectiva adecuada al modelo de amenaza, con fallos tratados explícitamente.

La regresión debe comprobar ausencia de acceso desde el contexto anterior durante toda su vigencia nominal, no solo rechazo de refresh. Mantener controles favorables: las credenciales retiradas no vuelven a funcionar, la persona recupera acceso y los errores no revelan cuentas.

## Relación con los informes anteriores

- IAM-B02 describía que el código no garantizaba terminar sesiones en la rama de cuenta previamente verificada. **Esa rama concreta sigue sin ensayo adicional dedicado en esta pasada**. No se usa este resultado de cuenta no verificada como prueba de que ambas ramas se comporten igual.
- ID-D03 describía aceptación de JWT tras revocación del IdP. Aquí se comprobó una consecuencia adicional: el contexto anterior adquiere el acceso que aporta la verificación local posterior.
- Las pruebas de refresh estricto y los journeys existentes aprobados no contradicen RI-01: ejercitan garantías distintas. Una suite verde puede omitir una autorización relevante.

## Fallo remoto de CI: hecho y límites

Para `914441c`, el workflow remoto Keycloak flow terminó con 88 pruebas aprobadas y una fallida en el caso de registro/recuperación. El fallo fue al comprobar éxito de la **solicitud previa de verificación de correo**, antes de ejecutar la recuperación; no demostró por sí mismo que la passkey sobreviviera al proceso. La batería local posterior pasó ese caso.

La causa del fallo remoto no quedó determinada. Rate limits acumulados, cooldown o concurrencia con el frontend son hipótesis, no diagnóstico confirmado. Debe preservarse su evidencia y reproducirse con aislamiento y observación de status/eventos, sin resolverlo añadiendo retries indiscriminados.

## Limpieza y limitaciones

Al interrumpirse la coordinación quedaron contenedores de auditoría activos. El 16/10 se ejecutaron los comandos stop de los scripts con el prefijo exclusivo `travelmap-audit-kc`, se retiró el Postgres de concurrencia y se eliminaron los archivos de credenciales generados en el directorio de trabajo del stack. No se pararon los servicios `travelmap-backend`, `travelmap-keycloak`, `travelmap-proxy` ni `travelmap-postgres`.

No se ejecutaron pruebas adicionales activas tras el aviso de controles de plataforma comunicado por el propietario. Se consolidaron resultados ya existentes. Siguen pendientes dispositivos físicos, rama dedicada de recuperación de cuenta verificada, expiración medida, fallo parcial de revocación y equivalencia exacta con configuración de producción. No se afirma que este stack local sea idéntico en TLS, proxy, topología, persistencia de Keycloak o correo externo.
