# Auditoría Crítica de Arquitectura, Repositorio, Runtime y Procesos de TravelMap

**Fecha de Ejecución:** 5 de Noviembre de 2026  
**Auditor:** Gemini (Antigravity Assistant)  
**Host de Ejecución:** Servidor Homelab Dedicado (`legion-server.tailad4a36.ts.net`, Ubuntu Linux 26.04)  
**Alcance:** Stack Docker completo en vivo, procesos host y systemd, PostgreSQL 16.8, Keycloak 26.8.1, suite de pruebas automatizadas unitarias/integración/E2E, análisis de commits recientes y diagnóstico de deuda técnica.

---

## 1. Resumen Ejecutivo y Dictamen General

Se llevó a cabo una auditoría integral, exhaustiva y crítica sobre la plataforma **TravelMap** directamente desde el servidor anfitrión (`legion-server`). Se evaluaron en tiempo real los cuatro pilares fundamentales del sistema:
1. **Arquitectura de Software y Seguridad**: Diseño del frontend (MPA + Web Components), backend (Hono + Node 22 + Drizzle ORM), subsistema de identidad (Keycloak 26.8.1 + WebAuthn) y el planificador asistido por IA (paradigma BYOK / Google AI Studio).
2. **Calidad del Repositorio y Código**: Análisis estático, cobertura de pruebas, tipado estricto, gestión de esquinas rectas (`--jp-radius: 0`) y evolución de ramas (`main` vs `fix/incomplete-registration-recovery`).
3. **Corrida en Servidor y Procesos**: Métricas del host (CPU, RAM, disco, swap, red), aislamiento y límites de recursos en contenedores Docker, comportamiento del proxy inverso Caddy 2.11 y servicios systemd.
4. **Resiliencia Operativa y Base de Datos**: Integridad de esquemas Drizzle, transacciones atómicas, políticas de retención, purgas programadas y mecanismos de respaldo (*backups*).

### Dictamen General
TravelMap exhibe un **nivel de ingeniería y robustez de grado comercial**, inusual para un proyecto de homelab. Las suites de pruebas ejecutadas directamente en el servidor arrojaron un resultado impecable:
- **Frontend:** **5.186 tests pasando (178 archivos)** en 66 segundos.
- **Backend:** **3.648 tests pasando (113 archivos)** en 169 segundos.
- **Total de pruebas automáticas:** **8.834 tests con 100% de éxito (0 fallos)**.
- **Smoke test E2E en producción:** **24 de 24 verificaciones superadas**, validando inicio de sesión real, emisión de tokens, llamadas a la API, refresco de credenciales y revocación de sesión.

A pesar de este excelente desempeño funcional, la auditoría identificó **tres vulnerabilidades críticas de operación y mantenimiento** que deben atenderse de inmediato:
1. **Omisión del timer de backups en systemd:** La infraestructura cuenta con un script de respaldo (`backup.sh`) probado y efectivo, pero el servicio periódico `travelmap-backup.timer` **no está instalado en systemd**. Los backups actuales se han ejecutado únicamente por intervención manual.
2. **Deriva de migraciones en la rama de recuperación:** La rama activa `fix/incomplete-registration-recovery` incorpora la migración `0023_pending_recovery.sql` y guards de esquema para subsanar el limbo de usuarios registrados incompletos. Esta migración aún no ha sido aplicada a la base de datos de producción.
3. **Bloqueo interactivo en el script de tests raíz:** El comando raíz `"test": "npm run test --workspaces"` dispara vitest en modo interactivo (*watch mode*) en el workspace de frontend, lo cual provoca bloqueos en ejecuciones desatendidas o pipelines de CI que no invoquen explícitamente `--run` o `test:run`.

---

## 2. Radiografía del Entorno Anfitrión y Procesos en Vivo (`legion-server`)

### 2.1. Métricas de Hardware y Sistema Operativo

```text
Host:           legion-server (Lenovo Legion 5)
Kernel:         Linux 7.0.0-42-generic #42-Ubuntu SMP PREEMPT_DYNAMIC x86_64
Uptime:         7 días, 4 horas
CPU:            Intel(R) Core(TM) i7-10750H @ 2.60GHz (6 núcleos / 12 hilos)
Load Average:   0.31, 0.45, 0.78 (Reposo) | ~5.8 (Durante ejecución paralela de tests)
Memoria RAM:    15 GiB Total | 8.6 GiB Usado | 6.4 GiB Disponible (9.8 GiB en reposo puro)
Swap:           7.8 GiB Total | 1.0 GiB Usado | 6.7 GiB Libre
Almacenamiento: NVMe 466 GiB Total | 97 GiB Usado (22%) | 345 GiB Libres en /
```

El servidor opera holgado. Incluso al someterlo a la carga concurrente masiva de las suites de Vitest compilando y ejecutando más de 8.800 pruebas en paralelo sobre los 12 hilos lógicos de la CPU, el sistema no presentó throttling térmico ni swap exhaustion.

### 2.2. Estado y Huella de Recursos de los Contenedores Docker

La pila de TravelMap se despliega mediante perfiles de Docker Compose con límites estrictos de memoria y CPU por contenedor:

| Contenedor | Imagen | Estado | Consumo RAM / Límite | % RAM | Consumo CPU | Hardening & Seguridad |
|---|---|---|---|---|---|---|
| **`travelmap-proxy`** | `travelmap-proxy:local` (Caddy 2.11.7) | `Up 20 hours (healthy)` | 15.5 MiB / 128 MiB | 12.1% | 0.00% | `read_only: true`, `cap_drop: [ALL]`, `NET_BIND_SERVICE`, `no-new-privileges` |
| **`travelmap-backend`** | `travelmap-backend:local` (Node 22 / Hono) | `Up 20 hours (healthy)` | 31.7 MiB / 256 MiB | 12.4% | 0.01% | `read_only: true`, `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `no-new-privileges` |
| **`travelmap-keycloak`** | `travelmap-keycloak:local` (Keycloak 26.8.1) | `Up 20 hours (healthy)` | 594.5 MiB / 1.0 GiB | 58.1% | 2.13% | Heap JVM `-Xms256m -Xmx768m`, Quarkus runtime, `no-new-privileges` |
| **`travelmap-postgres`** | `postgres:16-alpine` | `Up 7 days (healthy)` | 38.6 MiB / 512 MiB | 7.5% | 0.04% | `shared_buffers=128MB`, `max_connections=60`, Red interna sin salida |

**Huella de memoria combinada del stack:** **~680 MiB RAM**, lo que representa menos del 5% de la memoria total del host. Esto permite una convivencia completamente armónica con los demás servicios alojados en el homelab (Immich, AdGuard Home, Prometheus, Grafana, Home Assistant, Vaultwarden).

### 2.3. Redes y Exposición de Puertos

- **Red Interna `db`:** Totalmente aislada (`internal: true`). El puerto 5432 de PostgreSQL no está publicado en el host ni en ninguna interfaz de red; únicamente es accesible por los contenedores `backend`, `keycloak` y `migrate`.
- **Red Perimetral `edge`:** Conecta al proxy Caddy con el backend y Keycloak.
- **Puertos en Host:**
  - `127.0.0.1:28080` -> Caddy Proxy (tráfico web general).
  - `127.0.0.1:28081` -> Keycloak Admin Console (acceso administrativo restringido).
  - Ningún puerto se encuentra expuesto en `0.0.0.0` (salvo que se active el perfil opcional `public-proxy`).
- **Ingreso Externo (Tailscale Funnel):**
  - El tráfico público ingresa mediante Tailscale Funnel hacia `https://legion-server.tailad4a36.ts.net`, terminando TLS en el nodo y redirigiendo localmente al proxy en `127.0.0.1:28080`.
  - La consola de administración de Keycloak y el realm `master` devuelven `404 Not Found` en el acceso público, y solo se habilitan ante peticiones internas de la tailnet que incluyan la cabecera verificada `Tailscale-User-Login: manudubovis@gmail.com`.

### 2.4. Servicios de Sistema y Automatizaciones (`systemd`)

Se auditaron los servicios administrados por systemd para TravelMap:
- `travelmap-purge-events.timer` (Activo / Waiting): Dispara diariamente `deploy/selfhost/scripts/purge-events.sh --apply` para depurar eventos de telemetría y auditoría fuera del período de retención.
- `travelmap-purge-unverified.timer` (Activo / Waiting): Dispara cada hora `deploy/selfhost/scripts/purge-unverified.sh --apply` para eliminar del sistema cuentas autorregistradas en Keycloak que nunca verificaron su correo electrónico dentro del plazo de 24 horas.
- `travelmap-runner.service` y `travelmap-runner-light.service` (Activos / Running): Daemons de runners de GitHub Actions self-hosted que procesan la integración continua localmente.
- **HALLAZGO CRÍTICO:** `travelmap-backup.timer` **no existe** en el registro de unidades activas. A pesar de que `backup-timer.sh` está diseñado en el repositorio, la tarea programada no ha sido activada en systemd.

---

## 3. Análisis Crítico de la Arquitectura

```mermaid
flowchart TD
    subgraph Cliente ["Cliente / Navegador"]
        UI["Multi-Page App (HTML5 / Vanilla TS / Leaflet)"]
        KCJS["Keycloak-js (OIDC PKCE + Silent SSO iframe)"]
        AI["AI Planner Engine (BYOK Browser-to-Gemini)"]
    end

    subgraph Perimetro ["Perímetro & Red (Host)"]
        TF["Tailscale Funnel / TLS"]
        Caddy["Caddy Proxy 2.11 (IP Masking /24, CSP, Gate Admin)"]
    end

    subgraph Aplicacion ["Stack Docker Aislado"]
        KC["Keycloak 26.8.1 (Quarkus / Java 21)"]
        API["Backend Hono / Node 22 (dist/server.mjs)"]
        PG[("PostgreSQL 16.8 (Esquemas travelmap y keycloak)")]
        Ledger[("Volumen /ledger (Tombstones de borrado ACC-01)")]
    end

    subgraph Externo ["Servicios Externos"]
        GoogleAI["Google AI Studio (Gemini 3.8 / 3.5 Flash)"]
        SMTP["Gmail SMTP (smtp.gmail.com:587 STARTTLS)"]
    end

    UI -->|"HTTPS"| TF
    TF -->|"127.0.0.1:28080"| Caddy
    AI -->|"BYOK Directo (CORS)"| GoogleAI
    Caddy -->|"Proxy /api/*"| API
    Caddy -->|"Proxy /auth/*"| KC
    Caddy -->|"Estáticos (Same-Origin)"| UI
    API -->|"Pool pg (máx 10)"| PG
    KC -->|"JDBC Quarkus"| PG
    API -->|"Escritura atómica"| Ledger
    API -->|"Transaccional"| SMTP
    KC -->|"Alertas OIDC"| SMTP
```

### 3.1. Arquitectura Frontend: Multi-Page Application (MPA) vs SPA
- **Diseño:** TravelMap no utiliza un framework SPA monolítico (como Next.js o Vite SPA en un solo bundle). Emplea páginas HTML dedicadas (`index.html`, `dashboard.html`, `trip.html`, `trip-edit.html`, `profile.html`, `recover.html`, `privacy.html`), cada una compilada con su propio script de entrada TypeScript y catálogo i18n segregado.
- **Fortalezas:**
  1. Cero costo de hidratación y tiempos de primer renderizado ultrarrápidos (< 200 ms).
  2. Aislamiento de fallos: Un error en el visualizador del mapa no rompe la pantalla de perfil o de edición.
  3. Código desacoplado y bundles ligeros sin dependencias complejas de estado global.
- **Debilidades y Fricciones de Arquitectura:**
  1. *Flickering entre páginas:* Al navegar de `dashboard.html` a `trip-edit.html`, el navegador realiza una recarga de página completa.
  2. *Re-inicialización de sesión:* Cada página debe volver a instanciar `keycloak-js`, consultar el estado del token y validar la sesión mediante el iframe invisible `silent-check-sso.html`. Aunque toma entre 100 y 300 ms gracias al almacenamiento local, produce un parpadeo visual en el encabezado.
  3. *Bloqueo de iframes de terceros:* En navegadores móviles con políticas estrictas de privacidad (como Safari iOS con *Prevent Cross-Site Tracking* agresivo), la carga de `silent-check-sso.html` puede fallar si no se encuentra en el mismo origen exacto. Esto se mitigó exitosamente con `FRONTEND_MODE=selfhost` sirviendo frontend y Keycloak bajo el mismo dominio (`legion-server.tailad4a36.ts.net`).

### 3.2. Arquitectura de Inteligencia Artificial: BYOK Descentralizado
- **Modelo:** El generador de itinerarios opera bajo el paradigma **BYOK (*Bring Your Own Key*)**. El usuario ingresa su clave personal de Google AI Studio, la cual se persiste de forma local y segura en el navegador (`localStorage`).
- **Análisis Crítico:**
  - **Ventaja de Negocio y Homelab:** Esta decisión arquitectónica es excepcional. Elimina completamente del servidor el costo computacional de inferencia, la cuota de API, el riesgo de facturaciones inesperadas y el tráfico de ancho de banda. Si 10 usuarios generan itinerarios complejos al mismo tiempo, la carga de red y CPU en `legion-server` es exactamente **cero**.
  - **Estrategia Escalonada (Staged Pipeline):**
    - *Etapa 0:* Captura rápida de preferencias sin inferencia (ritmo, presupuesto, intereses).
    - *Etapa 1 (Punto de Control de Ruta):* Generación rápida de la lista de ciudades y noches. El usuario puede modificar, ordenar o eliminar paradas antes de que se gaste cuota en actividades detalladas.
    - *Etapa 2 (Generación Paralela por Parada):* Generación en bloques de hasta 5 días por ciudad, permitiendo reintentar una parada fallida sin perder el resto del viaje.
  - **Resiliencia:** Incorpora fallback automático de modelo (`gemini-3.8-flash` -> `gemini-3.5-flash-lite`), soporte de streaming mediante Server-Sent Events (SSE) y timeouts dinámicos para tolerar tiempos de razonamiento (*thinking tokens*).

### 3.3. Arquitectura de Backend: Hono + Drizzle ORM
- **Framework:** Hono 4.13 sobre Node.js 22, empaquetado en un único archivo ESM minificado (`dist/server.mjs`) mediante `esbuild`.
- **Base de Datos y Transacciones:**
  - Emplea `node-postgres` (`pg`) con un pool restringido a `PG_POOL_MAX=10` conexiones.
  - Las reglas de negocio de integridad de fechas (`BIZ-07`) están implementadas mediante transacciones SQL con bloqueos explícitos (`SELECT ... FOR UPDATE`), impidiendo que dos peticiones concurrentes inserten días fuera del rango de una parada o achiquen una parada dejando días huérfanos.
- **Manejo de Errores y Seguridad:**
  - Middleware de manejo de errores uniforme (`errors.ts` / `M-09`): Captura excepciones de base de datos sin filtrar nombres de tablas o detalles internos en respuestas 500.
  - Mitigación de Enumeración de Cuentas: Los endpoints de recuperación y cambio de contraseña consumen el mismo tiempo y retornan respuestas idénticas tanto para correos existentes como inexistentes.
  - Eliminación de Cuentas Conforme a Privacidad (`ACC-01`): Proceso atómico en tres pasos (marcado, borrado en cascada y registro en ledger `/ledger` persistido fuera de la base de datos).

### 3.4. Arquitectura de Identidad: Keycloak 26.8.1 + WebAuthn
- **Estándar:** OIDC / OAuth 2.0 con PKCE obligatorio.
- **Passkeys de Primer Orden:**
  - El realm `japan-trip` prioriza WebAuthn / Passkeys como factor primario sin requerir contraseñas tradicionales.
  - **Protección contra Bloqueo Permanente (`ID-D05`):** El endpoint `DELETE /api/users/me/passkeys/:credentialId` prohíbe eliminar la última passkey registrada si la cuenta no cuenta con una contraseña de respaldo activa.
- **Recuperación de Registros Incompletos (`pending_recovery`):**
  - Se identificó un caso de borde en producción: usuarios que completaban el formulario de registro en Keycloak pero abandonaban la pestaña antes de registrar la passkey o antes de ser redirigidos a la app para aprovisionar su fila en la tabla `users`.
  - La rama `fix/incomplete-registration-recovery` introduce la tabla `pending_recovery` para permitir a dichos usuarios solicitar un código de recuperación vía email sin requerir que la cuenta exista previamente en la tabla `users`.

---

## 4. Auditoría del Repositorio y Deuda Técnica

### 4.1. Calidad del Código y Tipado
- **TypeScript Strict:** Tanto en backend como frontend, `tsc --noEmit` ejecuta sin errores de tipado.
- **Invariante Estética de Esquinas Rectas:** La regla de interfaz `--jp-radius: 0` se valida formalmente mediante `ui-square-corners.test.ts`. Todos los componentes, modales, botones y selectores respetan estrictamente la estética visual del proyecto.
- **Higiene de Secretos:** El repositorio utiliza `gitleaks` con configuración personalizada en `.gitleaks.toml`. No se detectaron secretos ni credenciales en el historial de commits.

### 4.2. Hallazgos y Puntos de Atención en el Código

#### A. Estado de Migraciones Drizzle en Base de Datos vs Código
- En el código (`backend/src/db/migrations/`): Existen **24 archivos de migración** (del `0000_initial.sql` al `0023_pending_recovery.sql`).
- En la base de datos de producción (`drizzle.__drizzle_migrations`): Existen **21 registros aplicados**.
  - La última migración registrada en base de datos es la correspondiente al índice 22 (`0022_credential_leases.sql` con timestamp `1791392400000`).
  - La migración `0023_pending_recovery.sql` (índice 23 en `_journal.json`) aún no se ha corrido en producción.
  - *Diagnóstico:* El backend cuenta con `schema-guard.ts` que desactiva de forma segura las rutas de recuperación si la tabla `pending_recovery` no existe en la base. Sin embargo, antes de promover `fix/incomplete-registration-recovery` a producción, se debe ejecutar la migración (`npm run db:migrate`).

#### B. Script de Test Raíz Incompleto
- En el `package.json` raíz:
  ```json
  "test": "npm run test --workspaces"
  ```
- En `frontend/package.json`:
  ```json
  "test": "vitest",
  "test:run": "vitest run"
  ```
- *Problema:* Al ejecutar `npm test` desde la raíz, npm invoca `vitest` en el workspace de frontend sin la bandera `--run`, lo que activa el modo observador interactivo (*watch mode*). En procesos automatizados, scripts de despliegue o subagentes, la ejecución se queda esperando indefinidamente pulsaciones de teclado (`q`, `h`).
- *Solución Recomendada:* Cambiar el script de frontend a `"test": "vitest run"` y añadir `"test:watch": "vitest"`, o configurar el script raíz para invocar `"test": "npm run test:run --workspace=frontend && npm run test --workspace=backend"`.

#### C. Deprecación en Keycloak 26.8.1 (`Full scope allowed`)
- En los registros de Keycloak se repite la advertencia:
  ```text
  Client 'japan-trip-frontend' in the realm 'japan-trip' has 'Full scope allowed' switch enabled.
  This client switch is deprecated and will be removed in the future.
  ```
- *Solución:* En `deploy/selfhost/state/terraform/keycloak/local.tfvars`, desactivar `frontend_full_scope_allowed = false` y aplicar mediante `./scripts/keycloak-apply.sh`.

#### D. Coexistencia de Orígenes Frontend
- El proxy y Keycloak mantienen autorizados simultáneamente:
  1. `https://legion-server.tailad4a36.ts.net` (Origen autohospedado principal).
  2. `https://manudubo.github.io/PruebaMapJapan` (Origen heredado de GitHub Pages).
- *Recomendación:* Desactivar `FRONTEND_PAGES_ALSO=false` una vez confirmada la migración definitiva de todos los clientes al dominio de Tailscale, reduciendo la superficie de exposición de CORS y eliminando dependencias de infraestructura externa.

---

## 5. Auditoría de la Base de Datos PostgreSQL

Se inspeccionó directamente la instancia `travelmap-postgres` (PostgreSQL 16.8):

### 5.1. Volumetría de Tablas en Producción

| Tabla | Esquema | Filas Vivas | Propósito |
|---|---|---|---|
| `activities` | public | 47 | Actividades planificadas en destinos |
| `destinations` | public | 23 | Ciudades y paradas de itinerario |
| `days` | public | 18 | Días asignados a paradas |
| `trips` | public | 9 | Itinerarios creados |
| `users` | public | 7 | Usuarios registrados en la aplicación |
| `hotels` | public | 6 | Hoteles vinculados a paradas |
| `app_events` | public | 6 | Eventos de auditoría de producto anonimizados |
| `transits` | public | 1 | Tramos interurbanos (tren/avión/bus) |
| `trip_budgets` | public | 1 | Presupuestos de viajes |
| `trip_calendar_feeds` | public | 1 | Feeds privados de suscripción iCalendar |
| `email_otp_codes` | public | 1 | Desafíos OTP activos |
| `client_errors` | public | 0 | Reportes de errores de cliente (vacío, saludable) |
| `credential_leases` | public | 0 | Cerrojos de eliminación de passkeys |
| `trip_expenses` | public | 0 | Gastos registrados |
| `trip_collaborators` | public | 0 | Invitaciones y miembros de viajes |
| `trip_fx_rates` | public | 0 | Tipos de cambio fijos |
| `__drizzle_migrations` | drizzle | 21 | Registro histórico de migraciones |

### 5.2. Base de Datos de Keycloak (`keycloak`)
- **Usuarios en Keycloak:** 11 usuarios registrados (`user_entity`).
- **Credenciales en Keycloak:** 15 credenciales asociadas (`credential`), reflejando la coexistencia de usuarios con passkeys primarias y contraseñas de respaldo.
- **Rendimiento JDBC:** La directiva `QUARKUS_DATASOURCE_JDBC_VALIDATE_ON_BORROW=true` previene errores 500 tras reinicios de Postgres comprobando la validez de las conexiones en el pool antes de usarlas.

---

## 6. Resultados de las Suites de Pruebas Ejecutadas en Vivo

Se ejecutó la totalidad de las suites de prueba en el entorno real del servidor:

### 6.1. Suite de Backend (Vitest)
```text
Comando:    cd backend && npm test
Resultado:  Test Files: 113 passed (113)
            Tests:      3.648 passed (3.648)
            Duración:   169.46s
```
- Cobertura validada:
  - Pruebas adversariales de inyección IDOR en todas las rutas de trips, destinations y transits.
  - Pruebas de concurrencia en coherencia de fechas (`BIZ-07`) con bloqueos forzados de transacción.
  - Pruebas de fuerza bruta contra códigos OTP y cap horario de peticiones (`BUG-16`).
  - Pruebas de eliminación de cuentas con inyección de caídas intermedias (*crash resilience*).

### 6.2. Suite de Frontend (Vitest)
```text
Comando:    cd frontend && npm run test:run
Resultado:  Test Files: 178 passed (178)
            Tests:      5.186 passed (5.186)
            Duración:   66.15s
```
- Cobertura validada:
  - Higiene de catálogos i18n en español argentino: 1.047 pruebas de correspondencia de claves sin traducciones huérfanas.
  - Diagnósticos y fallbacks del planificador con IA: simulación de streams truncados, límites de output tokens y timeouts de razonamiento.
  - Seguridad contra XSS en listas de passkeys, widgets del clima y sanitización DOMPurify.
  - Resiliencia del Service Worker ante respuestas 401/403.

### 6.3. Smoke Test de Producción End-to-End (`smoke.sh`)
```text
Comando:    ./deploy/selfhost/scripts/smoke.sh
Resultado:  24 checks pasados, 0 advertencias, 0 fallos (Exit code 0)
```
- Validaciones en vivo contra el dominio HTTPS real:
  - Endpoints de salud respondiendo 200 OK en Caddy y Backend.
  - Redirecciones de login OIDC en Keycloak aceptadas para las 5 páginas registradas.
  - Rechazo inmediato de peticiones con `redirect_uri` no autorizados (protección Open Redirect).
  - Bloqueo de la consola de administración en el acceso público (404) y habilitación con la cabecera del propietario.
  - Validación de cabeceras de seguridad: HSTS (`Strict-Transport-Security`), `X-Content-Type-Options: nosniff` y CSP estricto sin `'unsafe-inline'`.
  - Simulación completa de inicio de sesión de usuario, consulta de endpoints autenticados, refresco de token y logout con revocación efectiva.

---

## 7. Matriz Crítica de Riesgos

| ID | Área | Riesgo / Hallazgo | Probabilidad | Impacto | Severidad | Mitigación Inmediata |
|---|---|---|---|---|---|---|
| **RSK-01** | Operaciones | **Falta de timer de backups automático en systemd.** Los backups de TravelMap son exclusivamente manuales. | Media | Crítico | **ALTO (P0)** | Ejecutar `./deploy/selfhost/scripts/backup-timer.sh install` para programar backup nocturno. |
| **RSK-02** | Base de Datos | **Migración 0023 pendiente en Postgres de producción.** La rama `fix/incomplete-registration-recovery` requiere esta tabla. | Alta | Medio | **MEDIO (P1)** | Correr `npm run db:migrate` en el despliegue del PR. |
| **RSK-03** | Mantenimiento | **`npm test` en la raíz se cuelga en modo interactivo** por vitest en frontend. | Alta | Medio | **MEDIO (P1)** | Modificar script en `frontend/package.json` a `"test": "vitest run"`. |
| **RSK-04** | Seguridad IAM | **Advertencia de switch `Full scope allowed` en Keycloak.** Se eliminará en futuras versiones de Keycloak. | Media | Bajo | **BAJO (P2)** | Aplicar cambio en Terraform (`frontend_full_scope_allowed = false`). |
| **RSK-05** | Red / CORS | **Superficie de ataque residual por mantener GitHub Pages en CORS.** | Baja | Bajo | **BAJO (P2)** | Configurar `FRONTEND_PAGES_ALSO=false` en `.env`. |

---

## 8. Plan de Acción y Recomendaciones Priorizadas

### Prioridad 0 (P0 - Inmediato / Próximas 24 horas)
1. **Activar el timer de backups en systemd:**
   ```bash
   cd /home/manu/projects/travelmap
   ./deploy/selfhost/scripts/backup-timer.sh install
   systemctl list-timers | grep travelmap-backup
   ```
2. **Corregir el script de test de frontend para evitar bloqueos:**
   En `frontend/package.json`, establecer:
   ```json
   "test": "vitest run",
   "test:watch": "vitest"
   ```

### Prioridad 1 (P1 - Corto Plazo / Próximo Release)
1. **Promover y desplegar la recuperación de registros incompletos:**
   - Mergear la rama `fix/incomplete-registration-recovery`.
   - Ejecutar la migración `0023_pending_recovery.sql`:
     ```bash
     ./deploy/selfhost/scripts/compose.sh run --rm migrate npm run db:migrate
     ```
   - Reconstruir y reiniciar el backend:
     ```bash
     ./deploy/selfhost/scripts/deploy.sh
     ```
2. **Desactivar `Full scope allowed` en Keycloak:**
   - En `deploy/selfhost/state/terraform/keycloak/local.tfvars`, fijar `frontend_full_scope_allowed = false` y ejecutar `./deploy/selfhost/scripts/keycloak-apply.sh`.

### Prioridad 2 (P2 - Medio Plazo)
1. **Retiro formal del origen GitHub Pages:**
   - Desactivar `FRONTEND_PAGES_ALSO=false` para cerrar el perímetro de CORS exclusivamente al dominio de Tailscale.
2. **Copia remota de backups (*off-site*):**
   - Configurar `BACKUP_RCLONE_REMOTE` en `.env` hacia un bucket S3 o Google Cloud Storage para proteger los volcados ante fallos físicos del disco NVMe del servidor.

---

## 9. Veredicto Final

TravelMap se encuentra en un estado **operativo sobresaliente**. Su arquitectura descentralizada de IA (BYOK), su modelo de identidad basado en Passkeys y su estricto aislamiento de base de datos demuestran un diseño sumamente maduro.

Al implementar la programación automática de backups (P0) y aplicar la migración pendiente de recuperación de cuentas (P1), la plataforma quedará blindada tanto a nivel funcional como operativo para su uso productivo continuo.
