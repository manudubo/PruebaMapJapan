# Visión Estratégica: Referentes del Mercado y el Futuro de la Identidad Digital en TravelMap

**Fecha:** 26 de octubre de 2026  
**Autor:** Agente Senior de Seguridad, Arquitectura e Identidad (Antigravity AI)  
**Marco Teórico y Práctico:** OAuth 2.1, RFC 9700 (BCP), FIDO Alliance, NIST SP 800-63B, OpenID Foundation (OIDF).  
**Contexto:** Complemento estratégico al informe `2026-10-26-AUDITORIA-INTEGRAL-IDP-UX-MODERNIZACION.md`.

---

## 1. Los Principales Referentes de la Industria y sus Posturas

Para comprender hacia dónde debe evolucionar la identidad en TravelMap, debemos contrastar nuestra implementación con las directrices de los principales referentes mundiales:

### 1.1. Aaron Parecki (IETF / Okta / Autor principal de OAuth 2.1 y RFC 9700)
- **Tesis Central:** *"El token Bearer tradicional en el navegador está obsoleto frente al XSS moderno; el futuro de las SPAs es el patrón BFF (Backend-For-Frontend) o DPoP obligatorio."*
- **Aporte clave:** Co-autor de la especificación **OAuth 2.1** y de las recomendaciones para aplicaciones basadas en navegador (`draft-ietf-oauth-browser-based-apps`). Parecki sostiene que almacenar tokens en JavaScript (incluso en memoria volátil) deja una ventana de vulnerabilidad ante scripts maliciosos. Recomienda mover la terminación OAuth a un proxy o BFF mismo-origen con cookies `HttpOnly`, `SameSite=Lax` y `Secure`.

### 1.2. Stian Thorgersen y Pedro Igor Silva (Líderes de Arquitectura de Keycloak en Red Hat)
- **Tesis Central:** *"Keycloak 26+ debe ser un IdP modular centrado en Zero Trust, Passkeys nativas y autorización contextual, reduciendo la necesidad de código custom en los backends."*
- **Aporte clave:** Diseñaron la transición de Keycloak hacia Quarkus, el soporte nativo de Passkeys (WebAuthn Discoverable Credentials), el Perfil Declarativo de Usuario y la separación de permisos granulares (Fine-Grained Admin Permissions v2). Thorgersen enfatiza no delegar tareas criptográficas o flujos de recuperación a clientes externos cuando Keycloak puede resolverlos de forma declarativa.

### 1.3. NIST (National Institute of Standards and Technology - EE.UU.)
- **Publicación:** **NIST SP 800-63B (Digital Identity Guidelines: Authentication and Lifecycle Management)**.
- **Directrices Vigentes:**
  - **AAL3 (Authenticator Assurance Level 3):** Exige autenticación resistente al phishing basada en hardware o en claves asimétricas ligadas al origen (Passkeys / FIDO2).
  - **Muerte de las reglas arcaicas de contraseñas:** NIST prohíbe exigir combinaciones complejas de mayúsculas/símbolos y prohíbe la expiración periódica arbitraria (ej. rotar cada 90 días), priorizando contraseñas largas y cotejo contra bases de datos de credenciales filtradas.

### 1.4. FIDO Alliance y W3C (WebAuthn Level 3)
- **Tesis Central:** *"Las Passkeys sincronizadas eliminan el vector de phishing y la fricción de recordar secretos."*
- **Evolución:** Impulso de la UI condicional (Autofill de Passkeys), intercambio entre ecosistemas (Apple Keychain, Google Password Manager, 1Password) y enrolamiento silencioso tras verificar el correo.

### 1.5. OpenID Foundation (OIDF - FAPI & Shared Signals)
- **Tesis Central:** *"Seguridad de grado financiero (FAPI 2.0) y Confianza Continua (CAEP / RISC)."*
- **Aporte clave:** Las sesiones ya no deben depender de un contador de tiempo estático. Con **CAEP (Continuous Access Evaluation Protocol)**, si un usuario cambia su contraseña o revoca un dispositivo, una señal asíncrona invalida instantáneamente la sesión en todas las APIs conectadas.

---

## 2. Hacia Dónde Va el Mundo de la Identidad Digital (Tendencias 2026–2028)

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

---

## 3. Contraste: TravelMap frente a los Referentes

| Dimensión | Enfoque de los Referentes (Parecki, NIST, FIDO) | Implementación Actual en TravelMap | Veredicto y Oportunidad |
|---|---|---|---|
| **Credencial Primaria** | Passkey biométrica vinculada a origen (WebAuthn). | Passkey biométrica con selector automático (`jp.passkey`). | **Cumplido con excelencia.** |
| **Mecanismo de Contingencia** | Magic Link temporal o FIDO Cross-Device; sin contraseñas. | Fallback a definición de contraseña tradicional tras OTP. | **Divergencia:** El sistema vuelve a introducir contraseñas. Debe migrarse a Magic Link nativo. |
| **Protección contra Robo de Tokens** | DPoP (RFC 9449) o Patrón BFF con cookies SameSite/HttpOnly. | Tokens Bearer en memoria volátil de JS; rotación activa. | **Bueno pero superable:** Los tokens no tocan disco, pero DPoP elevaría la seguridad a estándar FAPI. |
| **Privilegios del Backend** | Mínimo privilegio estricto (Least Privilege); RBAC granular. | Cliente `travelmap-recovery` con rol global `manage-users`. | **Riesgo:** Debe acotarse con *Fine-Grained Admin Permissions v2* de Keycloak 26. |
| **Ergonomía de Onboarding** | Acceso inmediato con verificación de email en segundo plano. | Bloqueo destructivo de pantalla completa exigiendo OTP. | **Fricción:** Rompe el flujo moderno. El usuario debe poder explorar antes de validar el mail. |
| **Identidad Federada** | Social Sign-In (Apple / Google) con creación de passkey. | Registro exclusivo local por correo. | **Oportunidad:** Agregar *Sign in with Apple* para usuarios de iPhone/Mac. |

---

## 4. Hoja de Ruta de Evolución Arquitectónica Inspirada en los Referentes

1. **Corto Plazo: Erradicación Definitiva de Contraseñas (Passwordless Puro)**
   - Reemplazar el endpoint de `/api/auth/recovery/*` (que hoy obliga a setear contraseña) por un flujo de inicio de sesión directo mediante enlace mágico (Magic Link) o código numérico temporal enviado por email que autentica la sesión e invita a enrolar una nueva Passkey.
   - Desactivar completamente la ejecución `auth-password-form` en el flujo `browser-passkey` de Keycloak.
2. **Mediano Plazo: Implementación de DPoP (RFC 9449)**
   - Aprovechar que **Keycloak 26.8.1 ya soporta DPoP**.
   - Configurar `keycloak-js` para generar el par de claves DPoP en el navegador y adaptar el middleware `backend/src/middleware/auth.ts` para verificar la cabecera `DPoP` y la huella `jkt` en el token.
3. **Evolución Arquitectónica: Consolidación del Patrón BFF en Caddy/Hono**
   - Dado que TravelMap ya corre en `FRONTEND_MODE=selfhost` bajo el mismo origen (`https://legion-server.tailad4a36.ts.net`), convertir a Caddy/Hono en el BFF natural: la sesión se gestiona con una cookie segura `HttpOnly`, y el navegador jamás maneja credenciales ni tokens en JavaScript.
