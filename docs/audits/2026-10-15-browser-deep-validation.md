# Navegador: carreras de identidad, resiliencia y cobertura restante

Fecha: 2026-10-15. Complementa UX/performance e identidad; no repite la auditoría de modales, chunks lazy ni la simulación de actualizaciones de SW. No se modificó producto ni se crearon cuentas reales.

## Método y evidencia

Se ejecutaron probes nuevos con Chromium headless instalado (`chromium_headless_shell-1234`), preview exclusivo en puerto 5176, build aislado `/tmp/browser-deep-dist`, proveedor OIDC simulado stateful y datos sintéticos. Se interceptaron las dos respuestas concretas cuya carrera se pretendía provocar. No se afirmó que el mock de API existente fuese estricto para todos los endpoints: conserva las limitaciones descritas en test-assurance. Los probes de observación están versionados en `probes/browser-deep.spec.ts` y su configuración adyacente.

Un run de seis probes terminó **6 ejecutados / 6 PASS, 9,0 s**. PASS aquí significa que se alcanzaron los pasos del probe: dos probes registran comportamiento defectuoso y todavía no son pruebas de aceptación. No debe interpretarse como seis requisitos satisfechos. Logs locales: `/tmp/browser-deep.log` y `/tmp/browser-deep-offline.log` (no versionados). Un intento concurrente inicial quedó invalidado porque otro agente regeneró `frontend/dist` con otros puertos; se descartó y se recompiló en directorio aislado.

## BR-01 · P2 · La respuesta de perfil anterior puede volver a mostrar identidad después del fin de sesión

Reproducción real de UI con red simulada:

1. El dashboard inicia autenticado y retiene `GET /users/me`.
2. La sesión SSO termina; un evento `pageshow` con `persisted: true` provoca refresh rechazado.
3. La UI muestra «Your session ended» y «Sign in»; el saludo se restablece a «My Trips».
4. Se libera la respuesta retenida con nombre sintético `PRIVATE_OLD_PROFILE`.
5. El saludo visible pasa a **«Hello, PRIVATE_OLD_PROFILE»**, mientras la página sigue pidiendo iniciar sesión.

Esto demuestra persistencia visual de identidad fuera de la sesión vigente, no acceso autorizado a otra cuenta ni filtración remota. En dispositivo compartido deja de ser sólo un detalle de consistencia: el perfil vuelve a materializarse después de que la interfaz había declarado terminada la sesión. El siguiente caso que debe convertirse en aceptación es A sale, B entra y una respuesta de A llega cuando B ya está activo; esta ampliación **no afirma haber demostrado ese escenario completo**.

Causa: `frontend/src/pages/dashboard.ts`, `loadAuthenticated()` conserva `info`, espera `getMe()` y continúa con campañas/saludo/carga de viajes sin comprobar una generación de sesión ni identidad actual. El handler `anonymous` borra el saludo, pero no invalida esa continuación. Otras páginas y widgets deben evaluarse con el mismo criterio, en especial callbacks de guardado, passkey/onboarding, búsquedas y toasts.

Recomendación: asociar cada trabajo asíncrono a `{subject, sessionGeneration}`, invalidarlo en transición de identidad y comprobarlo al aplicar estado. `AbortController` ayuda a cancelar peticiones, pero no sustituye la comprobación: una respuesta ya resuelta o una promesa no cancelable puede llegar igualmente. Los efectos secundarios de campañas también deben quedar dentro de esa comprobación.

## BR-02 · P2 UX/resiliencia · El reintento no comunica ni respeta Retry-After

Con `GET /trips → 429`, cuerpo `retryAfter: 30` y cabecera `Retry-After: 30`, la UI muestra «We couldn't load your trips / Check your connection and try again». El botón permite **tres reintentos adicionales en 142–150 ms**, cuatro solicitudes en total. No se observó un bucle automático: el problema es el reintento manual inmediato y el diagnóstico equivocado de conectividad.

Recomendación: representar 429 como capacidad temporal agotada, mantener el contexto y habilitar reintento al vencer el presupuesto del servidor. Aceptar segundos y fecha HTTP, acotar valores absurdos y ofrecer texto accesible sin anunciar cada segundo. Reintentos con backoff/jitter deben compartir presupuesto entre componentes; no reintentar escrituras automáticamente sin idempotencia. El servidor debe seguir imponiendo el límite aunque el frontend coopere.

## Resultados favorables y sus límites

| Escenario nuevo | Resultado observado | Qué no demuestra |
|---|---|---|
| `pageshow.persisted` sintético con SSO terminada | Un refresh, sesión termina y aviso visible | Una navegación BFCache real; elegibilidad, congelación y orden de eventos del motor |
| Lista de viajes retenida y liberada tras fin de sesión | El viaje sintético no queda visible | Eliminación de todos los datos privados en memoria, índice de búsqueda o DOM oculto |
| 429 sin interacción | Una solicitud; error persistente y botón de recuperación | Respeto de Retry-After ni diferenciación de error |
| Nombre mixto árabe/japonés, emoji ZWJ y acento combinante, repetido 30 veces | Tarjeta visible; viewport 320 px y scrollWidth 320 px | Corrección bidi semántica, lectores de pantalla, grapheme truncation o cobertura de todos los formularios |

El documento sigue teniendo `lang="en"` y no declara `dir`; eso no es por sí solo un defecto cuando la UI es inglesa. Para nombres insertados en frases, revisar aislamiento bidi (`bdi`/`dir=auto`) además del escape HTML. No se verificó ni afirmó aquí que un nombre pueda ejecutar script.

## Qué todavía falta para una auditoría de navegador exhaustiva

No alcanza con agregar más tamaños de pantalla. Faltan familias de estados y capacidades que deben tener criterios explícitos:

- **Historia y suspensión reales:** BFCache hacia una página privada después de logout; tab congelada/descartada; cierre del proceso y restauración de sesión; memoria de formularios del navegador; history traversal durante challenge y callback. El evento sintético sólo cubre el handler.
- **Identidad concurrente:** A→B con respuestas de perfil, listas, búsqueda, autosave y errores de A llegando después; fallback localStorage sin BroadcastChannel; mensajes perdidos al cerrar la pestaña emisora; almacenamiento deshabilitado o que lanza QuotaExceededError/SecurityError.
- **Migración cliente:** dos builds reales, pestaña antigua con chunk todavía sin cargar, SW nuevo activado, offline inmediato y rollback; Pages 404 de assets antiguos; navegación entre scopes del mismo origen. La simulación previa de SW no sustituye este E2E.
- **Motores y dispositivos:** sólo Chromium estaba instalado en este entorno; Firefox/WebKit no ejecutados. WebAuthn, passkeys sincronizadas, iOS Safari standalone, bloqueo de cookies de terceros, autofill de contraseñas/OTP y permisos de red local necesitan matriz real.
- **Accesibilidad perceptiva:** contraste computado sobre fondo efectivo en ambos temas, forced-colors, escalado de texto 200 %, reflow equivalente 400 %, lector de pantalla NVDA/VoiceOver/TalkBack y orden de anuncios de error. Medir scrollWidth 320 no certifica WCAG.
- **Interacción y recuperación:** composición IME, dictado, selección/copia, teclado virtual que reduce visualViewport, navegación sólo teclado por mapas y diálogos anidados, arrastre reemplazado por controles equivalentes; pérdida de foco cuando una respuesta reemplaza un componente.
- **Rendimiento bajo presión:** CPU lenta real, memoria limitada, múltiples pestañas, pérdida de paquetes, cambio Wi-Fi/móvil, token refresh simultáneo a un chunk y a un guardado. Distinguir TTFB, descarga, parse/evaluate, hydration si existiera y espera de identidad; no atribuir toda demora a red.
- **Localización y datos adversos:** errores españoles dentro de UI inglesa con marcado de idioma, zonas horarias y DST, números y fechas locales, textos largos en cada control, bidi invisible, emoji/graphemes y nombres visualmente confundibles. El límite validado debe medirse de la misma manera en UI/API/DB.

## Reproducción aislada

Desde la raíz del repo:

```sh
VITE_API_URL=http://localhost:8787/api VITE_KEYCLOAK_URL=http://localhost:8080 VITE_KEYCLOAK_REALM=japan-trip VITE_KEYCLOAK_CLIENT_ID=japan-trip-frontend npm run build --workspace=frontend -- --outDir /tmp/browser-deep-dist
npx playwright test --config=docs/audits/probes/browser-deep.config.cjs
```

Si el navegador instalado no coincide con Playwright, establecer `AUDIT_CHROMIUM` al ejecutable disponible. Puerto 5176 debe estar libre. Los probes no crean ni modifican datos en producción. El caso offline adicional debe leerse con su resultado y limitaciones registrados abajo; no debe confundirse con los seis probes anteriores.

## Caso adicional offline: FAIL de laboratorio, atribución pendiente

La suite ampliada de siete probes terminó **6 PASS / 1 FAIL en 14,6 s**. Se abrió landing desde contexto limpio, se esperó SW ready y control del cliente, se deshabilitó la red y se navegó a Tokyo sin haber abierto antes esa ciudad. CacheStorage contenía **40 entradas**, ninguna URL con `/api/`, `/token` o `/auth/`. El HTML de Tokyo se recuperó, pero cinco módulos/CSS dieron `net::ERR_FAILED`; `#map` existía y quedó oculto, sin mapa operativo tras cinco segundos.

Se repitió aislado, retirando todas las rutas de Playwright antes de desconectar: el fallo persistió. Las respuestas cacheadas declaraban `Vary: Origin`; una comprobación de CacheStorage con y sin cabecera Origin encontró el recurso, por lo que **no está probado que Vary sea la causa**. Tampoco se ha demostrado que el mismo fallo suceda bajo el servidor de GitHub Pages. No se eleva por ello a vulnerabilidad de producción ni se declara completado el soporte offline.

Para cerrar este resultado hacen falta repetir con un servidor estático equivalente a Pages y capturar los fetch del worker y sus request/response headers, verificar `ignoreVary` sólo como diagnóstico, y confrontar las URLs fallidas con claves y respuestas de cache durante la navegación. Luego repetir con dos releases. La ausencia de credenciales en las URLs de esta instalación anónima **no prueba** que ningún dato privado pueda llegar nunca a CacheStorage.
