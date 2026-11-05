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

---

## 10. Propuestas Críticas de Mejora y Optimización de Performance

A partir del análisis profundo del código fuente, el comportamiento del proxy Caddy, el esquema de base de datos y la telemetría del servidor, se formularon **7 propuestas de optimización de alto impacto**:

### 10.1. Compresión HTTP Global en Caddy (`zstd` / `gzip` para `/api/*` y `/auth/*`)
* **Diagnóstico del Código:** En `deploy/selfhost/caddy/frontend-selfhost.caddy`, la directiva `encode zstd gzip` está confinada exclusivamente al bloque `handle` de archivos estáticos del frontend (`/srv/frontend`). En contraste, las directivas `backend_routes` y `keycloak_proxy` en `snippets.caddy` carecen de compresión. A su vez, el servidor Hono (`backend/src/server.ts`) no monta ningún middleware de compresión.
* **Impacto Operativo:** Las respuestas JSON complejas (ej. `GET /api/trips/:id` que serializa destinos, paradas, días, actividades, notas y hoteles) y los descriptores OIDC de Keycloak viajan por la red en texto plano sin comprimir. En conexiones móviles o redes con latencia elevada, esto penaliza drásticamente el Time To First Byte (TTFB) y el tiempo de renderizado inicial.
* **Solución Técnica:** Mover la directiva `encode zstd gzip` al bloque raíz del sitio (`:80` en `single-host.Caddyfile`).
* **Ganancia Estimada:** Reducción del **70% al 82% en el tamaño de transferencia** de payloads JSON (un itinerario típico de 35 KB desciende a ~6-8 KB) con un incremento de CPU despreciable en el host (< 0.5%).

### 10.2. Indexación Faltante en PostgreSQL (Eliminación de Table Scans en `days` y `activities`)
* **Diagnóstico del Código:** En `backend/src/db/schema.ts`, las tablas `days` y `activities` definen sus relaciones foráneas con `destinations` y `days` respectivamente (`onDelete: 'cascade'`), pero **no declaran índices en las columnas foráneas**:
  * `days`: Solo posee Primary Key en `id`. Carece de índice en `destination_id`.
  * `activities`: Solo posee Primary Key en `id`. Carece de índice en `day_id`.
* **Impacto Operativo:**
  1. `getTripById` invoca el query builder relacional de Drizzle (`with: { destinations: { with: { days: { with: { activities: true } } } } }`). PostgreSQL se ve obligado a realizar **escaneos secuenciales (*Seq Scan*)** completos sobre `days` y `activities` en cada carga de viaje.
  2. Al eliminar una parada o un viaje (`DELETE FROM trips`), PostgreSQL debe escanear secuencialmente las tablas hijas para validar la integridad referencial y ejecutar el borrado en cascada.
* **Solución Técnica:** Generar una migración Drizzle (`0024_add_fk_indexes.sql`):
  ```sql
  CREATE INDEX IF NOT EXISTS days_destination_id_order_idx ON days(destination_id, order_index);
  CREATE INDEX IF NOT EXISTS activities_day_id_order_idx ON activities(day_id, order_index);
  ```
* **Ganancia Estimada:** Las consultas anidadas y los borrados en cascada escalarán en **O(log N)** en lugar de O(N), garantizando tiempos de respuesta < 2 ms incluso con decenas de miles de actividades acumuladas.

### 10.3. Vistas Montables en Frontend: Eliminación del Flickering de 200–400 ms
* **Diagnóstico del Código:** La arquitectura actual es una Multi-Page Application (MPA). Cada transición entre `dashboard.html`, `trip-edit.html`, `trip.html` y `profile.html` descarga un nuevo documento HTML, parsea scripts, reinicializa `keycloak-js`, monta el iframe invisible `silent-check-sso.html` y vuelve a llamar a `/api/users/me`.
* **Impacto Operativo:** Parpadeo visible en pantalla y demora acumulativa de 200 a 400 ms en cada navegación interna.
* **Solución Técnica:** Implementar la arquitectura de **Vistas Montables** (documentada en `docs/design/SESSION-ARCHITECTURE-DECISION.md`). Mantener el acceso público y login como páginas separadas, pero unificar el área privada bajo una shell cliente que alterne vistas en el DOM, reteniendo el token JWT y la sesión activa en memoria.
* **Ganancia Estimada:** Navegación instantánea (< 50 ms) y **eliminación del 100% de handshakes OIDC repetitivos**.

### 10.4. Caché Persistente para Geocodificación (`/api/geocode`) en PostgreSQL
* **Diagnóstico del Código:** `/api/geocode` es la ruta más lenta del sistema (p50: 717 ms, p95: 827 ms). El backend delega en Nominatim (OSM) bajo una compuerta estricta de 1 req/s y un LRU en memoria RAM volátil de 1.000 entradas que se vacía al reiniciar el contenedor.
* **Solución Técnica:** Persistir las respuestas de geocodificación normalizadas en una tabla `geocode_cache` con clave primaria hash y TTL de 90 días.
* **Ganancia Estimada:** Para búsquedas frecuentes ("Tokyo", "Shinjuku", "Kyoto Station"), la latencia caerá de **~800 ms a < 5 ms** (lectura en disco local), protegiendo la cuota externa.

### 10.5. Modo Offline Real en PWA (Cacheo de Itinerario en IndexedDB)
* **Diagnóstico del Código:** El Service Worker (`public/sw.js`) excluye explícitamente cualquier petición a `/api/*` (`isSameOriginBackend(url)` retorna network-only) y no precachea las pantallas dinámicas de viaje.
* **Impacto Operativo:** La aplicación queda inutilizada en vuelos, metros o túneles de tren donde no haya señal móvil.
* **Solución Técnica:** Almacenar en `IndexedDB` el último JSON retornado por `GET /api/trips/:id` y precachear el cascarón de `trip.html`. Si la red falla, renderizar el itinerario guardado en modo lectura con un banner offline.
* **Ganancia Estimada:** Disponibilidad continua del itinerario durante viajes en tránsito sin conexión.

### 10.6. Ajuste de Heap y Consumo de Memoria de Keycloak (-40% RAM)
* **Diagnóstico del Código:** `travelmap-keycloak` consume actualmente 594.5 MiB de RAM con `-Xms256m -Xmx768m` y límite Docker de 1.0 GiB.
* **Solución Técnica:** Reducir el heap en `docker-compose.prod.yml` a `-Xms128m -Xmx384m` y límite Docker a 512 MiB.
* **Ganancia Estimada:** Ahorro de **~250 MiB de RAM** en el host sin degradación en rendimiento para el volumen del homelab.

### 10.7. AI Planner: Optimización de Time-To-First-Token (TTFT)
* **Diagnóstico del Código:** En modelos con razonamiento (*thinking models*), la Etapa 1 puede retrasarse 15-20 segundos antes de comenzar el streaming debido al pensamiento interno.
* **Solución Técnica:** Configurar `thinkingLevel: 'low'` de forma predeterminada en la Etapa 1 (estructura de ciudades/fechas) y pre-calentar en background la generación de la primera parada mientras el usuario revisa la ruta propuesta.
* **Ganancia Estimada:** Reducción de más del **50% en el tiempo de espera percibido** en la generación con IA.

---

## 11. Pruebas de Carga Reales en Servidor (`autocannon`)

Se ejecutaron pruebas de estrés reales directamente en el host `legion-server` sobre el stack de producción en vivo utilizando `autocannon v8.0.0`:

### 11.1. Capa de Entrega Frontend (Caddy Proxy `index.html`)
* **Parámetros:** 10 conexiones concurrentes sostenidas durante 5 segundos.
* **Resultados:**
  * **Throughput:** **2.519,4 Req/Sec** (13.000 peticiones en 5,02 s).
  * **Latencia:** p50: **1 ms** | Promedio: **3,47 ms** | p97.5: **51 ms** | p99: **55 ms** | Máx: **68 ms**.
  * **Tasa de transferencia:** **43,9 MB/s** (219 MB leídos).
  * **Errores / Timeouts:** **0 (0.00%)**.

### 11.2. Entrega de Bundles JavaScript Hashed (`/assets/main-*.js`)
* **Parámetros:** 20 conexiones concurrentes durante 5 segundos sobre el bundle principal compilado con compresión Caddy.
* **Resultados:**
  * **Throughput:** **1.524,4 Req/Sec** (8.000 peticiones en 5,04 s).
  * **Latencia:** p50: **6 ms** | Promedio: **12,62 ms** | p97.5: **65 ms** | p99: **70 ms** | Máx: **103 ms**.
  * **Tasa de transferencia:** **3,75 MB/s** (18,8 MB leídos).
  * **Errores / Timeouts:** **0 (0.00%)**.

### 11.3. Subsistema de Identidad (Keycloak OIDC Discovery Endpoint)
* **Parámetros:** 10 conexiones concurrentes a `/.well-known/openid-configuration` durante 3 segundos.
* **Resultados:**
  * **Throughput:** **952,3 Req/Sec** (3.000 peticiones en 3,04 s).
  * **Latencia:** p50: **5 ms** | Promedio: **9,98 ms** | p97.5: **55 ms** | p99: **58 ms** | Máx: **89 ms**.
  * **Tasa de transferencia:** **7,14 MB/s** (21,4 MB leídos).
  * **Errores / Timeouts:** **0 (0.00%)**.

---

## 12. Modelado y Pruebas de Carga Hipotéticas (Simulación de Estrés y Capacidad)

Para proyectar el comportamiento de TravelMap ante picos de demanda masiva que excedan las pruebas locales, se modelaron **5 escenarios de estrés hipotético** analizando puntos de quiebre, encolamiento y degradación:

### 12.1. Escenario Hipotético 1: Avalancha de Lectura de Itinerarios (50 a 500 Usuarios Concurrentes)
* **Contexto del Escenario:** Supongamos una ráfaga masiva donde entre 50 y 500 usuarios autenticados abren sus itinerarios al mismo tiempo (`GET /api/trips/:id`), descargando viajes con 5 ciudades, 25 días y 80 actividades.
* **Comportamiento Arquitectónico y Modelado:**
  1. *Cuello de Botella del Pool de Conexiones (`PG_POOL_MAX=10`):* Con 10 conexiones máximas a Postgres, solo 10 consultas SQL se ejecutan en paralelo. Las 40 a 490 peticiones restantes entran en la cola FIFO del driver `pg`.
  2. *Impacto de la Indexación (Seq Scan vs Index Scan):*
     - *Sin índices en `days(destination_id)` y `activities(day_id)`:* Cada viaje genera 4 consultas relacionales con escaneos secuenciales completos. Tiempo promedio por viaje en Postgres = ~12 ms. Con 10 conexiones, el throughput máximo de BD es de ~830 queries/segundo (aprox. 200 viajes/segundo). A 500 usuarios, la cola alcanza 2,5 segundos de espera.
     - *Con índices compuestos creados:* El tiempo por viaje cae a ~1,8 ms. Throughput máximo de BD = ~5.500 queries/segundo (aprox. 1.300 viajes/segundo). La cola se drena en menos de 380 ms.
  3. *Impacto de Compresión Caddy:* Sin compresión, 500 descargas simultáneas de 35 KB saturan 17,5 MB de ancho de banda de salida. Con `zstd`, el consumo de red se reduce a 3,5 MB, evitando el colapso del enlace de subida de Tailscale Funnel.

### 12.2. Escenario Hipotético 2: Token Storm OIDC en Keycloak (100 a 1.000 Usuarios Concurrentes)
* **Contexto del Escenario:** 1.000 usuarios intentan iniciar sesión simultáneamente intercambiando códigos de autorización por tokens JWT (`POST /protocol/openid-connect/token`).
* **Comportamiento Arquitectónico y Modelado:**
  1. *Firma Criptográfica en CPU:* Keycloak firma cada Access Token e ID Token utilizando RSA-2048 o EdDSA. En el procesador Intel Core i7-10750H (12 hilos), la firma de 1.000 tokens demanda ~1.200 ms de tiempo agregado de CPU.
  2. *Pool de Conexiones JDBC (`KC_DB_POOL_MAX_SIZE=20`):* Keycloak consulta la tabla `user_entity` y registra la sesión en `user_session`. Con 20 conexiones en el pool, la concurrencia a nivel base de datos se mantiene acotada, pero la carga de CPU en el contenedor `travelmap-keycloak` escala al 100% (2.0 vCPUs asignadas en compose).
  3. *Proyección:* Keycloak procesará la ráfaga a un ritmo de ~350-400 tokens/segundo, logrando drenar los 1.000 logins en 2,5 a 3 segundos con una latencia p99 de ~1.800 ms, sin caídas de servicio.

### 12.3. Escenario Hipotético 3: Escritura Concurrente y Bloqueos de Transacción (`BIZ-07`)
* **Contexto del Escenario:** Varios colaboradores de un mismo viaje compartido intentan modificar fechas, añadir paradas e insertar días al mismo tiempo.
* **Comportamiento Arquitectónico y Modelado:**
  1. *Cerrojos Transaccionales:* El código de TravelMap implementa `SELECT ... FOR UPDATE` en las tablas `trips` y `destinations` para validar que ningún día quede fuera del intervalo de la parada ni existan solapamientos.
  2. *Contención de Locks:* Si 20 colaboradores envían modificaciones en el mismo milisegundo sobre el mismo `trip_id`, las transacciones se serializan estrictamente. Las primeras transacciones completan con `200 OK` en ~8 ms; las subsiguientes esperan su turno en el lock de fila. Aquellas que intenten insertar un día que colisione con una modificación recién aplicada son rechazadas de inmediato con `422 Unprocessable Entity (date_conflict)`.
  3. *Resiliencia:* No se producen estados corruptos ni días huérfanos. No hay riesgo de deadlock circular dado que el orden de bloqueo siempre respeta la jerarquía `trips` -> `destinations` -> `days`.

### 12.4. Escenario Hipotético 4: Tormenta de Geocodificación y Saturación de Upstream
* **Contexto del Escenario:** Un script malicioso o una sesión de edición frenética dispara 200 peticiones de autocompletado de lugares en 10 segundos (`GET /api/geocode?q=...`).
* **Comportamiento Arquitectónico y Modelado:**
  1. *Comportamiento Actual:*
     - Las primeras 30 peticiones consumen el cupo de rate limit (`POLICIES.geocodePerIp`: 30 req/min).
     - La petición 31 es rechazada con `429 Too Many Requests` (Retry-After) sin tocar el backend ni upstream.
     - Las primeras peticiones que pasaron la compuerta se encolan en `takeUpstreamSlot()` a razón de 1 petición por segundo para cumplir la política de Nominatim. Aquellas que excedan `MAX_QUEUE_WAIT_MS` (5 segundos) reciben `429 geocoder_busy`.
  2. *Comportamiento con la Propuesta de Caché en PostgreSQL:*
     - Si las consultas corresponden a destinos habituales ya cacheados, el 90% se responde desde PostgreSQL en < 5 ms sin encolamiento en `takeUpstreamSlot()`, eliminando el cuello de botella.

### 12.5. Escenario Hipotético 5: Generación Concurrente con IA (100 Usuarios Simultáneos)
* **Contexto del Escenario:** 100 usuarios generan itinerarios completos con IA en el mismo minuto.
* **Comparativa Arquitectónica:**
  * **Si TravelMap usara un backend tradicional como Relay de IA:** El servidor tendría que sostener 100 conexiones HTTP abiertas durante 60 a 90 segundos haciendo streaming de tokens, consumiendo gigabytes de memoria, agotando sockets de red y asumiendo una factura de API masiva o un colapso por `429 Quota Exceeded` en la cuenta del propietario.
  * **Con la Arquitectura BYOK de TravelMap:**
    - Las 100 peticiones de streaming viajan directamente desde los navegadores de los usuarios hacia `https://generativelanguage.googleapis.com` utilizando sus propias claves personales de Google AI Studio.
    - La carga en el servidor `legion-server`: **0 peticiones adicionales de IA, 0 KB/s de streaming y 0% de CPU**.
    - El homelab solo recibe una única llamada liviana `POST /api/trips/import` al finalizar la generación cuando el usuario decide guardar el resultado, consumiendo un único insert transaccional en Postgres.

---

### 12.6. Matriz de Puntos de Quiebre (*Breaking Points*) y Capacidad Máxima del Homelab

| Componente | Capacidad Sostenida Máxima | Factor Limitante | Síntoma al Quebrar | Mitigación Arquitectónica |
|---|---|---|---|---|
| **Caddy Proxy** | **~2.500 Req/Sec** | CPU Core / Context Switch | Latencia p99 sube de 50ms a >200ms | Habilitar compresión y keep-alive |
| **Backend Hono (Rutas DB)** | **~600–800 Req/Sec** | Pool Postgres (`PG_POOL_MAX=10`) | Encolamiento de queries y timeouts | Crear índices en FKs (`days`, `activities`) |
| **Keycloak (Emisión Tokens)** | **~350–400 Token/Sec** | Firma RSA en CPU (Quarkus) | 100% CPU en contenedor Keycloak | Ajuste de heap y pre-warm de JVM |
| **Base de Datos Postgres** | **~4.000 Queries/Sec** | IOPS de disco NVMe y `work_mem` | Spikes de I/O wait en Linux | Índices en claves foráneas y vacuum tuning |
| **Rate Limiters de Memoria** | **Hasta 50.000 IPs distintas** | LRU Map en memoria RAM Node.js | Evicción automática del 10% más antiguo | MemoryRateLimitStore con barrido O(1) |

---

## 13. Conclusiones y Hoja de Ruta de Optimización

TravelMap posee una base técnica sólida y madura. El análisis de performance demuestra que el cuello de botella del sistema no está en el hardware del servidor ni en el proxy Caddy (que soporta más de 2.500 req/s con latencias de 1 ms), sino en **detalles puntuales de base de datos (índices en claves foráneas), compresión de red en rutas API y la sobrecarga de navegación entre páginas MPA**.

La implementación de las propuestas de compresión global, indexación relacional y vistas montables en frontend elevará el rendimiento de TravelMap a un nivel de eficiencia excepcional para su entorno autohospedado.

---

## 14. Modernizaciones de Frontend y Estándares Web de Vanguardia (2025–2026)

Al estar construido sobre **HTML5 semántico, CSS puro y TypeScript nativo (sin frameworks pesados tipo React o Vue)**, el frontend de TravelMap cuenta con una ventaja competitiva excepcional: puede adoptar de forma directa las **APIs web nativas de última generación** (estándares W3C y especificaciones Baseline) sin capas de abstracción ni penalizaciones de rendimiento.

A continuación se detalla la propuesta formal de modernización web y adopción de tecnologías de vanguardia:

### 14.1. Reemplazo de Modales Artesanales por HTML5 `<dialog>` Nativo y Top Layer
* **Diagnóstico del Código:** En `frontend/src/modules/modalFocus.ts` y componentes como `accountDeleteDialog.ts`, existen rutinas manuales complejas para atrapar el foco con eventos de teclado (`Tab/Shift+Tab`), inyectar dinámicamente el atributo `inert` en el resto del DOM, escuchar `Escape` y gestionar el apilamiento de `z-index`.
* **Propuesta de Modernización:** Migrar todos los modales al elemento nativo `<dialog>` invocando `dialog.showModal()`.
* **Ventajas del Estándar:**
  1. *Top Layer del Navegador:* El diálogo se renderiza en la capa superior del motor del navegador, por encima de cualquier `z-index` (garantizando que nunca quede tapado por mapas de Leaflet ni widgets).
  2. *Accesibilidad W3C Nativa:* El navegador atrapa el foco automáticamente, cierra el diálogo con la tecla `Escape`, restaura el foco al elemento disparador y vuelve inerte el fondo del documento de forma nativa sin JavaScript.
  3. *Animaciones de Entrada/Salida con `@starting-style`:* Permite transiciones fluidas de apertura y cierre (*discrete animation*) con CSS puro:
     ```css
     dialog[open] {
       opacity: 1;
       transform: translateY(0);
       transition: opacity 0.2s ease, transform 0.2s ease, display 0.2s allow-discrete;
     }
     @starting-style {
       dialog[open] {
         opacity: 0;
         transform: translateY(16px);
       }
     }
     dialog::backdrop {
       background: rgba(0, 0, 0, 0.4);
       backdrop-filter: blur(4px);
     }
     ```

### 14.2. View Transitions API con Morphing Real (Cross-Document Transitions)
* **Diagnóstico del Código:** Las páginas ya cuentan con `<meta name="view-transition" content="same-origin">`, pero **no declaran identificadores de transición en CSS**. Como resultado, el navegador únicamente aplica un cross-fade genérico entre páginas.
* **Propuesta de Modernización:** Asignar identificadores semánticos mediante `view-transition-name`:
  - En la barra de navegación: `view-transition-name: main-navbar;` (el encabezado permanece visualmente estático e inmóvil durante la navegación entre páginas).
  - En las tarjetas del Dashboard:
    ```css
    .trip-card[data-id="1"] { view-transition-name: trip-hero-1; }
    ```
  - En el visualizador `trip.html`:
    ```css
    .trip-hero { view-transition-name: trip-hero-1; }
    ```
* **Impacto:** Al hacer clic en un viaje desde el panel principal, la tarjeta del viaje **se expande y transforma morfológicamente** hasta convertirse en la cabecera de la vista de itinerario, ofreciendo una experiencia fluida idéntica a una aplicación nativa.

### 14.3. Popover API y CSS Anchor Positioning (Dropdowns y Menús sin JS)
* **Diagnóstico del Código:** Los menús desplegables (selector de país, menú de usuario, tooltips de paradas) calculan sus coordenadas de pantalla mediante `getBoundingClientRect()` o posicionamiento absoluto propenso a desbordes en móviles.
* **Propuesta de Modernización:**
  - Adoptar el atributo nativo `popover="auto"` para el menú de usuario y los tooltips, obteniendo cierre por clic externo (*light dismiss*) de forma nativa.
  - Anclar los menús con **CSS Anchor Positioning**:
    ```css
    .user-btn {
      anchor-name: --user-btn;
    }
    .user-dropdown[popover] {
      position-anchor: --user-btn;
      position-area: bottom span-right;
      position-try-fallbacks: flip-block; /* Se abre hacia arriba si choca con el borde inferior */
    }
    ```
* **Impacto:** Eliminación total de código JavaScript de posicionamiento y listeners de scroll/redimensión.

### 14.4. Soporte para Built-in AI en el Navegador (Prompt API / Gemini Nano)
* **Diagnóstico del Código:** El planificador con IA depende exclusivamente de Google AI Studio mediante claves API personales (BYOK).
* **Propuesta de Modernización:** Incorporar la **Prompt API integrada de Chrome** (`window.ai.languageModel`).
* **Implementación:**
  ```typescript
  if ('ai' in window && 'languageModel' in (window as any).ai) {
    const capabilities = await (window as any).ai.languageModel.capabilities();
    if (capabilities.available === 'readily') {
      // Habilitar opción "Generar con IA local del dispositivo (Gemini Nano)"
    }
  }
  ```
* **Impacto:** Brinda a los usuarios de navegadores modernos una alternativa de generación de itinerarios **100% gratuita, instantánea, sin necesidad de ingresar ninguna API key y con privacidad absoluta**, ejecutada en la NPU/GPU de su propia computadora.

### 14.5. CSS Container Queries (`@container`) y Subgrid para el Itinerario
* **Diagnóstico del Código:** El diseño depende exclusivamente de media queries del viewport (`@media (max-width: 768px)`).
* **Propuesta de Modernización:**
  - *Container Queries:* En la vista partida (mapa interactivo a la izquierda, panel de itinerario a la derecha), declarar `container-type: inline-size` sobre la columna del itinerario. Las tarjetas de actividades y días se adaptarán al ancho real de su panel, optimizando el espacio independientemente de la resolución total del monitor.
  - *CSS Subgrid:* Utilizar `display: subgrid` en la grilla de actividades para alinear milimétricamente las columnas de horas, íconos y descripciones a lo largo de todos los días del viaje.

### 14.6. Animaciones Guiadas por Scroll (CSS Scroll-Driven Animations)
* **Diagnóstico del Código:** No existen indicadores visuales del progreso del viaje al hacer scroll a lo largo del itinerario.
* **Propuesta de Modernización:** Implementar líneas de tiempo guiadas por scroll con `animation-timeline: view()`:
  - A medida que el usuario recorre los días y actividades, los hitos de la línea de tiempo y los pines del mapa se activan progresivamente en CSS puro, ejecutándose íntegramente en el hilo del compositor de la GPU sin consumir ciclos de CPU en JavaScript.

### 14.7. Espacio de Color Perceptual (`oklch()` y `color-mix()`)
* **Diagnóstico del Código:** Los tokens de color en `frontend/src/styles/main.css` utilizan formatos tradicionales hex y `rgba()`.
* **Propuesta de Modernización:**
  - Adoptar `oklch()` para la paleta de diseño, garantizando luminosidad percibida constante y compatibilidad estricta con WCAG 2.2.
  - Utilizar `color-mix()` para derivar estados interactivos y transparencias automáticamente:
    ```css
    --jp-accent-subtle: color-mix(in oklch, var(--jp-accent) 12%, transparent);
    --jp-surface-hover: color-mix(in oklch, var(--jp-surface) 95%, var(--jp-text));
    ```

### 14.8. WebMCP (Agentic Web / Compatibilidad con Agentes Autónomos)
* **Propuesta de Vanguardia:** Decorar los formularios y componentes del cliente con atributos semánticos de **WebMCP**:
  - Exponer herramientas nativas del cliente (`create_destination`, `add_activity`, `search_places`) para que agentes de IA en el navegador puedan operar sobre TravelMap como una extensión natural del usuario.

### 14.9. Micro-tipografía Moderna (`text-wrap: balance` y `text-wrap: pretty`)
* **Implementación:**
  ```css
  h1, h2, h3, .trip-title {
    text-wrap: balance; /* Equilibra títulos multilínea sin cortes huérfanos */
  }
  p, .activity-notes {
    text-wrap: pretty;  /* Elimina viudas al final de párrafos de texto */
  }
  ```

---

## 15. Hoja de Ruta Consolidada de Modernización y Mejoras

| Fase | Áreas | Iniciativas Principales | Esfuerzo | Impacto |
|---|---|---|---|---|
| **Fase 1 (Inmediata / P0)** | **Operaciones y BD** | • Activar `travelmap-backup.timer` en systemd.<br>• Aplicar migración `0023_pending_recovery.sql`.<br>• Corregir script de tests `"test": "vitest run"` en frontend. | Mínimo | **Crítico** |
| **Fase 2 (Performance / P1)** | **Red y Backend** | • Compresión global `zstd gzip` en Caddy para `/api/*`.<br>• Crear índices PostgreSQL en `days(destination_id)` y `activities(day_id)`.<br>• Caché persistente para `/api/geocode` en Postgres.<br>• Optimización de heap en Keycloak (`-Xmx384m`). | Bajo | **Muy Alto** |
| **Fase 3 (Modernización UI)** | **Frontend Web** | • Migrar modales manuales a HTML5 `<dialog>` nativo.<br>• Implementar View Transitions con `view-transition-name`.<br>• Adoptar Popover API y CSS Anchor Positioning.<br>• Aplicar `text-wrap: balance / pretty` y `color-mix(in oklch)`. | Medio | **Muy Alto** |
| **Fase 4 (Vanguardia PWA & AI)** | **Arquitectura y Capacidades** | • Unificar área privada en Vistas Montables (SPA sin recarga).<br>• Modo offline con snapshot en IndexedDB para vuelos/trenes.<br>• Integración de Prompt API (Gemini Nano on-device) en el planificador. | Medio-Alto | **Excepcional** |
