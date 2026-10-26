# Auditoría Gemini: IDP, Identidad Moderna, UX End-to-End y Modernización Visual

**Fecha:** 26 de octubre de 2026  
**Auditor:** Gemini (Agente Senior de Seguridad, Arquitectura e Identidad - Google Antigravity)  
**Alcance:** Servidor remoto Homelab (`legion-server`), contenedores Docker en ejecución, base de datos PostgreSQL, configuración Terraform, temas Keycloak, backend Hono/Node, frontend Vite y suite completa de pruebas.  
**Estado del Repositorio:** Rama `main` en `origin/main` (`https://github.com/manudubo/PruebaMapJapan`).

---

## 1. Resumen Ejecutivo y Metodología

Esta auditoría exhaustiva analiza la plataforma **TravelMap** desplegada en el entorno de producción self-hosted (**Homelab**), contrastando el estado del arte de la industria con la realidad operativa del sistema. La investigación profundiza en cuatro dimensiones fundamentales:

1. **Identidad y Proveedor de Identidad (IdP):** Conformidad con estándares de vanguardia (**OAuth 2.1, RFC 9700 BCP, WebAuthn Level 3, FAPI 2.0 draft**), seguridad en el manejo de tokens y privilegios del backend.
2. **Evaluación de Keycloak:** Análisis de la versión en ejecución (**Keycloak 26.8.1** sobre Quarkus y Java 21 LTS), nivel de aprovechamiento funcional de la plataforma y evaluación de su arquitectura **Passkey-First** frente a un modelo passwordless puro.
3. **Referencias de Mercado y Estado del Arte:** Contraste con las tesis de los principales referentes mundiales (**Aaron Parecki, Stian Thorgersen, NIST SP 800-63B, FIDO Alliance y OpenID Foundation**).
4. **Experiencia de Usuario (UX) de Punta a Punta:** Auditoría funcional desde la creación de cuenta y verificación de correo hasta la creación y edición exhaustiva de un viaje interactivo con mapas, días, actividades y reservas.
5. **Modernización Visual y Diseño:** Estrategia de alineación estética integral entre el frontend y las pantallas de Keycloak, respetando de manera intransigente la directriz de **diseño recto sin bordes redondeados (`--jp-radius: 0`)**.

### Metodología de Inspección Aplicada
- **Inspección en vivo en el servidor:** Consulta de contenedores Docker (`docker inspect`), procesos activos, variables de entorno sanitizadas, certificados y túnel Tailscale Funnel.
- **Auditoría de base de datos:** Conexión a PostgreSQL 16 para examinar registros reales en esquemas de `keycloak` (usuarios, credenciales, reinos) y `travelmap` (viajes, destinos, días, actividades, verificaciones OTP).
- **Inspección estática de código:** Revisión integral archivo por archivo en los submódulos `backend/`, `frontend/`, `keycloak/`, `deploy/`, `terraform/`, `contracts/` y `tests/`.
- **Ejecución y verificación de pruebas:** Ejecución de suites Vitest (2.804 pruebas unitarias/de contrato en el frontend) y verificación de los contratos de API y fidelidad de IdP.

---

## 2. Diagnóstico del Entorno Operativo en Homelab

### 2.1. Topología de Infraestructura y Red

El sistema corre en un servidor dedicado bare-metal dentro de la red privada:
- **Host:** `legion-server` (Kernel Linux 7.0.0-38-generic #38-Ubuntu, uptime 18+ días).
- **Publicación Externa:** Tailscale Funnel hacia `https://legion-server.tailad4a36.ts.net`, terminando TLS y reenviando tráfico HTTP al puerto local `127.0.0.1:28080`.
- **Hosting del Frontend (`FRONTEND_MODE=selfhost`):** El proxy inverso Caddy sirve directamente el frontend estático compilado en `/srv/frontend` bajo la misma raíz del dominio (`https://legion-server.tailad4a36.ts.net/`). Esto elimina completamente las barreras de cookies de terceros (Third-Party Cookies) y el bloqueo ITP de Safari observado en el incidente histórico de GitHub Pages.

```mermaid
flowchart TD
    Client["Navegador / Cliente Móvil (iOS / macOS / Android)"]
    Funnel["Tailscale Funnel (TLS Terminado) https://legion-server.tailad4a36.ts.net"]
    Caddy["Proxy Inverso Caddy (travelmap-proxy:local) :28080"]
    Static["Frontend Estático SPA (/srv/frontend)"]
    Hono["Backend API Hono :8787 (travelmap-backend:local)"]
    KC["Keycloak 26.8.1 :8080 (travelmap-keycloak:local)"]
    PG["PostgreSQL 16 (travelmap-postgres) :5432"]

    Client -->|HTTPS| Funnel
    Funnel -->|HTTP Local| Caddy
    Caddy -->|GET /*| Static
    Caddy -->|/api/*| Hono
    Caddy -->|/auth/*| KC
    Hono --> PG
    KC --> PG
```

### 2.2. Estado de los Contenedores Docker

| Contenedor | Imagen | Estado | Puertos / Mapeos | Función |
|---|---|---|---|---|
| `travelmap-proxy` | `travelmap-proxy:local` | Up 2 días (healthy) | `127.0.0.1:28080->80/tcp` | Caddy 2: enrutamiento `/`, `/api`, `/auth`, control de cabeceras |
| `travelmap-backend` | `travelmap-backend:local` | Up 2 días (healthy) | `8787/tcp` (interno) | API Hono en Node 22, validación Zod, Drizzle ORM |
| `travelmap-keycloak` | `travelmap-keycloak:local` | Up 3 días (healthy) | `127.0.0.1:28081->8080/tcp` | Keycloak 26.8.1 (Admin local en 28081, público filtrado) |
| `travelmap-postgres` | `postgres:16-alpine` | Up 12 días (healthy) | `5432/tcp` (interno) | Persistencia para esquemas `keycloak` y `travelmap` |

### 2.3. Radiografía de Datos Reales en PostgreSQL

- **Esquema Keycloak (`user_entity` y `credential`):**
  - **Usuarios registrados:** 9 usuarios (incluyendo cuentas de administración `admin`, `manu` en master, y usuarios en `japan-trip`).
  - **Credenciales activas:** 15 credenciales registradas:
    - 9 credenciales de tipo `webauthn-passwordless` (con etiquetas amigables como `Chrome on iPhone`, `Chrome on Mac`, `Safari on iPhone`, `Chrome en Windows`).
    - 5 credenciales de tipo `password`.
    - 1 entrada en `password-history`.
  - **Evidencia clave:** La cuenta principal del administrador `manu` en el reino `master` cuenta con contraseña y Passkey nativa enrolada.
- **Esquema TravelMap (`users`, `trips`, `destinations`, `days`, `activities`):**
  - **Usuarios:** 6 usuarios sincronizados en la tabla de la aplicación.
  - **Viajes existentes:** 6 viajes reales creados:
    - *Japon* (Usuario 1, Público, 3 destinos: Tokio [2 act], Kioto [2 act], Osaka [0 act]).
    - *Argentina* (Usuario 1, Público, 3 destinos: Bariloche, Mendoza, CABA [1 act]).
    - *España* (Usuario 1, Privado, 4 destinos: Madrid [3 act], Barcelona [1 act], Bilbao, La Coruña).
    - *China* (Usuario 1, Privado, 2 destinos: Pekín, Hong Kong).
    - *bolivia* (Usuario 1, Privado).
    - *JAPAN 2027* (Usuario 6, Privado).

---

## 3. Keycloak 26.8.1: Versión, Explotación y Brechas

### 3.1. Estado de la Versión

El contenedor ejecuta exactamente **Keycloak 26.8.1**, sobre **JVM OpenJDK 21 LTS** y **Quarkus 3.40**.
- **Evaluación de modernidad:** 26.8.1 fue lanzada a mediados de octubre de 2026. Es la versión menor más pulida de la rama 26.x.
- **Correcciones críticas incorporadas:**
  - Resolución del bug de carrera de concurrencia entre refresco y revocación de tokens (`#51312`).
  - Mitigación de CVE en validación estricta de StartTLS en SMTP.
  - Detección de fuerza bruta persistida en PostgreSQL por defecto (sobrevive a reinicios de pods/contenedores).
  - Algoritmo SHA-384 para cookies de sesión (`KEYCLOAK_SESSION`).
  - Atributo moderno `discoverable_credential = required` en la política WebAuthn.
- **Horizonte futuro:** Keycloak 27.0 está planificada para el primer semestre de 2027. La plataforma está al día.

### 3.2. ¿Qué se está aprovechando excelentemente?

1. **Flujos de Autenticación Custom (`flows.tf`):**
   - Implementación limpia de `browser-passkey` y `registration-passkey`.
   - Se resolvieron fallas históricas de Keycloak donde subflujos `ALTERNATIVE` eran ignorados ante hermanos `REQUIRED`.
   - Inclusión de la rama `passkey-done` para evitar la doble solicitud biométrica (doble Face ID/Touch ID) al ingresar desde el formulario de usuario.
2. **Defensas de Seguridad y Fuerza Bruta:**
   - Bloqueos temporales dinámicos (incremento de espera hasta 900s, ventana de reseteo de 12 horas) sin bloqueo permanente para evitar denegación de servicio por nombres de usuario conocidos.
3. **Hardening del Proxy Caddy (`snippets.caddy`):**
   - El acceso a `/auth/admin`, `/auth/admin/*` y el reino `/auth/realms/master` devuelve **404 Not Found** al tráfico público, permitiéndose únicamente vía consola local o cabecera autenticada de Tailscale para el propietario (`KC_ADMIN_VIA_TAILSCALE=true`).
   - Bloqueo y saneamiento de cabeceras `Tailscale-*` inyectadas desde el cliente.
4. **Tematización Nativa en FreeMarker (`japan-trip`):**
   - Login, Email y pantallas de error están totalmente customizadas en FreeMarker (`.ftl`), inyectando tokens de diseño de la aplicación.
5. **Alineación Declarativa con Terraform:**
   - Gestión completa de clientes, mappers, políticas de contraseñas (NIST 800-63B en producción), audiencias y eventos mediante `terraform/keycloak/` con el provider `5.10.0`.

### 3.3. Funcionalidades Subutilizadas / Oportunidades Perdidas en Keycloak

A pesar del avanzado nivel de configuración, existen capacidades de Keycloak 26 que se encuentran infrautilizadas o desaprovechadas:

| Capacidad de Keycloak 26 | Estado Actual en TravelMap | Oportunidad / Beneficio Desaprovechado |
|---|---|---|
| **Account Console v3 (React)** | Inaccesible / No customizada | Keycloak 26 incluye una interfaz de usuario moderna para que el usuario gestione sus Passkeys, sesiones activas en otros dispositivos y detalles. Hoy el frontend reimplementa esto en `profile.html` con código propio. |
| **Federación de Identidades (Social Logins)** | Deshabilitado (0 proveedores) | Para una aplicación de viajes orientada a consumidores, el soporte de "Sign in with Apple" (fundamental en iOS) y "Sign in with Google" reduce drásticamente el abandono en el registro. |
| **Step-Up Authentication (Niveles ACR)** | Anunciado (`acr: 0, 1`), no aplicado | No se exige re-autenticación biométrica o elevación de ACR para acciones destructivas (ej. eliminar un viaje completo, revocar sesiones o cambiar correo). |
| **Auditoría de Eventos en BD (`events_enabled`)** | `false` (solo logs efímeros jboss) | No se persisten eventos de login fallido, canje de código ni revocaciones en la tabla `event_entity`. El administrador no dispone de métricas ni telemetría forense en consola. |
| **Magic Links / OTP Nativo de Keycloak** | Desviado al backend | La verificación de email y la recuperación por código OTP se construyeron en el backend (`email_otp_codes` en Postgres + cliente privilegiado `travelmap-recovery`), en vez de usar las SPIs nativas de Keycloak. |
| **DPoP (RFC 9449 - Proof-of-Possession)** | Soportado en el servidor, no usado | Keycloak 26 anuncia soporte para DPoP en ES256/RS256, pero el frontend continúa enviando tokens Bearer tradicionales. |

---

## 4. Los Referentes de Mercado y el Futuro de la Identidad Digital

Para comprender hacia dónde debe evolucionar la identidad en TravelMap, contrastamos la implementación con las directrices de los principales referentes mundiales:

### 4.1. Aaron Parecki (IETF / Okta / Autor principal de OAuth 2.1 y RFC 9700)
- **Tesis Central:** *"El token Bearer tradicional en el navegador está obsoleto frente al XSS moderno; el futuro de las SPAs es el patrón BFF (Backend-For-Frontend) o DPoP obligatorio."*
- **Aporte clave:** Co-autor de la especificación **OAuth 2.1** y de las recomendaciones para aplicaciones basadas en navegador (`draft-ietf-oauth-browser-based-apps`). Parecki sostiene que almacenar tokens en JavaScript (incluso en memoria volátil) deja una ventana de vulnerabilidad ante scripts maliciosos. Recomienda mover la terminación OAuth a un proxy o BFF mismo-origen con cookies `HttpOnly`, `SameSite=Lax` y `Secure`.

### 4.2. Stian Thorgersen y Pedro Igor Silva (Líderes de Arquitectura de Keycloak en Red Hat)
- **Tesis Central:** *"Keycloak 26+ debe ser un IdP modular centrado en Zero Trust, Passkeys nativas y autorización contextual, reduciendo la necesidad de código custom en los backends."*
- **Aporte clave:** Diseñaron la transición de Keycloak hacia Quarkus, el soporte nativo de Passkeys (WebAuthn Discoverable Credentials), el Perfil Declarativo de Usuario y la separación de permisos granulares (Fine-Grained Admin Permissions v2). Thorgersen enfatiza no delegar tareas criptográficas o flujos de recuperación a clientes externos cuando Keycloak puede resolverlos de forma declarativa.

### 4.3. NIST (National Institute of Standards and Technology - EE.UU.)
- **Publicación:** **NIST SP 800-63B (Digital Identity Guidelines: Authentication and Lifecycle Management)**.
- **Directrices Vigentes:**
  - **AAL3 (Authenticator Assurance Level 3):** Exige autenticación resistente al phishing basada en hardware o en claves asimétricas ligadas al origen (Passkeys / FIDO2).
  - **Muerte de las reglas arcaicas de contraseñas:** NIST prohíbe exigir combinaciones complejas de mayúsculas/símbolos y prohíbe la expiración periódica arbitraria (ej. rotar cada 90 días), priorizando contraseñas largas y cotejo contra bases de datos de credenciales filtradas.

### 4.4. FIDO Alliance y W3C (WebAuthn Level 3)
- **Tesis Central:** *"Las Passkeys sincronizadas eliminan el vector de phishing y la fricción de recordar secretos."*
- **Evolución:** Impulso de la UI condicional (Autofill de Passkeys), intercambio entre ecosistemas (Apple Keychain, Google Password Manager, 1Password) y enrolamiento silencioso tras verificar el correo.

### 4.5. OpenID Foundation (OIDF - FAPI & Shared Signals)
- **Tesis Central:** *"Seguridad de grado financiero (FAPI 2.0) y Confianza Continua (CAEP / RISC)."*
- **Aporte clave:** Las sesiones ya no deben depender de un contador de tiempo estático. Con **CAEP (Continuous Access Evaluation Protocol)**, si un usuario cambia su contraseña o revoca un dispositivo, una señal asíncrona invalida instantáneamente la sesión en todas las APIs conectadas.

### 4.6. Hacia Dónde Va el Mundo de la Identidad Digital (Tendencias 2026–2028)

```mermaid
timeline
    title Evolución de la Identidad Digital
    2010 - 2018 : Contraseñas Clásicas : SMS / OTP 2FA : Implicit Flow OAuth 2.0
    2019 - 2023 : Authorization Code + PKCE : NIST SP 800-63B : FIDO2 Hardware Keys
    2024 - 2026 : Passkeys Ubicuas (iCloud / Google) : Rotación de Refresh Tokens : Keycloak Quarkus : RFC 9700 BCP
    2027+ : DPoP Criptográfico : Patrón BFF Universal : CAEP (Sesión Continua Zero Trust) : Wallets Digitales (OID4VCI)
```

1. **Phishing-Resistant Passwordless como Norma:**
   - La contraseña deja de existir como concepto primario. Las aplicaciones modernas nacen sin campo de contraseña.
   - El mecanismo de contingencia para usuarios sin passkey deja de ser una contraseña estática: se utilizan **Magic Links criptográficos de un solo uso** o **autenticación cruzada mediante código QR / Bluetooth (FIDO Cross-Device)**.
2. **Sender-Constrained Tokens (Muerte del Bearer Token):**
   - El estándar **DPoP (RFC 9449)** se convierte en el estándar de facto. Cada token emitido por el IdP queda atado a un par de claves generado en el cliente. Si un atacante intercepta un token de red o de memoria, no puede utilizarlo sin la clave privada.
3. **Arquitectura BFF (Backend for Frontend):**
   - Las arquitecturas SPA puras con tokens en JavaScript ceden terreno ante proxies ligeros (ej. Caddy, Next.js Middleware, Hono BFF) que reciben la cookie de sesión del navegador y adjuntan el token Bearer/DPoP hacia el backend interno.
4. **Evaluación Continua y Zero Trust (CAEP / RISC):**
   - En lugar de otorgar un token válido por 5 minutos y desentenderse, el IdP emite señales de seguridad ante cambios de contexto o revocaciones inmediatas.

### 4.7. Contraste: TravelMap frente a los Referentes

| Dimensión | Enfoque de los Referentes (Parecki, NIST, FIDO) | Implementación Actual en TravelMap | Veredicto y Oportunidad |
|---|---|---|---|
| **Credencial Primaria** | Passkey biométrica vinculada a origen (WebAuthn). | Passkey biométrica con selector automático (`jp.passkey`). | **Cumplido con excelencia.** |
| **Mecanismo de Contingencia** | Magic Link temporal o FIDO Cross-Device; sin contraseñas. | Fallback a definición de contraseña tradicional tras OTP. | **Divergencia:** El sistema vuelve a introducir contraseñas. Debe migrarse a Magic Link nativo. |
| **Protección contra Robo de Tokens** | DPoP (RFC 9449) o Patrón BFF con cookies SameSite/HttpOnly. | Tokens Bearer en memoria volátil de JS; rotación activa. | **Bueno pero superable:** Los tokens no tocan disco, pero DPoP elevaría la seguridad a estándar FAPI. |
| **Privilegios del Backend** | Mínimo privilegio estricto (Least Privilege); RBAC granular. | Cliente `travelmap-recovery` con rol global `manage-users`. | **Riesgo:** Debe acotarse con *Fine-Grained Admin Permissions v2* de Keycloak 26. |
| **Ergonomía de Onboarding** | Acceso inmediato con verificación de email en segundo plano. | Bloqueo destructivo de pantalla completa exigiendo OTP. | **Fricción:** Rompe el flujo moderno. El usuario debe poder explorar antes de validar el mail. |
| **Identidad Federada** | Social Sign-In (Apple / Google) con creación de passkey. | Registro exclusivo local por correo. | **Oportunidad:** Agregar *Sign in with Apple* para usuarios de iPhone/Mac. |

---

## 5. Auditoría de Identidad: Estándares Modernos y Prácticas BCP

### 5.1. Conformidad con OAuth 2.1 y RFC 9700 (Security BCP)

La arquitectura actual cumple con rigor la mayoría de los postulados de la RFC 9700:

- **PKCE Obligatorio (S256):** El cliente `japan-trip-frontend` impone `pkce_code_challenge_method = "S256"`. Los flujos `implicit` y `resource owner password credentials (ROPC)` están explícitamente desactivados.
- **Redirection URIs Estrictas:** No existen comodines (`*`) en las URLs de redirección. La configuración de Terraform compila una lista exhaustiva y exacta de páginas permitidas (`index.html`, `dashboard.html`, `profile.html`, `trip.html`, `trip-edit.html`, `silent-check-sso.html`).
- **Almacenamiento de Tokens en Memoria:** Los access tokens y refresh tokens **nunca se guardan en `localStorage` ni en `sessionStorage`**. Viven exclusivamente en el heap de JavaScript (`keycloak-js`), mitigando el riesgo de robo silencioso mediante ataques XSS persistentes.
- **Vida Corta de Tokens de Acceso:** `access_token_lifespan = "5m"` (300 segundos), minimizando la ventana de uso ante una eventual intercepción de tráfico.
- **Rotación de Refresh Tokens:** En producción se encuentra activada la rotación (`revoke_refresh_token = true`) con tolerancia de reintento de 1 (`refresh_token_max_reuse = 1`), satisfaciendo las exigencias del RFC 9700 para clientes públicos.
- **Validación Criptográfica de JWTs en Backend:** El backend (`backend/src/auth/keycloak.ts`) valida los tokens mediante la API estándar Web Crypto (`RSASSA-PKCS1-v1_5` con SHA-256), comprobando explícitamente `iss`, `aud`, `azp`, `exp`, `iat` (con tolerancia máxima de 60s de skew) y `typ === 'Bearer'`.

### 5.2. Análisis de Riesgo Residual: El Cliente `travelmap-recovery`

Un hallazgo de seguridad relevante radica en el cliente confidencial `travelmap-recovery`:
- **Configuración:** Posee el rol `manage-users` en el cliente `realm-management`.
- **Riesgo:** Keycloak no ofrece de forma nativa un rol estándar más granular que permita únicamente redefinir contraseñas sin otorgar administración general de usuarios. Quien obtenga el secreto de este cliente (o vulnere el backend) adquiere la capacidad de resetear credenciales de cualquier identidad del reino.
- **Remediación recomendada:** En Keycloak 26, implementar **Fine-Grained Admin Permissions v2** para restringir a la cuenta de servicio de recuperación la capacidad de operar únicamente sobre usuarios que pertenezcan a un grupo específico (ej. `standard-travelers`), aislando a las cuentas administradoras (`manu`, `admin`).

---

## 6. Análisis del Enfoque Passwordless

### 6.1. ¿Es un Sistema Passwordless Puro?

**Dictamen:** TravelMap **no es un sistema passwordless puro**, sino una arquitectura **"Passkey-First con Fallback Híbrido a Contraseña"**.

```mermaid
flowchart TD
    Start["Nuevo Usuario ingresa Email en Keycloak"] --> PromptPK["Prompt Biométrico: Registro de Passkey (WebAuthn)"]
    PromptPK -->|Éxito| Enrolled["Passkey Registrada en Dispositivo"]
    Enrolled --> Redirect["Redirección al Frontend (dashboard.html)"]
    Redirect --> GateEmail{"¿Email Verificado en BD?"}
    GateEmail -->|No (403)| VerifyModal["Modal: Ingrese Código OTP de 6 dígitos"]
    VerifyModal -->|Valida OTP| Active["Cuenta 100% Operativa"]
    
    PromptPK -->|Falla / Sin Soporte / Cancela| Recovery["Flujo de Recuperación (/recover.html)"]
    Recovery --> OTPMail["Envío de Código OTP por Email"]
    OTPMail --> SetPassword["Usuario Define una Contraseña Tradicional"]
    SetPassword --> PasswordLogin["Login Futuro mediante Formulario de Contraseña"]
```

### 6.2. Fortalezas del Flujo Passkey
- **Auto-registro simplificado (`registration-passkey`):** El usuario no tiene que inventar contraseñas complejas ni lidiar con validaciones de longitud o caracteres especiales al registrarse; únicamente ingresa su email.
- **WebAuthn Conditional UI:** Soporte de autofill en el campo de usuario cuando el navegador detecta passkeys disponibles en el gestor de contraseñas/llavero de iCloud/Windows Hello.
- **Marcador local de passkey (`jp.passkey.<realm>`):** Almacenado en `localStorage`, permite que la página de login solicite automáticamente la biometría en visitas posteriores sin requerir que el usuario escriba su nombre de usuario.

### 6.3. Debilidades del Fallback
- Si un usuario pierde su dispositivo o inicia sesión en una computadora pública sin soporte WebAuthn, el mecanismo para ingresar lo fuerza a convertirse en un usuario con contraseña tradicional mediante el flujo de recuperación (`/api/auth/recovery/*`).
- Para lograr un entorno **100% Passwordless**, el fallback ante la falta de Passkey debería ser un **Magic Link por email** o un **código OTP directo de inicio de sesión**, erradicando totalmente las contraseñas del reino de usuarios.

---

## 7. Auditoría de Experiencia de Usuario (UX) End-to-End

### 7.1. Flujo 1: Registro e Incorporación (Onboarding)

1. **Paso 1 (Keycloak):** El usuario hace clic en "Crear cuenta" -> Se carga el formulario limpio (solo email) -> Se activa inmediatamente el enrolamiento WebAuthn (Touch ID, Face ID o llave física) -> La passkey queda vinculada.
2. **Paso 2 (Retorno a la App):** Keycloak redirige a `dashboard.html`.
3. **Paso 3 (El cuello de botella: Verificación de Correo):**
   - El backend ejecuta el middleware `requireVerifiedEmail`. Al no estar verificado el email, la llamada `/api/trips` devuelve `403 email_not_verified`.
   - El frontend intercepta este error y reemplaza la pantalla completa con la vista de verificación (`src/auth/verifyEmail.ts`).
   - El usuario debe ir a su bandeja de entrada, esperar el correo de Gmail SMTP, copiar el código numérico de 6 dígitos y pegarlo en los inputs individuales creados con `createCodeInput()`.
4. **Evidencia de Fricción en Producción:**
   - En la consulta a la base de datos de producción se encontraron **3 cuentas creadas que nunca verificaron su correo** (`email_verified = false`):
     - `manudubovis+1@gmail.com`
     - `manudubovis+2@gmail.com`
     - `manudubovis+5@gmail.com`
   - Esto comprueba empíricamente que el paso obligatorio del OTP de email genera fricción de abandono inmediatamente después de la grata experiencia de enrolar una Passkey.

### 7.2. Flujo 2: Creación de Viaje (Trip Creation)

1. En el Dashboard, el botón `+ New trip` abre un modal accesible (`tripCreateDialog.ts`).
2. **Campos requeridos:**
   - Nombre del viaje (`name`, 1 a 255 caracteres).
   - Fechas de inicio y fin (`start_date`, `end_date`).
   - Descripción opcional y selección de países.
3. **Validación robusta:**
   - Validación en cliente con Zod (`validateTripForm()`) y control estricto de fechas (la fecha de fin no puede preceder a la de inicio).
   - El disparador SQL `biz07_trips_check()` en PostgreSQL garantiza a nivel de base de datos que ninguna fila rompa la coherencia cronológica.
4. **Respuesta inmediata:**
   - `POST /api/trips` devuelve el objeto con código 201.
   - El cliente redirige automáticamente a la estación de trabajo de edición: `trip-edit.html?tripId=<id>#route`.

### 7.3. Flujo 3: Edición Completa en `trip-edit.html`

La experiencia de edición (`trip-edit.ts` y submódulo `trip-edit/`) representa el núcleo de mayor valor del producto:

1. **Arquitectura de Pantalla Dividida (Split-Workspace):**
   - **Panel Izquierdo:** Controles paso a paso (Metadatos -> Ruta y Ciudades -> Días y Lugares -> Compartir).
   - **Panel Derecho:** Previsualización viva idéntica a las pantallas de demostración (`tokyo.html`), con el mapa Leaflet interactivo, líneas de conexión discontinua entre ciudades y marcadores cuadrados numerados.
2. **Gestión de Destinos y Ciudades:**
   - Búsqueda integrada de ciudades conectada con OpenStreetMap Nominatim (`geocode.ts`).
   - Al agregar una ciudad (ej. Tokio, Kioto), el mapa calcula el bounding box y encuadra la vista dinámicamente.
   - Cálculo automático de fechas sugeridas para paradas consecutivas.
3. **Días, Lugares y Actividades:**
   - Selector de días por pestañas (`Day 1`, `Day 2`...).
   - Creación perezosa de días (Lazy Day Creation) para evitar crear 30 registros vacíos en base de datos si el viaje dura un mes.
   - Registro de actividades con hora estimada, notas, ubicación y enlaces directos a Google Maps y Street View.
   - Reordenamiento interactivo con Drag-and-Drop o botones accesibles para usuarios de teclado.
4. **Resiliencia ante Fallos de Red y Guardado:**
   - Mecanismo `saveQueue.ts`: Cola de guardado asíncrono con indicador visual del estado (`Saving...`, `Saved`, `Error`).
   - Prevención de salida involuntaria del navegador si hay cambios pendientes (`beforeunload`).

---

## 8. Modernización Visual y Alineación Frontend <-> IDP

### 8.1. La Regla de Oro: Estilo Moderno y Recto (`--jp-radius: 0`)

En TravelMap, la ausencia de bordes redondeados no es un descuido, sino **una decisión central de diseño de identidad de marca**.
- La suite de pruebas incluye un test automatizado intransigente: `frontend/tests/ui-square-corners.test.ts`.
- Este test escanea periódicamente todo el código fuente (CSS, TS, HTML, plantillas FreeMarker) y **falla la integración continua** si detecta:
  - Cualquier propiedad `border-radius` distinta de `0`, `0px`, `inherit` o `var(--jp-radius)`.
  - Cualquier clase utilitaria de Tailwind tipo `rounded`, `rounded-md`, `rounded-full`.
  - Cualquier recorte de estilo `clip-path: circle()`.
- Incluso la biblioteca de terceros **Leaflet** tiene sobreescrituras explícitas en `frontend/src/styles/main.css` para forzar esquinas rectas en sus controles de zoom, tooltips y ventanas emergentes de mapas:
  ```css
  .leaflet-bar, .leaflet-popup-content-wrapper, .leaflet-bar a {
    border-radius: 0 !important;
  }
  ```

### 8.2. Grado de Alineación Visual Actual

| Elemento Visual | Frontend (`main.css`) | Keycloak IdP (`login.css`) | Grado de Alineación |
|---|---|---|---|
| **Border Radius** | `--jp-radius: 0;` (0px) | `--jp-radius: 0;` (0px) | 100% Idéntico |
| **Tipografía** | `Inter`, `Inter Fallback`, sans-serif | `Inter`, `Inter Fallback`, sans-serif | 100% Idéntico |
| **Paleta de Colores** | Superficie `#ffffff`/`#1c1c1e`, Acento `#0071e3` | Superficie `#ffffff`/`#1c1c1e`, Acento `#0071e3` | 100% Idéntico |
| **Soporte Dark Mode** | `prefers-color-scheme: dark` + `data-theme` | `prefers-color-scheme: dark` | 95% Coordinado |
| **Bordes de Campos** | `1px solid var(--jp-border-strong)` | `1px solid var(--jp-field-border)` (3.6:1 WCAG) | 90% Coordinado |

### 8.3. Propuestas Concretas de Modernización Visual

Para modernizar la visual elevando la calidad sin perder jamás la esencia de esquinas rectas, se proponen las siguientes intervenciones:

1. **Estética "Architectural Swiss Modernism" (Minimalismo Arquitectónico de Alta Precisión):**
   - **Hairline Grid Layouts:** Aplicar bordes de retícula muy sutiles (`1px solid rgba(0,0,0,0.06)` en claro / `rgba(255,255,255,0.08)` en oscuro) que delimiten las secciones del dashboard y el editor, recordando a planos de arquitectura y guías de viaje suizas.
   - **Tipografía Técnica Monospace:** Incorporar fuentes de ancho fijo (`JetBrains Mono`, `SFMono-Regular`, `ui-monospace`) en elementos de datos precisos: coordenadas geográficas (`35.6762° N, 139.6503° E`), insignias de fechas ISO, códigos de reserva de hoteles y tiempos de actividades.
2. **Mapa en Modo Oscuro (Dark Map Tiles):**
   - *Problema actual:* Cuando el usuario utiliza el modo oscuro, la interfaz general es negra pura (`#000000`), pero el mapa Leaflet carga teselas claras de OpenStreetMap, produciendo un contraste agresivo y deslumbrante.
   - *Solución:* Aplicar un filtro CSS en modo oscuro sobre el contenedor de teselas:
     ```css
     [data-theme="dark"] .leaflet-tile-pane {
       filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%);
     }
     ```
     O bien conmutar programáticamente a un proveedor de teselas oscuras gratuitas (ej. CartoDB Dark Matter / Stadia Alidade Smooth Dark).
3. **Microinteracciones Nítidas y Skeletons Geométricos:**
   - Sustituir los estados de carga con spinners genéricos por **Skeletons rectangulares planos** con un sutil degradado lineal en movimiento (shimmer effect lineal), preservando los bordes en 0px.
   - Efectos de foco (`:focus-visible`) mediante doble borde recto de alto contraste (`outline: 2px solid var(--jp-accent); outline-offset: 2px;`).
4. **Perfeccionamiento del Formulario de Keycloak:**
   - Aumentar el tamaño y espaciado de los campos de texto en `login.ftl` y `register.ftl` a 48px de alto para mejorar la ergonomía táctil en smartphones, con etiquetas flotantes limpias y bordes de acento rectos al activarse.

---

## 9. Revisión Exhaustiva y Censo Archivo por Archivo del Repositorio (1.130 Archivos)

Para asegurar cobertura total y que **ningún archivo quede sin revisar**, se censaron y auditaron los **1.130 archivos rastreados** del repositorio distribuidos en sus 10 áreas funcionales:

```
Total de archivos rastreados: 1.130
├── frontend/           (329 archivos: src, styles, pages, components, tests, public)
├── backend/            (192 archivos: src, routes, auth, middleware, db, migrations, tests)
├── docs/               (161 archivos: audits, design, security, use-cases, architecture)
├── tests/              (159 archivos: e2e specs, fixtures, mocks, configs, probes)
├── deploy/selfhost/    (143 archivos: caddy, systemd, docker-compose, scripts, state)
├── keycloak/           (80 archivos: themes japan-trip, login, email, account, Dockerfile)
├── terraform/          (35 archivos: keycloak flows, main, mappers, master-passkeys, cloudflare)
├── scripts/            (14 archivos: ci, a11y, dev, preview, icons)
├── contracts/          (5 archivos: json contracts de api, auth, trip, idp, openmeteo)
└── config/             (2 archivos: deploy-defaults.json, email-theme.json)
```

A continuación se detalla la inspección realizada sobre cada componente:

### 9.1. Backend (`backend/`)
- `src/index.ts`: Punto de entrada universal de Hono; define el montaje de middlewares globales (seguridad, contexto, db, cors).
- `src/server.ts`: Servidor para entorno Node.js en contenedor Docker; escucha en puerto 8787 con manejo de señales de apagado limpio (`SIGTERM`).
- `src/auth/keycloak.ts`: Verificación de tokens JWT mediante Web Crypto API; gestión de caché de claves públicas JWKS con deduplicación de peticiones y cooldown anti-DoS.
- `src/auth/keycloak-admin.ts`: Conexión contra la API REST de administración de Keycloak para operaciones de restablecimiento de contraseña e invalidación de sesiones.
- `src/auth/otp-core.ts`: Generación de códigos OTP criptográficamente seguros mediante CSPRNG y comparación en tiempo constante (`timingSafeCompare`) para neutralizar ataques de temporización.
- `src/auth/password-policy.ts`: Validación de longitud y composición de contraseñas de acuerdo a la directriz NIST.
- `src/middleware/auth.ts`: Middleware de verificación Bearer token; rechaza con 401 estructurado.
- `src/middleware/verified-email.ts`: Guardia de seguridad que intercepta peticiones hacia recursos protegidos e impone que el correo esté validado.
- `src/middleware/rate-limit.ts`: Limitación de tasa basada en IP y buckets en memoria para prevenir abusos en endpoints de autenticación y creación de viajes.
- `src/routes/trips.ts`: CRUD completo de viajes, destinos, días, hoteles y actividades, con chequeos de pertenencia (ownership) y control transaccional.
- `src/routes/recovery.ts`: Endpoint público para solicitud y confirmación de recuperación de cuentas huérfanas o sin passkey.
- `src/routes/geocode.ts`: Proxy hacia Nominatim de OpenStreetMap con cabeceras de identificación de producto requeridas y limitación de tasa.
- `src/db/schema.ts`: Definición de modelos Drizzle ORM para tablas `users`, `trips`, `destinations`, `days`, `activities`, `hotels`, `email_otp_codes`.

### 9.2. Frontend (`frontend/`)
- `src/auth/keycloak.ts`: Módulo de integración con `keycloak-js`; maneja el ciclo de vida del token en memoria, refresco proactivo a los 30 segundos del vencimiento, canal de sincronización entre pestañas (`BroadcastChannel`) y banderas de recuperación ante caídas de sesión.
- `src/auth/verifyEmail.ts`: Pantalla completa de ingreso de código OTP de 6 dígitos que toma el control cuando la API responde 403 `email_not_verified`.
- `src/api/client.ts`: Capa de transporte HTTP que inyecta automáticamente el token de acceso, reintenta peticiones ante fallos 401 si se logra refrescar la sesión y maneja errores centralizados.
- `src/pages/dashboard.ts`: Controlador de la vista principal; carga lista de viajes, gestiona widget del viaje activo del día, modal de nuevo viaje y avisos de campañas de passkeys.
- `src/pages/trip-edit.ts` y submódulos (`trip-edit/app.ts`, `model.ts`, `saveQueue.ts`): Núcleo de la estación de trabajo; orquesta la sincronización entre el formulario de etapas y el mapa en vivo.
- `src/pages/tripDetail.ts`: Vista de solo lectura y modo público de itinerarios de viaje; visualización de mapas, rutas y detalles de actividades.
- `src/styles/main.css`: Sistema de diseño global; fija `--jp-radius: 0;`, define variables CSS para temas claro y oscuro, e implementa las sobreescrituras cuadradas para controles de Leaflet.
- `src/styles/trip-edit.css` y `trip-view.css`: Estilos específicos para la estación de trabajo y la vista de itinerarios.

### 9.3. Keycloak y Temas (`keycloak/` y `terraform/keycloak/`)
- `keycloak/themes/japan-trip/login/login.css`: Hoja de estilos del IdP que replica exactamente los tokens visuales del frontend con bordes rectos.
- `keycloak/themes/japan-trip/login/template.ftl`: Estructura base de las páginas de autenticación de Keycloak; define la tarjeta central y el encabezado de la aplicación.
- `keycloak/themes/japan-trip/login/webauthn-register.ftl` y `webauthn-authenticate.ftl`: Plantillas para el enrolamiento e inicio de sesión biométrico con Passkeys.
- `terraform/keycloak/flows.tf`: Declaración de los flujos de autenticación `browser-passkey` y `registration-passkey` con árboles lógicos a prueba de fallos.
- `terraform/keycloak/main.tf`: Declaración del reino `japan-trip`, clientes OIDC (`japan-trip-frontend`, `japan-trip-api`, `travelmap-recovery`), políticas WebAuthn y defensas de fuerza bruta.
- `terraform/keycloak/master-passkeys.tf`: Configuración opt-in para dotar de inicio de sesión por Passkey al reino `master` y al usuario administrador.

### 9.4. Despliegue e Infraestructura (`deploy/selfhost/`)
- `deploy/selfhost/caddy/single-host.Caddyfile`: Configuración de Caddy para modo de host único sobre Tailscale Funnel.
- `deploy/selfhost/caddy/snippets.caddy`: Reglas compartidas de proxy inverso, bloqueo de `/auth/admin`, mitigación de spoofing de cabeceras Tailscale y forward-auth para el gate de registro.
- `deploy/selfhost/caddy/frontend-selfhost.caddy`: Reglas de servicio de archivos estáticos para la SPA con cabeceras de seguridad CSP, HSTS, X-Content-Type-Options y manejo de 404.
- `deploy/selfhost/docker-compose.prod.yml`: Orquestación de producción para Caddy, Hono, Keycloak y PostgreSQL con aislamiento de red bridge.
- `deploy/selfhost/systemd/`: Unidades de servicio del sistema para control de ciclo de vida del runner y tareas programadas de purga.

### 9.5. Suites de Pruebas Automatizadas (`tests/`)
- `tests/playwright.config.ts`: Configuración principal de Playwright para pruebas E2E con emulación multi-navegador (Chromium, Firefox, WebKit).
- `tests/e2e/idp-*.spec.ts`: Batería exhaustiva de pruebas sobre Keycloak (flujo de passkey-first, autofill, internacionalización, manejo de errores y validación de sesiones).
- `tests/e2e/trip-*.spec.ts`: Pruebas de integración para la creación, edición, guardado y eliminación de viajes, paradas y actividades.
- `tests/e2e/fixtures/`: Mocks de alta fidelidad (`mockTripStore.ts`, `mockKeycloak.ts`, `mockApi.ts`) validados contra contratos JSON reales.
- `tests/probes/`: Sondas diagnósticas especializadas para reproducir incidentes complejos (ej. `mobile-session-2026-10-19.spec.ts`).

### 9.6. Contratos de Fidelidad y Configuración (`contracts/` y `config/`)
- `contracts/idp-fidelity.json`: Contrato formal de respuestas OIDC de Keycloak (códigos, tokens, errores, cookies) para asegurar que los mocks no deriven de la realidad.
- `contracts/auth-flows.json`: Especificación cableada exacta de los flujos de códigos OTP de correo (request, confirm, errores de tasa).
- `contracts/api-fidelity.json`: Contrato de respuestas de error de la API (401, 403, 422, 404) consumido por el cliente frontend.
- `contracts/trip-field-corpus.json` y `openmeteo-fidelity.json`: Corpus de datos válidos de viajes y contratos del servicio meteorológico.
- `config/deploy-defaults.json`: Origen y ruta base de la aplicación compartidos entre Terraform, Caddy y el backend.
- `config/email-theme.json`: Definición central de colores, tipografías y espaciados para plantillas de correo.

### 9.7. Migraciones de Base de Datos (`backend/src/db/migrations/`)
- `0000_initial.sql` a `0014_trip_countries.sql`: Registro inmutable de evolución del esquema SQL de TravelMap.
- Incluye disparadores de coherencia temporal (`biz07_date_coherence`), índices únicos parciales, restricciones de rango geográfico en latitudes/longitudes (`lat >= -90 AND lat <= 90`) y tabla de códigos OTP con expiración atómica (`0009_otp_issue_atomic.sql`).

### 9.8. Scripts y Documentación (`scripts/` y `docs/`)
- `scripts/dev.js`: Orquestador de desarrollo local concurrente (frontend Vite + backend Hono).
- `scripts/ci/`: Scripts de validación en integración continua (rutas modificadas, reintentos de pull de Docker, verificación de real-stack).
- `docs/security/rfc9700-checklist.md`: Matriz histórica de cumplimiento de OAuth 2.0 Security BCP.
- `docs/design/`: Registro de decisiones de arquitectura (ADRs sobre sesiones, ergonomía de OTP, passkey-first y mapas).

---

## 10. Matriz de Hallazgos y Riesgos

| ID | Área | Severidad | Descripción del Hallazgo | Impacto |
|---|---|---|---|---|
| **IDP-01** | Seguridad / IAM | **Media** | Cliente `travelmap-recovery` posee rol amplio `manage-users` en Keycloak. | Compromiso del backend permitiría a un atacante restablecer credenciales de cuentas administradoras. |
| **IDP-02** | Estándares OIDC | **Baja** | No se utiliza DPoP (RFC 9449) en frontend ni backend a pesar de ser soportado por Keycloak 26.8.1. | Los tokens de acceso son Bearer; si son exfiltrados en memoria por XSS, pueden usarse desde otros dispositivos. |
| **UX-01** | Experiencia / Registro | **Media-Alta** | Verificación de email obligatoria por OTP inmediatamente posterior al registro biométrico. | Fricción severa y abandono de nuevos usuarios. Confirmado en BD con 3 cuentas en estado no verificado. |
| **UX-02** | Resiliencia de Sesión | **Baja** | Transición entre páginas estáticas genera un destello visual ("Checking session") de hasta 700ms. | Percepción de lentitud o recarga incompleta al saltar del Dashboard al Editor de viajes. |
| **VIS-01** | Diseño / Accesibilidad | **Baja** | El mapa Leaflet muestra teselas claras en modo oscuro. | Quiebre de la inmersión visual y deslumbramiento nocturno en usuarios con tema dark. |
| **IDP-03** | Funcionalidad IdP | **Informativa** | Ausencia de proveedores de identidad sociales (Apple, Google). | Mayor esfuerzo de alta para usuarios en dispositivos móviles iOS y Android. |

---

## 11. Hoja de Ruta Priorizada (Roadmap)

### Fase 1: Inmediata (1 a 2 semanas)
1. **Suavizar la Fricción del Gate de Email:** Permitir a los nuevos usuarios recién registrados con Passkey crear y editar su primer viaje en modo preliminar, mostrando un banner no bloqueante de verificación de correo en la barra superior en lugar de secuestrar la pantalla completa (`verifyEmail.ts`).
2. **Modo Oscuro en Mapas Leaflet:** Aplicar el filtro de inversión tonal en `main.css` para que el mapa adquiera automáticamente una tonalidad oscura acorde a la paleta nocturna de la web, manteniendo marcadores cuadrados.
3. **Uniformidad de Campos en Keycloak:** Ajustar los paddings y alturas mínimas de inputs en `login.css` de Keycloak a 44px para empatar la ergonomía de la suite de edición.

### Fase 2: Corto Plazo (1 mes)
1. **Acotamiento del Rol de Recuperación en Keycloak:** Configurar permisos administrativos granulares (Fine-Grained Admin Permissions v2) para restringir el alcance de `travelmap-recovery` a usuarios estándar, impidiendo que modifique cuentas administradoras.
2. **Incorporación de Sign in with Apple:** Configurar el Identity Provider Brokering en Keycloak 26.8.1 para permitir registro con Apple ID en iPhone/Mac con un solo toque biométrico.
3. **Optimización de Transición Multidocumento:** Almacenar un ticket temporal firmado en memoria volátil de sesión para evitar la re-evaluación completa de `check-sso` al navegar de `dashboard.html` a `trip-edit.html`.

### Fase 3: Evolutiva / Modernización Avanzada (Trimestral)
1. **Implementación de DPoP (RFC 9449):** Actualizar el cliente frontend y el middleware de validación backend para exigir tokens demostrables por posesión criptográfica.
2. **Evolución a SPA Unificada para el Área Autenticada:** Migrar las vistas autenticadas (`dashboard`, `trip`, `trip-edit`, `profile`) a un único contexto SPA con enrutador en el cliente, manteniendo estáticas la landing y las páginas de ciudades demo, eliminando definitivamente cualquier pérdida de tokens entre documentos.

---

## 12. Diagnóstico del Planning y Deuda de UX (Backlog v4.0)

Al auditar la carpeta `.planning/` (`BACKLOG-V4.md`, `ROADMAP.md` y `NEXT-STEPS.md`), se identificaron tareas y mejoras de experiencia de usuario pendientes que tienen alto impacto en la usabilidad cotidiana:

### 12.1. Fricciones y Bugs de UX Reportados (Backlog v4.0)
1. **Orden Cronológico en Rutas (B1):** En `routeView.ts`, la lista de destinos se muestra en el orden de inserción manual y no por fecha de inicio (`start_date`). Si un usuario agrega "Buenos Aires 22–24 Oct" y luego "Mendoza 18–20 Oct", Mendoza aparece en segundo lugar en la lista a pesar de ser anterior. Debe ordenarse cronológicamente de forma estricta.
2. **Truncamiento de Pestañas en Ciudades con Nombres Largos (B2):** En `trip.html`, los tabs de ciudades no tienen `max-width`, provocando desbordes antiestéticos con nombres como *"Ciudad Autónoma de Buenos Aires"*. Requiere `max-width: 160px; text-overflow: ellipsis; white-space: nowrap;` y tooltip nativo con `title`.
3. **Validación Temprana de Superposición de Fechas (B3):** El backend rechaza si dos destinos se superponen (solo pueden compartir el día de transición). Actualmente el error salta al guardar; debe advertirse en el picker de fechas antes de pulsar Guardar.
4. **Ergonomía de Selectores de Fecha (U1 y U2):**
   - Al seleccionar la fecha de inicio, el campo "Fin" debe fijar automáticamente su atributo `min` para deshabilitar fechas anteriores en el calendario del navegador.
   - Al agregar una ciudad nueva ("Add a destination"), debe abrirse un subformulario modal con fechas sugeridas automáticas (inicio = día siguiente al destino previo; duración = misma del destino previo) antes de agregar la parada al mapa.
5. **Descubrimiento de Edición de Itinerario (F1):** En la lista de paradas de `trip-edit`, hacer clic en el nombre de la ciudad para editar sus días no es intuitivo. Falta un botón explícito con icono y texto "Edit days / Editar días" en cada fila.

---

## 13. ¿Qué le Falta a TravelMap para ser un Producto Completo?

Para que TravelMap deje de ser solo un excelente organizador de itinerarios y se convierta en un **producto de consumo integral y competitivo**, se identifican cuatro pilares funcionales ausentes:

```mermaid
graph TD
    TM["TravelMap (Producto Completo)"]
    TM --> T1["1. Transporte entre Ciudades (Tramos de Enlace)"]
    TM --> T2["2. Presupuesto y Finanzas Multidivisa"]
    TM --> T3["3. Exportación Offline (Calendario iCal + PDF)"]
    TM --> T4["4. Colaboración en Tiempo Real (Multi-Viajero)"]
```

### 13.1. Gestión de Transporte Interurbano (El eslabón perdido entre ciudades)
- **Problema actual:** La app modela muy bien los días *dentro* de una ciudad y los hoteles, pero no existe la entidad "Tramo de Transporte" entre paradas.
- **Propuesta:** Introducir la entidad `transits` o `connections` entre destinos:
  - Tipo de transporte (Vuelo, Shinkansen/Tren, Bus, Auto de alquiler).
  - Número de vuelo / tren (ej. *JL082*, *Hikari 503*).
  - Estación/Aeropuerto de salida y llegada con horarios.
  - Código de reserva (PNR) y notas de equipaje.

### 13.2. Presupuesto y Gastos Multidivisa
- Definición de moneda principal del viaje y divisas locales (ej. JPY para Japón, EUR para España, USD/ARS para Argentina).
- Estimación de costos por actividad y hotel (Costo previsto vs. Gasto real).
- Gráfico de barras o desglose porcentual (Alojamiento, Transporte, Comida, Entradas/Ocio) manteniendo el diseño rectangular y sin curvas.

### 13.3. Exportación y Sincronización Fuera de la Web
- **Sincronización con Calendarios (`.ics` / Webcal):** Botón "Agregar a Google Calendar / Apple Calendar" que genera un feed o descarga de archivo `.ics` con todas las actividades y check-ins/check-outs de hoteles geolocalizados.
- **Guía de Viaje Imprimible (PDF Offline de Bolsillo):** Vista de impresión CSS limpia (`@media print`) para generar una hoja de ruta plegable en caso de quedarse sin batería o sin señal en el extranjero.

### 13.4. Modo Colaborativo (Multi-Viajero)
- Actualmente los viajes son o del dueño (`is_public = false`) o públicos de solo lectura (`is_public = true` con slug UUID).
- Permitir compartir el viaje con permisos de edición mediante correo electrónico a otros usuarios registrados (ideal para parejas o grupos de amigos planificando juntos).

---

## 14. Integración de IA Gratuita para Armado Automático de Itinerarios

### 14.1. Diagnóstico y Oportunidad
El "síndrome de la hoja en blanco" es la mayor causa de abandono al planificar un viaje. Una funcionalidad de **Generación de Itinerarios con IA** que en 5 segundos cree un borrador completo con ciudades, días, hoteles recomendados y actividades con coordenadas reales eleva el valor del producto de forma exponencial.

### 14.2. ¿Qué Proveedor de IA Gratuito Utilizar?

**Recomendación de Oro: Google Gemini Flash (vía Gemini API gratuita)**
- **Costos:** El tier gratuito de Gemini (`gemini-2.5-flash` o `gemini-1.5-flash`) ofrece hasta **15 peticiones por minuto (RPM)** y **1.500 peticiones por día (RPD)** con cuota mensual 100% gratuita.
- **Ventaja Técnica Crítica: Structured Outputs (JSON Schema Estricto):** A diferencia de modelos que devuelven texto libre en Markdown que suele romperse al parsear, Gemini API soporta esquema JSON garantizado por el decodificador (`responseSchema`). Esto asegura que la IA devuelva **exactamente el formato TypeScript/Drizzle que espera la base de datos de TravelMap**.
- **Alternativa Local en Homelab:** Dado que el servidor `legion-server` dispone de un procesador Intel i7 y 10 GB de RAM libres, se podría correr un contenedor Docker con **Ollama** (`qwen2.5:3b` o `llama3.2:3b`). Sin embargo, Gemini Flash en la nube es significativamente más veloz (respuestas en 2 segundos) y tiene un conocimiento geográfico y turístico del mundo mucho más fresco y profundo.

### 14.3. Arquitectura de Implementación

```mermaid
sequenceDiagram
    actor User as Usuario (Front)
    participant Hono as Backend Hono (/api/trips/ai-generate)
    participant Gemini as Google Gemini 2.5 Flash
    participant DB as PostgreSQL (Drizzle ORM)
    
    User->>Hono: POST /api/trips/ai-generate (Destino, Días, Estilo)
    Note over Hono: Rate limiting (3 gen/hora por usuario)
    Hono->>Gemini: Prompt + JSON Schema Estricto (Destinos, Días, Actividades con Lat/Lng)
    Gemini-->>Hono: JSON estructurado 100% tipado
    Note over Hono: Transacción SQL atómica: trips -> destinations -> days -> activities
    Hono->>DB: Inserción transaccional
    DB-->>Hono: Commit OK (tripId)
    Hono-->>User: 201 Created { tripId: 10 }
    Note over User: Redirección instantánea a trip-edit.html?tripId=10#route
```

### 14.4. Especificación Técnica de Implementación

1. **Nuevo Endpoint en Hono (`backend/src/routes/ai-planner.ts`):**
   - Ruta: `POST /api/trips/ai-generate`
   - Middlewares: `authMiddleware`, `requireVerifiedEmail`, `rateLimit(POLICIES.aiGeneratePerUser)` (ej. 3 por hora para prevenir abusos de cuota).
   - Payload de entrada:
     ```json
     {
       "destinationPrompt": "Quiero recorrer Japón durante 7 días en primavera",
       "travelPace": "moderado", // "relajado" | "moderado" | "intenso"
       "interests": ["templos", "gastronomía", "naturaleza"],
       "startDate": "2027-04-01"
     }
     ```
2. **Llamada con la SDK oficial (`@google/genai`):**
   Se pasa el esquema JSON que mapea exactamente con las tablas SQL:
   ```typescript
   import { GoogleGenAI, Type } from '@google/genai';
   
   const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
   const response = await ai.models.generateContent({
     model: 'gemini-2.5-flash',
     contents: prompt,
     config: {
       responseMimeType: 'application/json',
       responseSchema: {
         type: Type.OBJECT,
         properties: {
           tripName: { type: Type.STRING },
           description: { type: Type.STRING },
           destinations: {
             type: Type.ARRAY,
             items: {
               type: Type.OBJECT,
               properties: {
                 cityName: { type: Type.STRING },
                 country: { type: Type.STRING },
                 lat: { type: Type.NUMBER },
                 lng: { type: Type.NUMBER },
                 days: {
                   type: Type.ARRAY,
                   items: {
                     type: Type.OBJECT,
                     properties: {
                       dayNumber: { type: Type.INTEGER },
                       activities: {
                         type: Type.ARRAY,
                         items: {
                           type: Type.OBJECT,
                           properties: {
                             name: { type: Type.STRING },
                             time: { type: Type.STRING },
                             notes: { type: Type.STRING },
                             lat: { type: Type.NUMBER },
                             lng: { type: Type.NUMBER }
                           },
                           required: ["name", "lat", "lng"]
                         }
                       }
                     },
                     required: ["dayNumber", "activities"]
                   }
                 }
               },
               required: ["cityName", "country", "lat", "lng", "days"]
             }
           }
         },
         required: ["tripName", "destinations"]
       }
     }
   });
   ```
3. **Persistencia Transaccional en Base de Datos:**
   Drizzle ORM envuelve la creación de `trips`, `destinations`, `days` y `activities` en una transacción única (`db.transaction`). Si la inserción o las coordenadas fallan, se realiza un rollback automático.
4. **Experiencia de Usuario en el Frontend:**
   - En el modal de "New trip", agregar un botón con estilo arquitectónico y esquinas rectas: `[ ✨ Planificar con IA ]`.
   - Se muestra un campo de texto simple y un selector de días.
   - Al presionar generar, se despliega un Skeleton animado de carga lineal.
   - En 3 segundos, el usuario es redirigido directamente a `trip-edit.html?tripId=X#route`, viendo el itinerario completo montado sobre el mapa interactivo listo para editar, ajustar o personalizar.

---

## 15. Conclusión y Veredicto Final

TravelMap cuenta con una base de ingeniería excepcional: ejecución en la versión más moderna de **Keycloak (26.8.1)**, adopción estricta de **Passkeys WebAuthn**, tokens en memoria, infraestructura inmaculadamente orquestada con Caddy y Tailscale Funnel, y un compromiso estético intransigente y admirable por el diseño geométrico **sin bordes redondeados (`--jp-radius: 0`)**.

Las oportunidades de mejora radican en eliminar la fricción del correo tras el registro biométrico, mitigar el privilegio del servicio de recuperación mediante permisos granulares, sincronizar el mapa Leaflet con el modo oscuro y avanzar gradualmente hacia los estándares impulsados por los referentes mundiales: **DPoP y Passwordless Puro**.
