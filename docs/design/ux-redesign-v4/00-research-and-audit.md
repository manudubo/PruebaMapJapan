# UX/UI v4: investigación externa, estado real y plan de barrido

Fecha: 2026-12-06. Base: commit `cd00b8c` (main). Alcance de este documento: (1) estado del proyecto y vigencia del roadmap, (2) investigación desligada de la web sobre cómo se logra hoy una UI simple, moderna, fluida e inteligente, (3) primera pasada de auditoría con capturas propias, (4) plan del barrido completo.

Convención: **[fuente]** = dicho por una fuente enlazada; **[medido]** = medido por mí en este repo hoy; **[juicio]** = mi conclusión, discutible; **[no verificado]** = no pude confirmarlo.

---

## 1. Dónde está el proyecto

- Último commit: 2026-12-02. Desde el 27-nov se hizo el rediseño v2 "Editorial Minimal" (12 módulos: paleta papel/índigo, Instrument Serif para títulos, hero fotográfico, marca TPlan, dos paneles en la ciudad, mapa tenue, dashboard sin duplicados, editor con un solo nivel de navegación en teléfono) y el v3 (página de viaje en un contenedor, widgets cerrados, portada propia). Se sumaron guardas: `ui-layout-lint` (geometría a 4 anchos, claro/oscuro), página `/styleguide`, baselines visuales, regla de 44 px de control, skill `ui-review`.
- El 2-dic se agregó una auditoría continua con Gemini (lunes y jueves). `docs/qa-reports/` solo tiene el README: **todavía no hay ningún reporte generado** [medido].
- La auditoría de consultoría del 26-nov (`docs/design/UX-AUDIT-CONSULTORIA.md`) ya se ejecutó en buena parte. Fases 1 a 5 hechas en versión "conservadora".

## 2. ¿Sigue vigente el roadmap?

| Documento | Estado | Qué hacer |
|---|---|---|
| `.planning/ROADMAP.md` | Histórico: termina en v4.2 (triage Gemini, 27-oct). Ya no refleja el trabajo de noviembre. | Reemplazar por un roadmap v5 de UX. |
| `.planning/STATE.md` | Se marca a sí mismo como historia (v3.3, 9-oct). | Dejar. |
| `.planning/BACKLOG-V4.md` | 17 ítems: 14 entregados, 1 descartado, 2 evaluados. Cerrado. | Archivar. |
| `.planning/NEXT-STEPS.md` | Escrito 22-oct, estado del 1-nov (5 semanas). Mezcla operación y producto. **No re-verifiqué cuáles ítems se cerraron después.** | Reescribir la sección 3 antes de planificar. |

Lo que sigue **vigente** y toca a la UX [juicio, leído de los documentos, no re-verificado en el servidor]:

1. **Validación de sesión en cada página** (NEXT-STEPS 3.1): "checking session" en cada navegación es el dolor declarado del dueño. Es el mayor enemigo de la fluidez y no está decidido (opción B, vistas montables, en `SESSION-ARCHITECTURE-DECISION.md`). Medido en el servidor: ~1,2 s por petición vía Funnel contra ~22 ms de GitHub Pages; conexiones HTTP/2 reutilizadas ~0,2 s.
2. **Hoja anclable de lista + mapa (WP-15)**: existe como prototipo apagado por defecto (`?layout=sheet`, solo editor); espera la puerta en iPhone/Android/Samsung. Sin reporte.
3. **Cambio del tema de Keycloak a `japan-trip-v3`** (marca TPlan en el login): paso de despliegue del dueño, pendiente según el README del v2.
4. **Validación en dispositivos reales** (iOS Safari, PWA instalada, teclado): nunca se hizo. `DEVICE-CHECKLIST.md` existe.
5. Pendientes de producto F1, F2, F8 (re-alta, borrador perdido al re-loguear, re-compartir republica el slug).
6. De la auditoría de consultoría, **no hecho**: mapa con estilo propio (siguen tiles raster de OSM, `src/data/tiles.ts`), acciones por fila en menú, paleta de comandos (Cmd/Ctrl+K solo enfoca el buscador), movimiento más allá de `@view-transition` básico, decisión de posicionamiento (¿planner genérico o especialista Japón?; la landing hoy dice "Your next trip, perfectly planned" y la demo es Japón), test con usuarios reales (Fase 0 nunca se hizo).

---

## 3. Investigación externa: cómo se logra hoy una UI simple, moderna, fluida e inteligente

Las búsquedas dieron buen material sobre plataforma web, motion, IA y mapas, y material flojo sobre patrones específicos de apps de viaje. Donde no encontré fuente lo digo.

### 3.1 Simplicidad: divulgación progresiva con tope
- NN/g: el corte entre funciones iniciales y secundarias es la decisión clave; los diseños que necesitan **3 o más niveles** de divulgación suelen tener baja usabilidad porque la gente se pierde [fuente: [NN/g, Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/)].
- Nielsen también advierte: si escondés una función de uso diario, el usuario paga un "impuesto de interacción" en cada visita [fuente: [Jakob Nielsen, Progressive Disclosure](https://jakobnielsenphd.substack.com/p/progressive-disclosure)].
- Apple: jerarquía en capas (primer plano / medio / fondo), y usar el material "Liquid Glass" con moderación, sobre todo en la capa de navegación y no en el contenido [fuente: [Apple, Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/liquid-glass.md), [WWDC25 sesión 219](https://developer.apple.com/videos/play/wwdc2025/219/)].
- [juicio] Implicancia: "simple" no es "menos pantalla", es **una acción primaria por vista, y lo secundario a un solo toque, nunca a dos**.

### 3.2 Belleza y emoción: expresividad con función
- Google (46 estudios, +18.000 participantes): los diseños "expresivos" (color, forma, tamaño, movimiento, contención) hicieron que la gente ubicara elementos clave hasta 4 veces más rápido en un estudio de eye-tracking, y se calificaron más "positivos" y "amigables". Datos de Google sobre su propio sistema, sin replicación independiente; una minoría prefiere versiones más sobrias [fuente: [Google Design](https://design.google/library/expressive-material-design-google-research), [Google Research](https://research.google/pubs/usability-hasnt-peaked-exploring-how-expressive-design-overcomes-the-usability-plateau/)].
- [juicio] Implicancia: la belleza que ayuda es la que **dirige la atención** (escala, contraste de tamaño, un acento) y no la decorativa. Encaja con la dirección editorial ya adoptada.

### 3.3 Fluidez: plataforma y percepción
- View Transitions ya cubre MPA: `@view-transition` entre documentos, transiciones con `view-transition-name` compartido, y desde Chrome 147 transiciones **acotadas a un elemento** que mantienen el resto de la página interactiva [fuente: [Chrome, What's new in web UI (I/O 2026)](https://developer.chrome.com/blog/new-in-web-ui-io26)]. Conviene combinarlas con Speculation Rules, porque la transición no acorta la espera de red de la página destino [fuente secundaria: [DEV, View Transitions patterns 2026](https://dev.to/raxxostudios/view-transitions-api-5-patterns-i-use-across-raxxo-sites-in-2026-3ki6)].
- Otras piezas de plataforma del mismo resumen: `light-dark()`, `contrast-color()`, `@starting-style` (animar la entrada de elementos), `linear()` para resortes sin JS, `if()` y style queries [fuente: mismo artículo de Chrome]. Soporte entre navegadores varía; verificar en caniuse antes de adoptar.
- Umbrales vigentes de Core Web Vitals: LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1, evaluados en el percentil 75 [fuente: [web.dev](https://web.dev/articles/defining-core-web-vitals-thresholds)].
- Optimistic UI y esqueletos para evitar saltos de layout y esperas con spinner [fuente débil: [Lollypop 2025](https://lollypop.design/blog/2025/september/progressive-web-app-ux-tips-2025/?p=20431), [NeedleCode](https://needlecode.gitlab.io/blog/pwa/designing-offline-first-ux-pwa-transitions)].
- Offline: la app debe comportarse igual sin conexión donde la conectividad no sea imprescindible, y el usuario espera seguir con sesión iniciada [fuente: [web.dev PWA checklist](https://web.dev/articles/pwa-checklist)]. Señalar el estado de conexión con **al menos dos pistas** (icono y color) [fuente: [Awwwards PWA book](https://pwa-book.awwwards.com/chapter-6)].
- **No encontré** fuente sobre el umbral Doherty (400 ms) ni sobre zona del pulgar. Lo uso solo como regla práctica del oficio: [no verificado].

### 3.4 Objetivos táctiles
- WCAG 2.2 AA (2.5.8): mínimo 24×24 px (o espaciado equivalente); 44×44 es el nivel AAA (2.5.5) [fuente: [W3C Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)]. El repo ya fija 44 px como token; es más estricto que el mínimo legal. Bien.

### 3.5 Inteligencia: asistida, visible, reversible
- Una interfaz de IA construye o rompe confianza por lo que deja **ver, probar, controlar y deshacer**; el objetivo es confianza calibrada, no máxima [fuente: [UXmatters, jul-2026](https://www.uxmatters.com/mt/archives/2026/07/first-session-trust-in-ai-products-why-code-editors-onboard-users-better-than-chatbots.php)].
- Mostrar el plan antes de ejecutar, citar fuentes, dejar al humano en el circuito [fuente: [Telerik](https://www.telerik.com/blogs/ai-ux-patterns-user-trust), [Lazarev playbook](https://www.lazarev.agency/articles/ai-ux-patterns)]; marco académico con el principio "diseñar para confianza y dependencia apropiadas" [fuente: [arXiv 2401.14484](https://www.arxiv.org/pdf/2401.14484)].
- "Articulation barrier": la gente sabe qué quiere pero no cómo pedirlo; reconocer es más fácil que recordar (atribuido a NN/g por fuentes secundarias, **no verificado en NN/g**).
- [juicio] Implicancia: la inteligencia más valiosa en un itinerario **no es un chat**; es proponer en contexto (sobrecarga del día, traslado largo, cierre de local, qué hacer ahora) con vista previa y deshacer.

### 3.6 Apps de itinerario
- Valoración de usuarios de Wanderlog: gusta ver itinerario y mapa vinculados, reordenar arrastrando, y el acceso offline; disgusta el desorden y los errores [fuente débil: reseñas, [Trustpilot](https://www.trustpilot.com/review/wanderlog.com?page=2), [Brooks Review](https://brooksreview.net/2023/05/wanderlog)].
- Tendencias en apps recientes: ruta dibujada entre lugares por día y tiempos de traslado (walk/drive/transit) [fuente débil: [Tripbook](https://apps.apple.com/app/id6480379608)]; concepto de mapa que "asoma" bajo el itinerario y se expande [fuente débil: [Dribbble](https://dribbble.com/shots/2929877-Travel-app-WIP)].
- **No encontré** documentación del patrón de hoja inferior de Apple Maps/Wanderlog (puntos de anclaje). Lo tomo como patrón conocido del oficio: [no verificado aquí].

### 3.7 Mapas con identidad
- PMTiles + MapLibre: estilos generables (Protomaps), editor visual (Maputnik). Un `.pmtiles` alojado sigue leyéndose por red con range requests: **para offline hay que cachearlo** (service worker) [fuente: [MapLibre docs](https://maplibre.org/flutter-maplibre-gl/advanced/pmtiles/), [Protomaps](https://protomaps.com/), [docs.protomaps.com](https://docs.protomaps.com/basemaps/maplibre)].
- Cobertura de glifos CJK y tamaño de la extracción de Japón: [no verificado].

---

## 4. Primera pasada de auditoría (capturas propias)

Cómo: build demo (`CSP_ALLOW_MISSING_ORIGINS=true`), Chromium, 390×844 y 1280×800, claro y oscuro, páginas landing, Tokyo y Kyoto (12 capturas; **miré 4 en detalle**: landing escritorio claro, Tokyo escritorio claro, Tokyo móvil claro, landing móvil oscuro). Pantallas con sesión: solo las capturas del 27-nov con datos simulados (`docs/design/ux-redesign-v2/final/`). **Los tiles de OSM estaban bloqueados en mi sandbox**, así que no pude juzgar el aspecto del mapa base.

### Lo que ya está bien (no tocar)
- Landing: titular serif, foto real, un CTA primario y uno secundario, tres bloques de valor con filete. Es sobria y reconocible. Móvil oscuro correcto.
- Ciudad en escritorio: dos paneles, lista con conector vertical y mapa; jerarquía clara (título, fechas, chips de día, hotel, actividades).
- Cero overflow horizontal en las 6 páginas medidas.

### Hallazgos [medido o visto]
1. **Ciudad en móvil: el mapa va primero.** En 390×844 el mapa ocupa ~55 % de la primera pantalla y la lista queda debajo; la página mide 3203 px (Tokyo) y 2669 px (Kyoto). Es el patrón que la propia auditoría de consultoría marcó (sección 1.1) y que solo existe como prototipo en el editor.
2. **Dos botones por fila, repetidos.** Móvil: "Map" y "Directions" con texto en cada fila; escritorio: dos iconos por fila. Tokyo tiene 100 elementos interactivos en móvil.
3. **Objetivos pequeños.** Con umbral de 40 px en cualquiera de las dos dimensiones: 39 de 100 (Tokyo móvil), 31 de 92 (Kyoto móvil), 85 de 100 (Tokyo escritorio). No desglosé por tipo; en escritorio con puntero la mayoría son iconos de fila. Verificar contra el token de 44 px antes de afirmar un defecto.
4. **Marcadores: ~40 cuadrados de 8 colores saturados** compitiendo, y el color es por día. Hay modo de foco que atenúa otros días (módulo 10), pero el estado por defecto sigue ruidoso. Decisión previa del dueño: la paleta de marcadores no se toca (`DESIGN-TOKENS.md`).
5. **Chips de día cortados** en el borde derecho sin indicio de desplazamiento (se ve "S" cortada).
6. **Dashboard (capturas del 27-nov)**: banner "en curso" con texto centrado y tres acciones de texto ("Open itinerary / Edit / More"); tarjeta sin portada que muestra un bloque gris vacío ("Lo Mejor del Medio Oriente"); portada con letras "T K O H T" como placeholder; acciones "Edit / More" como links de texto en cada tarjeta.
7. **Editor móvil (27-nov)**: sigue siendo la pantalla más densa: cabecera con Share/Budget, "Changes save automatically" con cuadrado gris, "Trip details", buscador con dos párrafos de ayuda, filas con lápiz y papelera roja pegados, interruptor flotante Plan/Map tapando contenido.
8. **Mapa base**: raster de OSM sin estilo propio [no verificado visualmente hoy, ver nota de tiles]; era el hallazgo más fuerte de la consultoría.
9. **Esqueletos estáticos por regla** (`ui-standards.md`). Defendible por CLS; la consultoría pidió revisarla. Decisión del dueño.

### Lo que esta pasada NO cubre todavía
Dashboard, editor, perfil, compartir, presupuesto, colaboración, planner con IA, modo "Hoy" en vivo, estados vacíos y de error reales, impresión, páginas del IdP y correos, y todo lo que dependa de dispositivos reales. Eso es el barrido de la sección 6.

---

## 5. Principios de diseño que propongo (síntesis, [juicio])

1. **Una acción primaria por vista; lo secundario a un toque, nunca a dos.** Máximo 2 niveles de divulgación.
2. **Mapa y lista son un solo espacio de trabajo**, con la lista primero en móvil.
3. **El tiempo es el eje**: hora, duración y traslado entre paradas siempre visibles.
4. **Dirigir la atención con escala y un acento**, no con color por todos lados.
5. **El movimiento explica**: cada animación muestra de dónde viene algo o a dónde fue; con `prefers-reduced-motion` desaparece sin perder función.
6. **La inteligencia propone en contexto, muestra por qué y se deshace.**
7. **Nunca esperar en silencio**: respuesta inmediata al toque, estado local primero, red después.
8. **Offline es un estado de primera clase**, con dos pistas visibles.
9. **Cada pantalla tiene un estado vacío, de carga y de error diseñados.**
10. **Medir**: sin datos ni usuarios reales no hay forma de saber si mejoró.

---

## 6. Plan del barrido

Orden por impacto sobre "fluido, simple, inteligente". Cada fase en CLs pequeños con capturas antes/después, regla nueva en `docs/practices/` en el mismo commit y las guardas existentes (`ui-layout-lint`, baselines).

**Fase 0: línea base (3-5 días, sin cambios visuales)**
- Rúbrica de auditoría por pantalla (jerarquía, acciones, estados, movimiento, táctil, teclado, offline, copy, dark) y matriz de capturas completa: todas las páginas x 390/768/1280/1920 x claro/oscuro x estados (vacío, carga, error, offline) con la pila real o simulada.
- Mediciones: LCP/INP/CLS por página, tiempo de la comprobación de sesión por navegación en dispositivo real, conteo de toques por tarea (crear viaje, agregar lugar, "¿qué hago ahora?").
- Test con 5 personas (5 segundos en landing; tarea "qué hago el martes a la tarde"; crear un viaje). Costo bajo, evita rehacer.
- Leer el primer reporte de la auditoría Gemini cuando exista.

**Fase 1: fluidez de plataforma (1-2 semanas)**
- Decidir la sesión por página con medición (NEXT-STEPS 3.1): sin esto, todo lo demás se siente lento.
- Tokens de movimiento (duración, easing, resorte con `linear()`), `@starting-style` para entradas, View Transitions con elemento compartido (tarjeta → cabecera de viaje, día → día), Speculation Rules para precarga, todo detrás de `prefers-reduced-motion`.
- Respuesta inmediata al toque (`:active`), optimistic UI en agregar/mover/borrar con deshacer en lugar de confirmaciones.

**Fase 2: ciudad e itinerario como espacio de trabajo (2-3 semanas)**
- Móvil: lista primero con hoja de mapa arrastrable (3 anclajes). Promover WP-15 tras su puerta en dispositivos reales; hoy tiene prototipo.
- Fila con una acción primaria (abrir detalle); Mapa/Cómo llegar en menú o hoja de detalle. Hora, duración y traslado visibles; estado "sin ubicación" explícito.
- Chips de día fijos con indicio de desplazamiento y scroll-spy.

**Fase 3: mapa con identidad (2 semanas, requiere decisión)**
- Opción A: mantener Leaflet y suavizar el raster + marcadores tintados por ciudad. Opción B: MapLibre + PMTiles alojado y cacheado para offline. B da estilo propio y offline real, pero cuesta peso de bundle y mantenimiento; los techos de bundle son estrictos. Medir antes de decidir [no verificado el costo].

**Fase 4: inteligencia contextual (2-3 semanas)**
- En el día: aviso de sobrecarga, traslados largos, ordenar por cercanía con vista previa y deshacer, huecos horarios, "qué sigue" y "salí ahora" en modo Hoy.
- Planner con IA: mostrar plan antes de aplicar, diferencias aplicables una a una, deshacer global.
- Sugerencias (ya hay 3 tarjetas): explicar el porqué.

**Fase 5: dashboard, editor y estados (2 semanas)**
- Tarjetas con portada real o generada (sin bloque gris ni letras), tarjeta completa clicable, menú "...".
- Editor móvil: un modelo de navegación, edición en sitio con hoja de detalle, borrar separado y con deshacer, indicador de guardado con texto y tiempo.
- Estados vacíos con título, una línea y CTA; carga y error diseñados.

**Fase 6: pulido y cierre (1 semana)**
- Copy, idioma y fechas con `Intl`; atajo Cmd/Ctrl+K como paleta de comandos real (ir a día, agregar lugar, cambiar viaje); modo oscuro; impresión como entregable; regresión visual y axe en toda la matriz.

## 7. Decisiones que necesito del dueño
1. **Posicionamiento**: ¿planner genérico o especialista en Japón? Afecta copy, imágenes y mapa. Recomiendo especialista en Japón (la demo, el mapa y el contenido ya lo son).
2. **Mapa**: ¿aceptás evaluar MapLibre + PMTiles (peso extra, mantenimiento) o preferís quedarte con Leaflet y pulir? Recomiendo medir primero.
3. **Reglas propias**: esqueletos sin pulso y paleta de marcadores. Propongo conservar la paleta y permitir un pulso mínimo en esqueletos (con reduced-motion). Tu decisión.
4. **Sesión por página**: ¿medimos en dispositivo real antes de elegir opción B?
5. **Usuarios reales**: ¿hay 5 personas que puedan hacer el test de la Fase 0?
