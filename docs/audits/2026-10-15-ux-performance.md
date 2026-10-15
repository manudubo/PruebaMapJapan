# Ampliación UX/UI, accesibilidad y rendimiento percibido — 2026-10-15

La interfaz tiene controles de resiliencia poco triviales y una batería considerable de escenarios móviles. Sin embargo, pasar las pruebas existentes no garantiza una experiencia sin glitches: se reprodujeron un diálogo que deja el foco detrás del overlay y un mapa completamente vacío al fallar su módulo lazy. También hay una dependencia innecesariamente larga entre perfil y viajes, y falta evidencia de rendimiento con dispositivos/redes reales.

## Método y alcance real

Se aplicaron las guías instaladas ECC frontend-a11y y frontend-patterns. Se revisaron entrada multipágina, dashboard, mapas, estados de carga, diálogos, API, clima, estilos y cobertura E2E. Se reutilizó el build local existente, sin modificar código de producto, datos ni producción. Los flujos autenticados utilizan mocks de Keycloak/API; no son una validación de credenciales reales, entrega de correo, biometría o Safari.

Se ejecutaron accessibility, lcp-target-size, mobile-platform, trip-edit-resilience y long-identity: **119/122 PASS**. Los tres fallos fueron del harness: `.tap()` sin `hasTouch`, no defectos de producto. Se repitió mobile-platform con `hasTouch:true`, `isMobile:true`, viewport 390×664 y DPR 3: **36/36 PASS**. Estas ejecuciones se superponen; no sumar como escenarios únicos. Logs: `/tmp/travelmap-ux-tests.log`, `/tmp/travelmap-ux-mobile.log`.

Se añadieron dos probes temporales de navegador, con preview propio en puerto 5174: `/tmp/travelmap-ux-probes/travelmap-ux-probe.spec.ts` y `/tmp/travelmap-ux-probe.config.cjs`. El service worker se bloqueó en la última reproducción para que la intercepción de módulos no fuera evitada por su precache. Log: `/tmp/travelmap-ux-probe.log`. Hubo intentos intermedios inválidos por servidor compartido que finalizaba al terminar otra suite; no se consideran defectos de producto.

## Hallazgos

### UX-01 · Media · Crear viaje declara modalidad, pero deja el teclado fuera del diálogo

`frontend/dashboard.html:125` declara `role="dialog" aria-modal="true"`. Sin embargo, `frontend/src/pages/dashboard.ts:128–135` solo alterna `hidden`: no mueve foco, no limita Tab al diálogo, no implementa Escape ni restauración del foco. En navegador, después de click en New Trip, `document.activeElement` siguió siendo `#new-trip-btn`, detrás del overlay. Después de Escape, el overlay continuó visible. Esta discrepancia perjudica tanto teclado como lectores de pantalla: la semántica promete una interacción modal que el comportamiento no satisface.

No hace falta inventar otro patrón: passwordChangeDialog y deleteTripDialog ya implementan foco inicial, Escape, bloqueo mientras guardan y restauración. Conviene extraer un controlador de diálogo común o usar `<dialog>` con contratos equivalentes. Aceptación: Tab/Shift+Tab cíclicos, Escape con decisión explícita durante submit, fondo inerte, foco en primer campo al abrir y en opener al cancelar. Probar también cierre con una creación en vuelo, navegación al completarse y superposición con aviso de sesión.

### UX-02 · Media · Un fallo del chunk lazy deja el mapa vacío sin recuperación

`frontend/src/main.ts:98,105` usa imports dinámicos sin `catch`; `frontend/src/modules/overviewLazy.ts:14–16` desconecta el observador y marca `done` antes de saber si la inicialización funcionó. El manejo de tiles de `baseMap.ts` es bueno, pero sucede después de importar Leaflet y el módulo del mapa: no cubre este fallo anterior.

Reproducción real: con SW bloqueado e intercepción que aborta `assets/overviewMap-*.js` desde antes de navegar, hacer scroll al mapa produjo `Failed to fetch dynamically imported module: ...overviewMap-BPknoE6k.js`; `#map.innerText` quedó vacío. Con SW habilitado el chunk salía del precache y la inyección no fallaba; solo se veía correctamente el mensaje de tiles externos bloqueados. Son fallos diferentes.

Escenario relevante en Pages: pestaña antigua + despliegue que cambia nombres de assets, red intermitente al llegar al mapa, caché incompleta tras instalar PWA. Definir estados loading/ready/error explícitos para el componente, fallback textual y un retry comprensible. No prometer que reimportar siempre reintenta: el navegador puede memorizar el rechazo del módulo; la recuperación puede necesitar recarga controlada. Probar actualización de SW y pestaña vieja contra despliegue nuevo sin borrar trabajo del editor.

### UX-03 · Media · El dashboard puede esperar indefinidamente al perfil antes de solicitar viajes

`frontend/src/pages/dashboard.ts:513,537` hace `await getMe()` antes de `await loadTrips()`. `frontend/src/api/client.ts:141–145` carece de timeout/AbortSignal. El skeleton y el aviso a los 3 segundos ayudan y permiten iniciar otra solicitud de viajes; aun así, la primera carga de viajes depende de un perfil que puede no terminar. La persona ve una lista “lenta” aunque `/trips` esté saludable. Es un hallazgo estático: no se midió esta latencia en producción.

La corrección debe preservar el gate de correo verificado: no basta con paralelizar render indiscriminadamente. Separar carga del perfil, decisión del gate, disponibilidad de viajes y campañas; limitar las lecturas y cancelar las reemplazadas. No reintentar mutaciones automáticamente por timeout sin mecanismo de idempotencia: una respuesta perdida puede corresponder a un guardado exitoso.

### UX-04 · Baja · Se observó movimiento inicial del layout, aunque pequeño en laboratorio

Probe Chromium local a 360×800, usuario anónimo mock, externos abortados, sin throttle: LCP observado **120 ms**, sin overflow horizontal. Dos entradas LayoutShift sin interacción sumaron **0.045955** en la ventana inicial de ~1 s. Las fuentes apuntaron al hero y search-bar. Esta suma de ventana corta no es el CLS definitivo de toda la visita ni un percentil de usuarios. En otra ejecución con SW activo el LCP frío fue 104 ms; una recarga dio candidatos hasta 136 ms y suma de desplazamientos ~0.01467, pero con restauración de scroll distinta: no es comparación fría/caliente controlada.

El screenshot `/tmp/travelmap-ux-landing-360.png` se inspeccionó: sin recortes ni controles superpuestos en el viewport visible. Esta imagen aislada no prueba estabilidad de todas las transiciones. Investigar espacio reservado para nav/search antes de upgrade de custom elements, carga de CSS y tipografía; usar trazas y fuentes de LayoutShift para atribuir la causa. No cambiar márgenes hasta demostrar qué elemento cambia dimensiones.

### UX-05 · Media como brecha de evidencia · No hay un presupuesto completo de rendimiento de interacción

`lcp-target-size.spec.ts` comprueba hero visible, formato AVIF y ausencia inicial del chunk Leaflet; su nombre LCP no implica que mida LCP. Es una buena garantía arquitectónica, pero no demuestra percentiles LCP/INP/CLS. La ejecución del editor con 200 lugares pasó, lo que prueba funcionalidad y ordenamiento, no latencia de teclado o ausencia de long tasks. No se midió INP, consumo de memoria, CPU limitada ni redes móviles.

Definir presupuestos por tarea: tiempo hasta CTA utilizable al resolver SSO, hasta viajes visibles, latencia teclear/buscar, guardar visible/durable y vuelta de autenticación. Medir separado identidad, API y UI. Incorporar mediciones sintéticas de múltiples muestras por build y, si se instrumenta campo, minimizar datos: no URL con códigos de recuperación, correos, nombres ni tokens. Un único número Lighthouse no reemplaza estos recorridos.

## Qué quedó bien probado en esta ampliación

- Teclado/skip link, nombres accesibles, tablist, toggle de tema y landmark de navegación.
- Hero sin esperar Keycloak y Leaflet fuera de la carga inicial; markers con tamaño mínimo, sin solapamiento y operables por teclado.
- Identidades largas en español/inglés, correo largo, japonés, 320/375/390 px y temas claro/oscuro.
- Móvil: zoom permitido, viewport dinámico, safe area, targets 44 px en diálogos probados, OTP/autofill, reduced motion, texto ampliado 50%, dark mode, demo offline tras visita previa.
- Editor: 200 lugares, 0/1/60 días, entradas hostiles, geocoder lento/fallido/vacío, debounce/cache, respuestas 500/422/403/409, offline/reconexión, creación doble, undo, reordenamiento rápido, navegación atrás, resize y foco al colocar pin.

Hay decisiones acertadas que conviene conservar: clima con timeout y descarte de respuestas tras desmontaje; tile fallback con marcadores disponibles; skeleton con `aria-busy` y aviso lento; error 401 sin redirect automático; inputs de contraseña con autocomplete apropiado; los datos no se pierden ante errores de creación; las transiciones de recuperación enfocan el heading.

## Escenarios que todavía faltan antes de afirmar “sin glitches”

| Área | Escenario y por qué cambia el diagnóstico |
| --- | --- |
| Navegadores reales | Safari/iOS, Firefox, Android físico, teclado virtual y barras dinámicas; emulación Chromium no reproduce WebAuthn ni viewport del teclado de iOS. |
| Accesibilidad profunda | VoiceOver/NVDA reales, reflow 400%/320 CSS px, contraste de todos los estados, forced-colors, lector durante expiración de sesión y errores simultáneos. Las comprobaciones ARIA no equivalen a certificación WCAG. |
| Identidad y navegación | SSO lento más cambio rápido de página, back/forward cache tras logout o cambio de cuenta, step-up cancelado, renovación mientras se guarda, varias pestañas y cambio de método de acceso. |
| Red | Respuesta con headers pero body estancado, pérdida tras commit de guardado, DNS lento, reconexión con múltiples operaciones en cola, request superada que responde tarde. |
| Despliegue/PWA | Cliente de versión N abierto mientras N+1 activa SW; HTML antiguo con assets nuevos, caché parcial, recovery URL offline y actualización sin pérdida de trabajo. |
| Visual | Capturas comparadas con baseline en cada transición de carga/error/lista vacía; móvil paisaje con teclado, scroll restore y modal; texto extremo en datos de viajes además de nombres de identidad. |
| Escala | 1.000 viajes y búsqueda global, muchos días/lugares/map markers, 20 aperturas/cierres para listeners/memoria; medir long tasks, no solo que aparezca el DOM. |
| Atención y mensajes | Interacción de passkey campaign, verificación, password backup y session-ended: prioridad de overlays, foco único, no dos live regions compitiendo y no CTA que inicia un flujo después de que la sesión dejó de ser válida. |

## Orden sugerido

1. Corregir foco/modalidad de crear viaje y recuperación de módulos lazy con pruebas que fallen primero.
2. Acotar solicitudes y explicitar estados de perfil/gate/viajes sin permitir exposición antes de verificación.
3. Añadir escenarios de versión de frontend/SW y cambios de identidad con formulario en curso.
4. Establecer baseline visual y presupuestos por recorrido con red/CPU limitadas; repetir en WebKit y dispositivo real.

No se realizaron cambios de producto. Los probes y logs temporales son evidencia local y pueden desaparecer; este documento conserva los resultados y límites necesarios para interpretarlos.
