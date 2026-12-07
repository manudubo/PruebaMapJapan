# V4-03: planner genérico para cualquier lugar

Estado: implementado en la rama `wp/v4-03-planner` (parte 1, UI y copy) y nota de diseño (parte 2, sin implementación). Fecha: 2026-12-06.
Origen: `00-research-and-audit.md` secciones 3.5, 8 ("Planner con IA") y 9 (planner genérico) y la decisión del dueño: el planner debe servir
para cualquier lugar del mundo, solo opciones gratuitas o de código abierto, calidad primero.

Etiquetas: VERIFICADO = leído o ejecutado en este repo en esta rama; MEDIDO = visto en producción por la auditoría (sección 8);
SUPUESTO = inferencia mía; NO VERIFICADO = no pude confirmarlo.

## 1. Qué cambió

### 1.1 Sesgo Japón y Asia fuera del planner y del copy cercano

| Dónde | Antes | Ahora |
|---|---|---|
| `modules/ai/tastes.ts` y catálogo `ai.tastes.culture` | "Culture and temples" / "Cultura y templos" | "Culture and history" / "Cultura e historia" |
| Ejemplo del pedido (`ai.setup.promptPlaceholder`) | "A food and temples trip around Kyoto and Osaka..." | "A food and culture trip around Lisbon and Porto with one quiet day" |
| Nota de ruta (`ai.route.notePlaceholder`) | "3 days in Kyoto and fewer in Osaka" | "3 days in Lisbon and fewer in Porto" |
| Nombre del viaje (`create.namePlaceholder`, `editor.trip.namePlaceholder`) | "e.g. Japan 2027" / "e.g. Japan 2026" | "e.g. Summer in Portugal" |
| Buscador de lugares (`editor.city.addPlaceholder`) | "Search a temple, restaurant, station..." | "Search a museum, restaurant, station..." |
| Otros ejemplos del editor | "Temples and tea", "Kyoto", "Japan or JP", "Ramen dinner" | "Old town and markets", "Lisbon", "Portugal or PT", "Dinner out" |
| Textos "como la demo de Japón 2026" | nombraban la demo | "como el viaje de demostración" |

Se dejó a propósito, por ser datos reales o fuera del alcance pedido: la demo Japan 2026 (`src/data/*`, `site.ts`, mapas), el widget "Japan {time}"
de la vista Hoy, la moneda sugerida JPY para viajes a Japón (lógica, no copy), el campo de número de transporte ("Hikari 503", formulario de
transporte: fuera de este paquete).

Los ids de las preferencias: el valor `Culture and temples` solo vive en la sesión del planner y en el prompt (no se persiste en ningún lado:
VERIFICADO con `grep` en `frontend`, `backend` y `tests`), así que no hizo falta migración. Si algún día se persiste, ese valor ya es "Culture and history".

Guardia nueva: `frontend/tests/ai-planner-generic.test.ts` falla si el catálogo del planner (en y es), la lista de gustos o los ejemplos del editor
vuelven a nombrar Japón, Asia, templos o ciudades japonesas.

### 1.2 Defectos medidos en producción

1. Contador de preguntas incoherente ("Question 1 of 4" y luego "Question 5 of 5"). Causa (VERIFICADO en `modules/ai/carousel.ts`): el total contaba las
   preguntas visibles hasta ese momento, así que cada respuesta que desbloqueaba una pregunta de seguimiento (`showIf`) lo subía. Ahora el total es el
   número de preguntas principales y no cambia nunca; un seguimiento lleva el número de su pregunta madre y dice "Question 2 of 4, follow-up".
   Test: `ai-planner-generic.test.ts` (secuencia 1/4, 2/4, 2/4 seguimiento, 2/4 seguimiento, 3/4, 4/4) y `ai-carousel.test.ts`.
2. Campo "Anything you must see?" diminuto (~180 px) y sin estilo. Causa: el input de texto de la tarjeta de pregunta (y el del nombre de hotel) estaba
   fuera de `.form-group`, que es donde `core.css` da estilo a los campos. Ahora usa la clase compartida `.input` (ancho completo, borde, foco) con la altura
   de control `--jp-control-h`.
3. Fechas ISO con guiones sueltos. Las paradas ("2026-04-04 - 3 nights"), el resumen del borrador y el encabezado de cada día usaban la fecha ISO cruda. Ahora
   usan `formatRange` y `formatDay` (Intl, idioma de la página, como el resto de la app): "1 Apr 2026 – 4 Apr 2026 · 3 nights",
   "Sat 4 Apr: Old town". El separador " - " del texto es "·". Una etiqueta de día que el modelo deja con un separador colgando ("Shinjuku -")
   se limpia en el borde (`tidyLabel` en `draft.ts`, y otra vez al mostrar).
4. "Drafting in the background. 0 of 2 stops finished." quedaba bajo la barra de botones. Causa: la barra de acciones es `position: sticky` y se desborda sobre el
   padding del diálogo; lo que sigue al formulario queda en parte debajo de ella. La línea de estado pasa a estar dentro del formulario, encima de la barra,
   con `role="status"`; y lo que sigue a un formulario (los enlaces "Skip all questions", "Cancel") empieza debajo del desborde.
5. Extra por la regla de `ui-standards.md`: los esqueletos del planner tenían un brillo animado (`ai-shimmer`). Ahora son bloques estáticos.

### 1.3 Primera pantalla: primero el viaje, después la conexión

Antes (MEDIDO): proveedor + clave + "Remember my key" + párrafo de seguridad, y recién después "What kind of trip do you want?".
Ahora el orden es:

1. la pregunta del viaje (descripción), los días y el primer día en palabras;
2. una fila plegada "AI connection: {estado}" que siempre dice en palabras cómo está la conexión ("not set up yet. Add your API key to plan.",
   "Google AI Studio (Gemini), key ready in this tab only.", "..., key saved on this device."); dentro: proveedor, clave, "Remember my key", clave
   guardada y "Forget key";
3. el aviso de qué sale del dispositivo ("Your trip details and preferences go to {provider}. Your key goes only to {provider}, never to TravelMap..."),
   siempre visible, fuera del pliegue;
4. "More options" (ritmo, primer día, modelo) y los botones.

Si falta la clave al pulsar "Plan my trip", la fila se abre sola, enfoca el campo y muestra el error. "Forget key", "Use a different key" y el
error de la prueba de conexión también la abren.

Propiedades de seguridad del diseño BYOK (`AI-ITINERARY-BYOK.md`) que no cambian (VERIFICADO leyendo el código y los tests `ai-remember.test.ts`):
la clave solo va al proveedor elegido, vive en la memoria de la pestaña salvo opt-in explícito (casilla apagada por defecto, con su texto sobre quién
podría leerla); aviso de honestidad ("Places can be wrong or closed", cada lugar "Unverified", enlace "Check on Google Maps"); vista previa editable antes
de aplicar; "Discard draft"; nada se guarda hasta "Save as new trip"; el contenido del modelo entra al DOM solo con `textContent`.

## 2. Nota de diseño: planner en capas, genérico (sin implementar)

Objetivo: que "planear un viaje" funcione en cualquier país, sin clave, sin costo por uso, y que la IA sea una mejora opcional. Hoy el planner
es 100 % LLM del usuario (BYOK): sin clave no hay nada.

### 2.1 Capa 0: núcleo determinista, sin clave

Entrada: destinos (ciudad, país, fechas) que el usuario ya puede elegir con el buscador existente, y gustos (los chips de `tastes.ts`), ritmo y días.

1. Geocodificar el destino: ya existe (`/api/geocode`, Nominatim con límite 1 req/s y caché, VERIFICADO en `backend/src/routes/geocode.ts`).
2. Candidatos de lugares: ya existe `/api/suggestions` (Wikidata SPARQL, hasta 10 atracciones, caché 24 h, silencia errores; VERIFICADO en
   `backend/src/routes/suggestions.ts`). Falta ampliarlo: más candidatos por radio, categoría (museo, parque, mercado, mirador...) mapeada a los
   gustos, y comida/café desde OpenStreetMap (Overpass o los datos de Nominatim). SUPUESTO: Wikidata cubre bien monumentos y poco restaurantes; para
   comida hace falta OSM. Ninguna de las dos fuentes da horarios fiables, así que el plan lo dice.
3. Agrupar por cercanía: un clustering simple (k-means en el plano, o por celdas) con k = días; un día = un grupo compacto. Barato y explicable.
4. Ordenar dentro del día: vecino más cercano con mejora 2-opt (heurística TSP clásica; para 4 a 8 paradas por día es instantáneo en el navegador,
   sin dependencias).
5. Tiempos de traslado: un router libre. Opciones: OSRM público de FOSSGIS o Valhalla; OpenRouteService con nivel gratuito. Los públicos piden uso
   moderado (la sección 9 de la auditoría cita ~1 req/s de segunda mano: NO VERIFICADO en la fuente oficial). Plan: llamar desde el backend con caché y
   límite como el geocodificador, tabla de duraciones por día (una sola petición `table` por día), y si falla, estimar con distancia haversine y
   velocidad por modo, marcándolo como estimado.
6. Salida: el mismo `TripDraft` que ya valida `modules/ai/draft.ts` (mismos límites, mismas comprobaciones de `placeScope`), así que la vista previa, la
   edición y "Save as new trip" son los de hoy. Cada lugar sale "Unverified" con el enlace de Google Maps, como ahora.

Por qué primero esta capa: funciona offline-friendly para lo ya cacheado, no manda datos del usuario a terceros más allá de las consultas de lugar que
ya hace el editor, es instantánea y reproducible, y vale en cualquier país donde Wikidata/OSM tengan datos (cobertura desigual: SUPUESTO, a medir en
ciudades chicas).

### 2.2 Capa 1: "Mejorar con IA" (opcional)

Se ofrece sobre un borrador ya hecho por la capa 0, nunca como requisito:

- Proveedor local primero: Prompt API de Chrome (Gemini Nano en el dispositivo) cuando existe. Detección de características, no de navegador:
  `'LanguageModel' in self` y `LanguageModel.availability()`. Gratis y privado, salida con esquema JSON. Limitada a escritorio con requisitos de
  hardware (la sección 9 de la auditoría lo documenta con fuentes; no probado aquí). No hay código de Prompt API en el repo hoy (VERIFICADO con `grep`).
- Si no está: BYOK actual (Gemini, OpenAI, OpenRouter), con la fila de conexión de esta rama; OpenRouter con OAuth PKCE sigue siendo el añadido
  previsto en el diseño BYOK.
- Qué hace la IA: reescribir etiquetas y notas del día, proponer sustituciones y qué sacar si el día está sobrecargado; no inventa el itinerario
  desde cero. Esto acota el riesgo de lugares inexistentes, porque las paradas vienen de datos abiertos y la IA solo reordena y redacta.
- Siempre con vista previa: el resultado se muestra como diferencia contra el borrador de la capa 0 (qué cambió y por qué) y se aplica o se descarta.
  Deshacer: se conserva el borrador anterior en memoria durante la sesión del diálogo y un botón "Undo improvements" vuelve a él; hasta "Save" nada sale
  del navegador (igual que hoy).
- Mismas reglas de confianza que el BYOK: salida del modelo = entrada no confiable, `textContent`, validación con los mismos esquemas, límites de tamaño,
  sin enlaces ni HTML.

### 2.3 Capas 2 y fuera de alcance

WebLLM (WebGPU) y un modelo abierto en el servidor del dueño quedan evaluados en la auditoría (secciones 9, C y D) y no se recomiendan como camino
principal; no se tocan aquí.

### 2.4 Pasos sugeridos si el dueño dice sí

1. Extraer de `aiPlanner.ts` una interfaz `PlanSource` (entrada: pedido; salida: `TripDraft` + avisos) con dos implementaciones: `deterministic` y `llm`.
   Hoy la lógica de etapas está dentro de `StagedSession` y de la página (1726 líneas): primero separarla, sin cambiar comportamiento.
2. `/api/suggestions` con radio, categorías y OSM; tests de contrato.
3. Agrupado + TSP en un módulo puro con tests (sin red).
4. Tiempos de traslado con caché en el backend y respaldo haversine.
5. Pantalla: la capa 0 es el camino por defecto ("Plan my trip" sin clave), y "Improve with AI" aparece en la vista previa.
6. Presupuesto de bundle: el módulo es chico y va en el mismo chunk perezoso del planner (SUPUESTO; medir antes de fusionar).

## 3. Qué verifiqué y qué no

Verificado en esta rama:
- `npm run typecheck` y los tests unitarios del planner (`frontend/tests/ai-*`, `dashboard-es`): ver el resultado final en el mensaje del commit y en el informe.
- Orden del DOM de la primera pantalla, estado de la fila de conexión, apertura automática por error, contador, fechas, ausencia de sesgo, por tests
  unitarios nuevos (`ai-planner-generic.test.ts`, `ai-remember.test.ts`, `ai-carousel.test.ts`).
- Que ningún valor de gustos se persiste (búsqueda en el repo).

No verificado:
- Los specs de Playwright (`tests/e2e/ai-planner-flow.spec.ts`, `mobile-ai-planner.spec.ts`) están actualizados a mano para la fila de conexión plegada y el
  brillo ya estático, pero no se ejecutaron: este entorno no tiene los navegadores de Playwright. Hay que correrlos en CI.
- Capturas a 390/768/1280/1920 y modo oscuro (`ui-review`, `ui-layout-lint`): no hechas. El defecto de la línea oculta tras la barra se arregló por
  causa (la línea ya no está detrás de la barra), no por captura; confirmarlo a ojo.
- Que el campo de texto tenga el aspecto correcto en producción (se usa la clase compartida; no hay captura).
- Todo lo de la sección 2 es diseño: cobertura real de Wikidata/OSM por país, límites de OSRM/Valhalla públicos, disponibilidad de la Prompt API
  en los navegadores de los usuarios y calidad de Gemini Nano para esta tarea no se probaron.
- Textos en español revisados por mí, sin revisión de hablante nativo.
