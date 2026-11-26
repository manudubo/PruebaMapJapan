# Auditoría UX/UI y propuesta de rediseño

Alcance: lo que ve el usuario en desktop y mobile (landing, demo, vista de ciudad, dashboard "My Trips", editor, navegación). Base: capturas del repo en `docs/design/` (trip-view-screens, mobile-screens), tokens de `frontend/src/styles/core.css` y `docs/practices/ui-standards.md`.
Versión 2 (validada): la primera versión se basó en capturas del repo (entorno de test). Esta versión se contrastó con la instancia real (`legion-server.tailad4a36.ts.net`, capturas con Playwright en 1280x800 y 390x844 @2x, 2026-11-26). Ver sección 0b: qué se confirmó, qué se corrigió y qué NO se pudo verificar (dashboard y editor requieren login).

---

## 0. Veredicto en una frase

Es un producto **técnicamente muy bien cuidado** (accesibilidad, CLS, i18n, PWA, offline) con una **capa visual que parece un wireframe de alta fidelidad**: correcto, limpio, pero sin voz, sin jerarquía emocional y sin la imagen del destino. Para un producto cuyo tema es *viajar a Japón* la web no transmite deseo de viajar.

Diagnóstico de fondo: se optimizó "que no falle" y "que cumpla reglas" (contraste, esquinas, sin emojis) antes de decidir **qué sensación debe dar**. El minimalismo actual es *ausencia de diseño*, no *diseño minimalista*. Minimalismo de verdad = pocas cosas, muy bien elegidas (tipografía, escala, espacio, una imagen potente, un acento).

---

## 0b. Validación sobre la instancia real

Páginas revisadas en vivo: landing (`index.html?home`), sección demo y ciudad `tokyo.html`, en desktop y mobile, tema claro. Dark mode capturado pero no revisado visualmente.

**Corregido (la primera versión estaba mal o desactualizada):**
- *Landing mobile "vacía hasta 1500 px"*: era un artefacto de captura full-page. En vivo el título aparece a ~300 px de 844 (hero centrado). Sigue siendo un hero sin imagen visible y con mucho aire muerto, pero no es el defecto grave que describí.
- *Doble barra superior en desktop*: ya no existe. En vivo hay una sola barra con buscador, Sign in, Sign up y tema. Se retira ese hallazgo.
- *Cuerpo de 14 px*: el `body` en vivo es 16 px y el texto de filas y botones en mobile se lee bien. Se retira como problema general (la jerarquía débil sigue en pie).
- *Acciones por fila*: en mobile son botones con texto ("Map", "Directions"), no solo iconos; en desktop son solo iconos. El ruido repetido existe, pero en mobile ya tiene etiqueta.
- *Mapa violeta/placeholder*: era del entorno de test. En vivo hay tiles reales.

**Confirmado en vivo:**
- Hero sin foto perceptible (fondo gris casi liso en ambos tamaños) y CTA doble "Sign up" (barra y hero), con "View demo" como link subrayado.
- Mobile: barra superior con el texto "Travel Planner" sin marca, y toggle de tema ocupando el header.
- **Mapa: el hallazgo más fuerte de la validación.** Se usa el estilo estándar de OpenStreetMap (saturado, rutas rojas y naranjas, etiquetas en japonés densas). Choca con una UI minimalista y compite con los marcadores. En Tokyo, unos 40 marcadores cuadrados de 8 colores se solapan en el centro (sin agrupación) y tapan los nombres de barrios. Sube a prioridad alta el mapa con estilo propio y el color por ciudad.
- Ciudad en mobile: cabecera, chips de días y mapa de ~380 px consumen todo el primer pantallazo; la lista de actividades queda bajo el pliegue y el mapa captura el scroll táctil.
- Ciudad en desktop: cabecera con mucho espacio vacío, contenedor blanco flotando sobre gris, lista en una sola columna. Altura total ~4060 px.
- Demo en la landing: el mapa de ruta funciona y el contador (87 días) está operativo, pero la demo queda enterrada debajo del hero.
- Selector "Language / Idioma" en el footer.

**Pantallas con sesión:** ver sección 0c (revisadas después, con una cuenta de prueba).

---

## 0c. Validación con sesión iniciada (instancia real, cuenta de prueba)

Recorrido hecho con una cuenta de prueba que pasó el dueño, solo lectura: no se creó, borró ni editó nada, no se tocó contraseña ni passkeys, y no se envió ningún formulario. Pantallas: login, registro y recuperación (IDP Keycloak), dashboard, vista de viaje, "Hoy en Roma", editor (ruta y editor de ciudad), "New Trip" y perfil; desktop 1280 y mobile 390, y dashboard en dark.

**Lo que está mejor de lo que supuse (corrijo el informe):**
- **El modo "en viaje" ya existe y es lo mejor del producto.** "Today in Roma" muestra "Up next", hora, nota, Directions / Open in Maps / Done, "Keep the screen on", "Add an expense" y guardado offline. El dashboard tiene un banner "is happening now" con "Open itinerary". La Fase 4 original ("crear una card héroe") queda obsoleta: lo que falta es **darle diseño** (hoy es una caja gris con una lista de links azules subrayados).
- **El editor en desktop ya es de dos paneles** (ruta a la izquierda, mapa a la derecha con ciudades). Mi crítica de "documento con un mapa pegado" aplica a la vista de ciudad, no al editor.
- **El IDP está coherente con la app**: mismas esquinas rectas, mismo azul, flujo email primero y luego contraseña, passkey como alternativa, "Recover access by email". Es limpio y funciona bien en mobile. No hay hallazgos graves en login, registro (email, nombre, apellido) o recuperación.
- Dark mode: correcto y consistente en el dashboard.
- "New Trip" abre un panel con plan con IA, atajos de fecha ("Next Monday", "1 week") y descripción opcional: buena idea.

**Hallazgos nuevos (solo visibles con sesión):**
1. **Marca fragmentada.** El IDP dice "Japan Trip" con un logo (pin azul); la app dice "Travel Planner" sin logo (en mobile solo texto). El pin del IDP es el mejor activo de marca disponible y la app no lo usa.
2. **Dashboard repetitivo.** El banner "en curso" y la sección "In progress" muestran lo mismo seguidos. Cada card repite tres botones (View / Edit / More), siete veces. Las cards siguen con gradiente e iniciales; la card completa debería ser el enlace.
3. **Datos incoherentes en cards**: viaje "bolivia" con "0 cities, 0 places" y barra de progreso 100 % verde; "Completed" siempre verde. El progreso verde se usa como decoración.
4. **Vista de ciudad en vivo**: apila "Today", cabecera, tabs de ciudades, tabs de días, mapa, hotel, actividades y, al final, "Use it without a connection" tras ~300 px de vacío (desktop). Son demasiadas franjas; el itinerario del día queda en el tercio inferior de la página.
5. **Lista "Today"**: los nombres de lugares son links azules subrayados sin jerarquía; las horas a la derecha; no hay conectores ni traslados entre paradas.
6. **Editor mobile (confirmado, medido)**: título truncado ("Madrid, Barcelona …") junto a "Changes save automatically", dos niveles de tabs (Plan / Map & preview y 1-4), editor de ciudad con cabecera, fechas, "City details", chips de días, "Day options", "Reorder mode", filas con handle, hora, "Note", "Details" y "More", y cinco botones de alta en el pie. 9 de 36 controles interactivos miden menos de 40 px. La barra inferior tapa contenido (filas cortadas).
7. **Botón de borrar (papelera roja) junto al de editar** en cada ciudad del editor, sin separación. No lo probé; verificar que confirme antes de borrar.
8. **Perfil**: "Name: Manu -" (guion colgante por apellido vacío), "Sign out" duplicado (barra y página), "Language / Idioma" en el perfil y en el footer. Passkeys visibles con "Delete" a la vista.
9. **Textos con acentos perdidos en datos**: "Espana" en la ciudad (verificar si es dato de ejemplo o un problema de normalización).
10. **Formato de fecha en el selector** `mm/dd/yyyy` (formato de mi navegador en inglés); revisar que respete el idioma elegido.

**Sigue sin verificarse:** pestañas Trip / Share / Budget del editor (mi script no las abrió; no las revisé), menú "More" de las cards, plan con IA, flujo de compartir, estados de error y vacío reales, OTP y diálogos de passkey, y los correos del IDP.

**Efecto sobre el plan:** las fases 1-3 (fundaciones, landing, vista de ciudad) se mantienen y ganan peso: la marca, el mapa y la jerarquía de la vista de ciudad son los puntos más débiles. La Fase 4 pasa de "crear modo en viaje" a "rediseñar el modo en viaje y el dashboard existentes". El IDP no necesita rediseño, solo alinear marca y copy.

---

## 1. Nivel estratégico (paradigma)

### 1.1 El mapa es el héroe equivocado
Hoy: página de ciudad = cabecera + chips de días + mapa pequeño + lista larga de días (~4100 px de scroll en desktop) + widgets de clima/noticias/eventos.
Problema: es un **documento con un mapa pegado**, no una experiencia de itinerario. En desktop, la lista ocupa 1 columna estrecha dentro de un contenedor blanco y el resto es vacío gris.

Propuesta de paradigma: **mapa + línea de tiempo como un solo espacio de trabajo** (patrón Wanderlog / Airbnb / Apple Maps):
- Desktop: layout 2 paneles. Izquierda (40%) = itinerario por día, scroll propio. Derecha (60%) = mapa sticky a pantalla completa. Hover en una actividad resalta el marcador y viceversa.
- Mobile: mapa a pantalla completa con *bottom sheet* arrastrable (3 estados: peek / half / full) que contiene el itinerario del día. Es el patrón nativo que el usuario ya conoce de Google Maps/Uber.

### 1.2 Producto con dos identidades sin resolver
Conviven: (a) una demo/itinerario personal de Japón 2026 y (b) una plataforma genérica "Travel Planner" con cuentas, edición, IA, presupuesto, colaboración. La landing dice "Travel Planner — Your next trip, perfectly planned" (genérico) pero la demo es Japón. Ni una ni otra tiene personalidad.
Decisión de negocio necesaria: ¿es un *planner genérico* o *la mejor herramienta para armar viajes a Japón*? Si es lo segundo (recomendado: nicho claro, contenido propio, diferenciación), toda la identidad visual y el copy se pueden apoyar en estética japonesa contemporánea (editorial, mucho aire, tipografía grande, rojo/ink), no en estética "app SaaS azul Apple".

### 1.3 Identidad prestada
La paleta (`#0071e3`, `#f5f5f7`, `#1d1d1f`, iconografía y botones) es literalmente la de apple.com. Funciona como base neutra, pero no da marca. Cualquier usuario la percibe como "plantilla".

### 1.4 La regla de "esquinas cuadradas" es una buena decisión mal ejecutada
`--jp-radius: 0` puede ser un rasgo de identidad fuerte (editorial/brutalista suave, muy Japón: grillas, sellos *hanko*, tipografía en bloque). Hoy no se percibe como intención sino como falta de acabado, porque todo lo demás es genérico (bordes grises de 1 px, sombras nulas, botones planos). Recomendación: **mantenerla** y hacerla deliberada: reglas de línea (1 px sólidas en tinta), tipografía con carácter, bloques de color plano, sombras duras o ninguna. Una esquina recta con tipografía display fuerte se ve de autor; con Inter 14 px gris se ve de borrador.

---

## 2. Nivel de sistema visual

### 2.1 Tipografía (mayor palanca de mejora)
Hoy: Inter en todo, pesos 400-700 (cuerpo 16 px en vivo), escala 12-32 px (`--jp-text-3xl: 32px` es el máximo; el hero usa clamp hasta 56).
Problemas:
- Un solo typeface y escala tímida = todo pesa igual. En la vista de ciudad, título "Tokyo" 28 px vs. actividad 14 px vs. etiqueta: jerarquía débil.
- Metadatos y etiquetas en 12-13 px; subir el mínimo a 13-14 px.
- Textos secundarios `#6e6e73` sobre blanco: pasan AA por poco, pero muchos metadatos (12 px) se ven débiles.
Propuesta:
- Par tipográfico: **display** (nombres de ciudad, hero, números grandes) + **texto**. Opciones sobrias: Instrument Serif / Fraunces (editorial, cálido) con Inter o Geist para UI; o una grotesca con personalidad (Space Grotesk, Satoshi) si se prefiere tech. Incluir fuente CJK (Noto Sans JP) para los nombres en kanji: 東京 grande como elemento gráfico es el recurso visual más barato y más potente del proyecto.
- Escala fluida con `clamp()` y ratio 1.25: display 48-96 px, h1 36-48, h2 24, cuerpo 16, meta 13. Cuerpo mínimo 16 px.
- `font-variant-numeric: tabular-nums` en horas, fechas y contadores (hoy el countdown "136 / 00 / 44" baila).
- Variable fonts (1 archivo) en lugar de 4 pesos x 2 subsets = 8 archivos.

### 2.2 Color
- Pasar de "gris Apple + azul" a una paleta con **un acento de marca** + neutros cálidos. Ejemplo: papel `#FAF8F4`, tinta `#14110F`, acento *shu* (rojo bermellón) `#D7381E` o *ai* (índigo) `#1F3A5F`. Un solo acento usado con disciplina.
- Los 8 colores de marcador (rojo, naranja, amarillo, verde, cian, azul, violeta, rosa) son la parte más ruidosa de la UI: en la vista de ciudad cada día es un color y las pastillas saturadas compiten con el contenido. Propuesta: **color por ciudad** (no por día), tonos desaturados/tintados, y el día se distingue por número/forma. Reduce ruido y baja el riesgo de daltonismo.
- Dark mode: hoy es negro puro `#000` + superficies `#1c1c1e` (look iOS). Mejor `#0E0E10`-`#16161A` con borde sutil, evitar contraste excesivo que cansa en texto largo.
- Definir tokens semánticos (surface, surface-2, ink, ink-muted, line, accent, accent-ink) en lugar de ~60 variables específicas; hay duplicación (`--jp-surface`, `--jp-surface-raised`, `--jp-surface-subtle` son iguales en light).

### 2.3 Espaciado, grilla y layout
- Contenedor 1200 px blanco sobre fondo gris con marco: se ve como una "tarjeta de página" flotando. Se pierde el ancho útil y el borde crea sensación de app embebida. Proponer *full-bleed* con márgenes fluidos y secciones que respiran (padding vertical 96-160 px en landing).
- Escala de espaciado de 8 puntos con saltos mayores (hoy llega a 32 px; faltan 48/64/96/128).
- Grilla de 12 columnas en desktop; cards del dashboard dejan huecos enormes (una sola card "In progress" ocupa 1/3 de ancho y el resto queda vacío).

### 2.4 Imagen y gráfica
- No hay fotografía de destinos. El hero usa una imagen desenfocada al 18% de opacidad: literalmente se ve gris vacío. Es el desperdicio más grande: se paga el costo del asset y no se muestra.
- Las cards de viaje usan gradientes aleatorios con una letra inicial (F, S, T K O H T). Es un placeholder que quedó como solución final.
Propuesta: fotografía editorial por ciudad (Unsplash/propia, AVIF, con `object-position` y LQIP/blurhash), a sangre. Para viajes de usuario sin foto: portada generada desde la primera ciudad + patrón gráfico (seigaiha, asanoha) en lugar de gradientes.

### 2.5 Iconografía, bordes, elevación
- Iconos de contorno 24 px consistentes: bien. Mantener, pasar a un set coherente (Lucide/Phosphor) con trazo 1.5 px.
- Bordes de 6-10 % de opacidad: casi invisibles; la separación entre bloques depende de fondos blancos sobre gris. Usar líneas de tinta definidas o espacio, no ambos a medias.
- Sin sombras (`--jp-shadow-sm: none`): coherente con lo plano, pero el modal/sheet necesita elevación clara.

### 2.6 Movimiento
Casi inexistente (transición de fondo 0.4 s, parallax leve en el hero). Un sistema mínimo de motion da sensación de calidad: *view transitions* entre páginas (el sitio es MPA, la API `@view-transition` es gratis), transición compartida tarjeta -> cabecera de viaje, entrada escalonada de listas, sheet con spring, respeto a `prefers-reduced-motion`.

---

## 3. Nivel de página

### 3.1 Landing
Observado:
- Desktop: ~700 px de vacío gris antes del título; la imagen no se ve; el CTA es un botón azul pequeño. Debajo, demo con contador + mapa + cards de ciudades.
- Mobile: (corregido) en vivo el título aparece a ~300 px; el hero es solo texto sobre gris, sin imagen ni producto a la vista: above the fold no muestra qué hace la app.
- Doble CTA "Sign up" azul en navbar y en hero, más "Sign in" y "View demo" (la acción de menor fricción está relegada a link subrayado).
- Contador "136 días" aparece sin contexto ni lugar en la jerarquía.
Propuesta:
- Hero a sangre con foto real, titular grande (display), una frase, **un** CTA primario ("Armá tu viaje") y un secundario ("Ver ejemplo: Japón en 30 días"). Debajo, un mockup/video corto del producto (mapa + itinerario) y 3 bloques de valor.
- Prueba social/contenido: itinerario ejemplo "Japón 30 días" navegable sin registro (hoy está, pero escondido).
- Lo que el usuario debe entender en 5 segundos: qué es, para quién, qué hago ahora.

### 3.2 Navegación y cabecera
- Desktop: (corregido, ver 0b) ya hay una sola barra. Pendiente: buscador expandible con `Cmd/Ctrl+K` y el tema fuera de la barra principal.
- El logo es un icono de casa + "Home": no hay marca. Necesita wordmark.
- Mobile: barra superior con solo el título + toggle de tema, y bottom nav de 4 pestañas. Bien el patrón; mejorar: el toggle de tema no debe ocupar la barra principal (mover a ajustes/cuenta), el título debería ser contextual (nombre del viaje/ciudad), y el item activo con indicador más claro que un fondo azul tenue.
- "Dark" como botón con texto en desktop: pasar a icono/segmentado en ajustes.

### 3.3 Vista de ciudad (pantalla central del producto)
- Lista de actividades: filas idénticas, con dos botones de icono (mapa, ruta) repetidos en cada fila: 2 icon-buttons x 30 filas = ruido visual masivo. Mover a un menú contextual o revelar en hover/expand; la acción principal de la fila debe ser "abrir detalle".
- Actividades sin coordenadas (Ginza, Harajuku) quedan sin acciones y sin explicación: parecen rotas. Mostrar estado ("sin ubicación") o resolver la ubicación.
- Sin horarios visibles salvo en notas ("Reserved 19:00" como texto gris). El tiempo es el eje de un itinerario: debe ser columna/línea de tiempo visible (hora a la izquierda, conector vertical, duración, traslado entre puntos).
- Faltan los traslados (cuánto se tarda de A a B, en qué tren). Es el dato de más valor en Japón y hoy no es protagonista.
- Chips de días arriba + secciones de días abajo: duplicación de navegación sin *scroll-spy*. Hacer chips sticky que sigan el scroll.
- Widgets de clima/noticias/eventos al fondo de la página: relleno de bajo valor, en mobile ocupan 2-3 pantallas de scroll con "Headline 1…" y bloques vacíos. Mover clima a un chip pequeño en la cabecera del día (icono + temp), eliminar o colapsar noticias/eventos.
- Estados de error visibles ("Weather unavailable right now" en rojo) en la vista principal: fallar en silencio y mostrar el widget solo cuando hay datos.

### 3.4 Dashboard "My Trips"
- Saludo "Hello, Test" + botón "+ New Trip" bien. Pero las secciones (In progress, Upcoming, No dates, Past) en grillas con muchos vacíos y una card = 1/3 de ancho.
- Cards: portada con gradiente + letra, y debajo 4 niveles de texto, barra de progreso verde, contadores ("0 cities 0 days 0 places"), botón "Edit" solitario. Es denso y plano a la vez. La card entera debería ser el enlace; "Edit" va en menú "...".
- (Corregido, ver 0c) el estado "en curso" ya tiene banner y vista "Today in...". Falta rediseñarlos y quitar la duplicación banner / sección "In progress".
- Datos basura de test (textos largos sin cortar "Supercalifragilistic…", viaje en 2031) revelan falta de límites: aplicar `line-clamp` consistente y validar longitud en la creación.
- "Dates not set yet" y "No dates yet" repetidos.

### 3.5 Editor (mobile)
Es la pantalla más compleja y la más sobrecargada: tabs principales (Plan / Map & preview) + sub-pasos (1 Trip, 2 Route, 3 Share, 4 Budget) + breadcrumb + "All destinations" + detalles de ciudad colapsables + chips de días + "Day 2 · Day 2" (título duplicado) + "Day options" + filas con handle, marcador, título, hora, badge, "Details", "More".
- 4 niveles de navegación en 400 px de ancho.
- Filas con 5 elementos interactivos en una línea; botones tapados ("teamLab Planets with a ra…", "General a…" truncados).
- Wizard 1-2-3-4 + tabs: elegir un modelo (tabs o pasos).
- Etiqueta "Changes save automatically" con cuadrado gris: estado de guardado poco legible; usar un indicador discreto (check + "Guardado hace 2 s").
Propuesta: editor como **lista de actividades en bottom sheet sobre el mapa**, edición in-place al tocar una fila (sheet de detalle), arrastrar para reordenar con haptic, "+" flotante para agregar. Compartir y presupuesto en un menú, no como pasos.

### 3.6 Estados vacíos, carga y error
- Skeletons estáticos sin shimmer (por regla): correcto para CLS, pero los bloques grises planos se leen como "roto". Un pulso muy sutil (opacity 0.6->1) con `prefers-reduced-motion` es estándar y mejora la percepción; revisar la regla.
- Estados vacíos sin ilustración ni siguiente paso claro. Cada vacío debe tener título, una línea y un CTA.

---

## 4. Nivel de interacción y mobile

- **Área táctil**: tokens definen 44 px, pero en el editor hay botones de ~30 px y handles de 20 px. Auditar todos los targets.
- **Gestos**: bottom sheet con arrastre, swipe entre días, pull-to-refresh en dashboard, long-press para reordenar.
- **Mapa en mobile**: en la vista de ciudad el mapa ocupa ~280 px fijos y empuja el contenido; el scroll sobre el mapa captura el gesto (scroll trap). Usar `gestureHandling` ("dos dedos") o mapa a pantalla completa con sheet.
- **Safe areas** y teclado: ya hay tokens, bien. Verificar `viewport-fit=cover` en todas las páginas.
- **Búsqueda**: abrir como paleta de comandos / sheet con resultados agrupados (ciudades, lugares, días) y recientes.
- **Feedback**: toasts consistentes, estados `:active` con respuesta inmediata, optimistic UI al agregar/mover.

---

## 5. Nivel de detalle menor (lista de pulido)

1. Títulos duplicados: "Day 2 · Day 2".
2. "Dates not set yet" / "No dates yet" repetidos en la misma card.
3. Contadores "0 cities 0 days 0 places" -> ocultar si 0 o reemplazar por "Empezá agregando una ciudad".
4. Mezcla de idiomas en la UI (inglés con textos del usuario en español, "Language / Idioma"): definir idioma por defecto según navegador y respetarlo en toda la UI; selector de idioma en cuenta, no en el footer.
5. Capitalización inconsistente ("My Trips", "New Trip", "Sign up" vs. "Copy public link").
6. Formato de fechas: "22 Feb – 1 Mar" / "Feb 22 – Mar 1, 2026" / "Sun 22" / "6 Oct 2026 – 13 Oct 2026": unificar con `Intl.DateTimeFormat` y rangos abreviados.
7. Marcadores con número sobre fondos amarillo/cian con texto oscuro y otros con texto blanco: ok por contraste, pero visualmente inconsistente; unificar con fondo tintado + borde.
8. Línea punteada violeta de "Options/Optional": solo se entiende con la etiqueta; sin ella parece error de foco. Usar un patrón claro (tarjeta "Opción A / B" con selector).
9. Barra de progreso verde (`--jp-success`) usada como decoración; reservarla para estados de éxito.
10. Botón "Edit" sin icono ni jerarquía; "Sign in" sin diferenciar de "Cancel" (ambos outline gris).
11. Favicon/íconos PWA y `theme-color` coherentes con la nueva paleta.
12. Hover/focus: el anillo de foco azul 2 px es correcto para accesibilidad; mantener y pasarlo al color de marca.
13. Footer solo con "Privacy"; añadir contacto, versión y estado offline.
14. Atribución del mapa (Leaflet | OpenStreetMap) legible y no tapada por controles.
15. Tiles: los proveedores gratuitos de OSM sin estilo se ven genéricos; usar un estilo sobrio (p. ej. MapLibre con estilo claro/oscuro propio, vector tiles) que haga que el mapa *pertenezca* a la marca. Hoy el mapa es la pieza visualmente más ajena.
16. Imprimir (`print.css`): ya existe; convertirlo en un entregable bonito (PDF del itinerario) = feature con valor real.

---

## 6. Qué conservar (no tocar)

- Accesibilidad rigurosa (contrastes calculados, foco visible, targets, `prefers-*`).
- Rendimiento: AVIF/WebP, preloads, fuentes self-hosted con fallback ajustado, CLS bajo presupuesto.
- Arquitectura MPA ligera + PWA offline: ventaja real para uso en viaje sin señal.
- Tests de UI automatizados como red de seguridad del rediseño (hay que actualizarlos junto con las reglas).
- Dark mode y tokens: la base existe; se re-skinea, no se rehace.

---

## 7. Propuesta de dirección visual

**Nombre de trabajo: "Editorial Minimal".** Referencias: Are.na, Linear (rigor), Kinfolk/Monocle (editorial), Airbnb Experiences (fotografía), Apple Maps (bottom sheet), Wanderlog (lógica de planificación).

- Papel cálido + tinta + **un** acento bermellón. Neutros con subtono cálido.
- Tipografía display con carácter + grotesca de texto + kanji como gráfica.
- Fotografía a sangre, tratamiento consistente (grano leve o duotono para portadas generadas).
- Esquinas rectas conservadas, líneas finas de tinta, retícula visible, números grandes (día 03, 東京).
- Mucho aire, pocos elementos por pantalla, una acción primaria por vista.
- Mapa con estilo propio (monocromo cálido, marcadores como sellos cuadrados).
- Motion discreto y con propósito (view transitions, sheet con spring).

---

## 8. Plan de acción

Cada fase se entrega en CLs pequeños, con capturas antes/después en `docs/design/` y actualización de `docs/practices/ui-standards.md` en el mismo commit (regla del repo).

### Fase 0 — Decisiones (1 semana, sin código)
- Definir posicionamiento: ¿planner genérico o especialista Japón? (impacta copy, imágenes y paleta).
- Moodboard + 3 pantallas en alta fidelidad (landing, ciudad desktop, ciudad mobile) en Figma. Validar con 5 usuarios reales (test de 5 segundos en la landing; tarea "encontrá qué hacés el martes a la tarde").
- Métricas base: conversión landing -> signup/demo, tiempo hasta primer viaje creado, tasa de abandono en el editor, Lighthouse, INP.

### Fase 1 — Fundaciones (1-2 semanas)
- Refactor de tokens a capa semántica (surface/ink/line/accent) + escala tipográfica fluida + escala de espaciado ampliada. Sin cambio visual todavía, solo estructura.
- Nuevo par tipográfico (variable fonts, subset + kanji), `tabular-nums`, cuerpo 16 px.
- Nueva paleta light/dark detrás de un flag (`data-skin="v2"`), siguiendo el principio de `docs/practices` de versionar y poder volver atrás.
- Actualizar tests de contraste de marcadores y reglas de UI.

### Fase 2 — Landing y navegación (1-2 semanas) [mayor impacto/costo]
- Hero fotográfico, un CTA primario, demo destacada, secciones de valor.
- Navbar única, wordmark, buscador `Cmd/Ctrl+K`, tema a ajustes.
- Mobile: hero con imagen y producto visibles en el primer pantallazo, nav inferior pulida.
- Medir: conversión landing -> demo/signup.

### Fase 3 — Vista de ciudad/itinerario (2-3 semanas)
- Layout 2 paneles en desktop (lista + mapa sticky) y bottom sheet en mobile.
- Línea de tiempo con horas, traslados y duración; acciones por fila en menú contextual; estados "sin ubicación".
- Chips de días sticky con scroll-spy; clima como chip por día; quitar noticias/eventos o plegarlos.
- Mapa con estilo propio y marcadores nuevos (color por ciudad).
- View transitions entre páginas.

### Fase 4 — Dashboard y modo "en viaje" (1-2 semanas)
- Rediseñar el banner "en curso" y la vista "Today in..." existentes (hoy funcionales pero sin jerarquía), sin duplicar banner y sección.
- Cards con portada fotográfica/generada, card completa clicable, menú "...".
- Estados vacíos con ilustración y CTA; límites de texto.

### Fase 5 — Editor (2-3 semanas)
- Simplificar navegación (un solo modelo), edición in-place, sheet de detalle, reordenar con gestos, indicador de guardado.
- Auditoría de targets táctiles y teclado.

### Fase 6 — Pulido y cierre (1 semana)
- Lista de detalles de la sección 5, copy y consistencia de idioma/fechas.
- Regresión visual automatizada (Playwright screenshots light/dark x 390/1280), Lighthouse, accesibilidad axe.
- Retirar el skin v1.

Estimación total: 8-12 semanas con una persona full-time (menos si se limita a Fases 1-3, que concentran ~80% del efecto percibido).

### Quick wins (se pueden hacer ya, 1-3 días)
1. Hero: mostrar la foto real (hoy casi invisible por el velo) y un único CTA primario.
2. Mapa con estilo base sobrio (tiles claros desaturados) y agrupación de marcadores.
3. Escala tipográfica mayor para títulos (el cuerpo ya es 16 px).
4. Quitar los dos icon-buttons por fila (menú o hover) en la lista de actividades.
5. Ocultar widgets de clima/noticias/eventos cuando no hay datos; eliminar noticias/eventos de la vista principal.
6. Card "En viaje" destacada en el dashboard.
7. Arreglar "Day 2 · Day 2" y contadores en cero.

---

## 9. Riesgos y consideraciones

- **Reglas propias del repo** (cuadrado, sin emojis, skeletons estáticos): propongo conservar las dos primeras y revisar la tercera. Si se cambia una regla, actualizar `ui-standards.md` y los tests que la protegen en el mismo commit.
- **Peso de imágenes y rendimiento**: la fotografía a sangre exige AVIF responsive + `fetchpriority` (ya hay infraestructura) para no regresar LCP/CLS.
- **Licencias**: fotos (Unsplash/propias) y fuentes (OFL) con atribución en el repo.
- **Tiles y mapa propio**: pasar a vector tiles implica proveedor (MapTiler/Protomaps self-host). Protomaps encaja con el modelo self-hosted y offline del proyecto.
- **Alcance**: rediseñar sin validar con usuarios es el mayor riesgo; la Fase 0 es barata y evita rehacer.
