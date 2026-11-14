# 02 - Benchmark de lideres para la UX mobile v2

Fecha de acceso de todas las fuentes: 2026-11-13. Rama: `docs/mobile-ux-v2-plan`. Autor: agente de investigacion "leader benchmark".
Alcance: investigacion web. No se probo ningun producto en dispositivo; todo lo que no pude verificar en una fuente se marca **[no verificado]**. Las puntuaciones de la seccion 4 son **estimacion mia a partir de la investigacion**; otro agente mide nuestra app.

Reglas propias que condicionan toda adopcion (`docs/practices/ui-standards.md`): esquinas cuadradas (`--jp-radius: 0`), sin emojis (SVG inline o palabras), nunca comunicar estado solo con glifo o color. Cada patron indica el conflicto, si lo hay. Punto de partida: la fase 1 (`docs/design/mobile-enhancement/HANDOFF.md`) ya dejo barra inferior de 4 destinos, `Sheet` sobre `<dialog>`, busqueda a pantalla completa, editor con menu "More" (alternativa por boton a arrastrar, WCAG 2.5.7), mapa `clamp(240px, 45svh, 480px)`, PWA con precache en dos niveles.

---

## 1. Eleccion de lideres y justificacion

### 1.1 Lider primario: Wanderlog (iOS / Android / web)

Por que es el mas cercano a nuestro producto:
- Mismo modelo mental: viaje con dias, lugares con pin en mapa, lineas entre paradas del dia, tiempos y distancias entre lugares, presupuesto, colaboracion y compartir. Su ficha de App Store describe pines sobre mapa con lineas en orden de visita, optimizador de ruta y estimaciones de tiempo; invitar por correo o enlace con permiso editar/ver y "colaboracion en tiempo real como Google Docs" ([App Store, Wanderlog](https://apps.apple.com/us/app/wanderlog-travel-planner/id1476732439)).
- Madurez y escala: 4.9/5 con unas 36 000 valoraciones, version 2.228 (ficha consultada 2026-11-13; el anio de la fecha "Nov 4" no aparece en la ficha) [misma fuente].
- Es una app de planificacion colaborativa + mapa, justo la zona donde competimos, y su comparativa propia la describe con "el mapa al frente", colores por dia o categoria, reordenar por arrastrar ([Wanderlog vs TripIt, blog Wanderlog, 2024-11-26](https://wanderlog.com/blog/2024/11/26/wanderlog-vs-tripit)). Fuente interesada: es su propio marketing.

Limites de Wanderlog como referencia: es app nativa (haptica, gestos de plataforma, offline real) y nosotros PWA; su centro de ayuda devuelve 403 a mi herramienta (`help.wanderlog.com/.../Move-a-place`), asi que los pasos exactos de reordenar los tome del resumen de un buscador, no del articulo **[verificacion parcial]**. No pude ver capturas ni probar la app; no se afirma nada sobre su anatomia visual (alto de la hoja, puntos de anclaje) que no este en texto citado.

### 1.2 Lideres secundarios (un patron fuerte cada uno)

| Referencia | Que se estudia | Estado de verificacion |
|---|---|---|
| Google Maps (listas guardadas) | Anadir lugar a lista, seleccion multiple, orden personalizado con asa, compartir ver/editar, quien anadio que | Verificado en ayuda oficial ([Google Maps Help, Create a list of places](https://support.google.com/maps/answer/7280933?hl=en)). "Trips" de Google Maps **[no verificado]** |
| TripIt | Modo en viaje, offline, un itinerario que "se arma solo" | Parcial: la web oficial dice acceso offline a itinerarios; terceros discrepan sobre Free vs Pro; la comparativa de Wanderlog dice que es Pro ([resultados de busqueda TripIt](https://www.tripit.com/uhp/pricing), [Wanderlog vs TripIt](https://wanderlog.com/blog/2024/11/26/wanderlog-vs-tripit)). Conflicto no resuelto |
| Airbnb | Flujos largos por pasos, mapa + hoja arrastrable | Solo fuentes terceras (tutorial React Native) para el patron mapa + hoja con puntos "peek, half, full"; la implementacion real de Airbnb **[no verificado]**. Novedades sociales de otono 2026 verificadas en prensa, irrelevantes para nuestro flujo |
| Apple Maps (Guias) | Crear guia, "Add to Guides" desde la ficha de lugar, editar quitando por seleccion | Verificado en [Apple Support, custom guides](https://support.apple.com/guide/iphone/organize-places-with-custom-guides-iph0a53d4d7f/ios). Reordenar guias **[no verificado]** |
| Notion / Linear mobile | Edicion de listas | **[no verificado]**: no tuve acceso a su documentacion (conectores sin autorizar); no se usan en el catalogo |

### 1.3 Guia de plataforma y web (normativa, no "lider de producto")

- Apple HIG, Sheets y Modality (version consultada con registro de cambios hasta 2026-03-24): [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets.md), [Modality](https://developer.apple.com/design/human-interface-guidelines/modality.md).
- Material 3 / Android adaptive: la pagina oficial de bottom sheets de m3.material.io **no se pudo leer** (renderizado por JS); usadas solo la guia oficial de [layouts canonicos](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts) y referencias de Android sobre el asa accesible. Lo que digo de "bottom sheet standard vs modal" viene de NN/g y de fuentes secundarias.
- NN/g: [Bottom sheets](https://www.nngroup.com/articles/bottom-sheet/), [Drag and drop](https://www.nngroup.com/articles/drag-drop/), [Skeleton screens](https://www.nngroup.com/articles/skeleton-screens/), [Mobile UX](https://www.nngroup.com/articles/mobile-ux/).
- W3C [WCAG 2.2, 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html).
- web.dev: [Patterns for promoting PWA installation](https://web.dev/articles/promote-install). WebKit: [Web Push for Home Screen web apps](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

---

## 2. Hechos verificados que sostienen el catalogo

1. HIG: la hoja iOS puede ser modal o **no modal**; la no modal deja actuar sobre la vista padre sin cerrarla (ejemplo: formato en Notes). Para un flujo complejo o largo, considerar alternativas a la hoja (pantalla completa). Mostrar una sola hoja a la vez. Un resizable lleva **grabber** (arrastrar o tocar para ciclar detents; funciona con VoiceOver). Detents del sistema: large y medium (~mitad). Soportar deslizar para cerrar; con cambios sin guardar, pedir confirmacion con action sheet. Cancel a la izquierda, Done a la derecha; no depender solo de Done ([HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets.md)).
2. HIG Modality: usar modalidad solo con beneficio claro, tareas cortas, evitar "una app dentro de otra app", titulo que nombre la tarea, forma obvia de cerrar, confirmar antes de perder datos, un modal a la vez ([HIG Modality](https://developer.apple.com/design/human-interface-guidelines/modality.md)).
3. NN/g bottom sheet: tipos modal, no modal y expandible; la no modal permite seguir paneando el mapa; incluir boton de cerrar visible (no depender del asa ni del swipe, que choca con gestos del sistema); soportar el gesto/boton Atras; no apilar hojas; contenido largo o complejo merece pagina completa; no elegirla "por alcance del pulgar" ([NN/g](https://www.nngroup.com/articles/bottom-sheet/)).
4. NN/g drag and drop: asa visible que no parezca hamburguesa ni kebab; en movil ofrecer alternativa por menu; elemento agarrado distinto (sombra, desplazamiento); los vecinos se apartan antes de soltar; haptica al agarrar y al pasar sobre destino; areas de soltar tolerantes; asas alcanzables por teclado; anunciar estado y posicion a lectores de pantalla; retardo corto para distinguir tap, swipe y agarre ([NN/g](https://www.nngroup.com/articles/drag-drop/)).
5. WCAG 2.5.7: toda funcion de arrastre debe poder hacerse con un solo puntero sin arrastrar; una lista ordenable puede ofrecer botones subir/bajar ([W3C](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)).
6. Google Maps listas: crear lista Privada o Compartida; anadir desde la ficha del lugar con "Save"; seleccion multiple por pulsacion larga; reordenar con "Customize list order" y arrastrar las cuatro lineas, luego "Save"; invitar colaboradores o compartir solo para ver; quien ve la lista ve nombres y fotos de colaboradores y quien anadio o edito cada lugar ([Google Maps Help](https://support.google.com/maps/answer/7280933?hl=en)).
7. Wanderlog: "Add a place" al pie de la lista de lugares; el boton "Add" en una guia anade a la ultima lista o dia editado y un banner "Change" permite elegir otro; al anadir, el pin aparece al instante; en el itinerario, lineas y distancias/tiempos entre lugares; el selector de capas del mapa permite elegir que dias ver; reordenar secciones via menu de tres puntos "Reorder sections"; mover un lugar manteniendo pulsada el asa ([FAQ Wanderlog](https://wanderlog.com/blog/faq/), [ayuda: anadir desde guia](https://help.wanderlog.com/hc/en-us/articles/5159511810843-Add-a-place-from-a-guide-to-trip-plan); pasos de "Move a place" via resumen de buscador, articulo 403).
8. Wanderlog offline: la ficha dice "todos tus planes se guardan offline automaticamente" ([App Store](https://apps.apple.com/us/app/wanderlog-travel-planner/id1476732439)); su propio blog dice que el mapa offline es solo Pro ([blog](https://wanderlog.com/blog/2024/11/26/wanderlog-vs-tripit)). Contradiccion posible (planes si, mapa no); lo trato como "texto offline si, mapa offline de pago".
9. Android layouts canonicos: lista-detalle y panel de apoyo; en ancho compacto se muestra lista o detalle (Atras vuelve), y el contenido de apoyo va "debajo o en una bottom sheet"; en expandido 70/30; el contenido del panel de apoyo solo tiene sentido junto al principal, que es exactamente nuestra relacion mapa-itinerario ([Android Developers](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts)).
10. web.dev instalacion: no mostrar hasta que dispare `beforeinstallprompt`; mantener promociones fuera de los flujos de usuario; banner tras demostrar interes; snackbar tras algunas interacciones y visible 4 a 7 s; tras descartar, no reiterar salvo mayor compromiso; momento tras registro o inicio de sesion es "excelente"; en iOS no hay evento, mostrar instrucciones manuales ([web.dev](https://web.dev/articles/promote-install), [web.dev learn](https://web.dev/learn/pwa/installation-prompt)).
11. WebKit: web push en iOS 16.4+ solo para web apps anadidas a Inicio con manifest `standalone` o `fullscreen`; el permiso solo se pide en respuesta a un gesto del usuario; Badging API soportada; `id` del manifest respaldado ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
12. NN/g skeletons: solo en cargas de pagina completa; estaticos mejor que shimmer animado (distraccion y accesibilidad); menos de 1 s nada; 1 a 10 s skeleton o spinner; mas de 10 s barra de progreso con estimacion; spinner para un modulo suelto; no sustituyen optimizar rendimiento ([NN/g](https://www.nngroup.com/articles/skeleton-screens/)).
13. Haptica web: `navigator.vibrate` no esta implementado en WebKit/iOS (informe de implementacion del W3C); el truco del `<input type=checkbox switch>` es no estandar y fragil, con versiones inconsistentes entre fuentes ([W3C Vibration implementation report](https://w3c.github.io/vibration/reports/implementation.html) via buscador; resto de fuentes secundarias). Conclusion: la haptica solo puede ser mejora opcional en Android.
14. NN/g mobile: priorizar contenido, objetivos tactiles grandes, **undo es aun mas importante en tactil**, guardar progreso ante interrupciones, minimizar tecleo usando GPS y camara, usar funciones contextuales ([NN/g](https://www.nngroup.com/articles/mobile-ux/)).
15. Undo frente a confirmacion: consenso en fuentes secundarias (no hay articulo de NN/g leido): undo para acciones reversibles, confirmacion modal para irreversibles; foco por defecto en la opcion segura. Fuente debil; la tratamos como practica comun, no como norma.

---

## 3. Catalogo de patrones por viaje

Leyenda: Esfuerzo S (<1 dia), M (1-3 dias), L (>3 dias). Riesgo B/M/A. "Conflicto" = choque con esquinas cuadradas / sin emojis / estado no solo por color.

| # | Viaje | Patron | Que hace el lider | Por que funciona (principio) | Mapeo a nuestro producto | Esfuerzo / riesgo | Conflicto con reglas |
|---|---|---|---|---|---|---|---|
| P1 | Plan / editor | **Hoja no modal con puntos de anclaje sobre el mapa** (peek / mitad / completa) para la lista del dia | Wanderlog pone el mapa al frente con la lista; HIG define hoja no modal con detents y grabber; NN/g: la no modal deja panear el mapa. Los puntos peek/half/full vienen de tutorial tercero, no de documentacion de Airbnb **[no verificado]** | El mapa y la lista son relacion "panel de apoyo": el contexto visible reduce memoria (HIG "alternativa a hoja", Android supporting pane) | En ciudad y en `trip-edit`: lista de paradas del dia como hoja anclable sobre el mapa, con peek mostrando dia + siguiente parada. Sustituye el mapa fijo `45svh` + scroll | M-L / M-A (gestos de scroll vs arrastre de hoja; Leaflet captura gestos) | Esquinas: sin radio; el asa debe ser una barra rectangular con etiqueta de texto; estado de anclaje por texto ("Lista, mitad") y no solo posicion |
| P2 | Plan / editor | **Boton de cerrar y alternativa por boton siempre presentes** en la hoja | NN/g y HIG: grabber arrastra y toca para ciclar; boton X visible; Atras cierra | Los swipes verticales chocan con gestos del sistema; WCAG 2.5.7 | Nuestros `Sheet` ya usan `<dialog>`; anadir en la hoja anclable un boton "Subir / Bajar" que cicle detents y respetar Atras del navegador (`history`) | S / B | Ninguno; X como SVG |
| P3 | Anadir lugar | **Busqueda primero, un pulgar** con resultado -> "Anadir a [ultimo dia editado]" y banner "Cambiar" | Wanderlog: "Add" al ultimo dia o lista editado + banner "Change"; Google Maps: Save desde la ficha, multi-seleccion con pulsacion larga | Valor por defecto inteligente reduce taps y decisiones; el pin aparece al instante (feedback inmediato) | En el editor: tras elegir resultado en la hoja de busqueda, anadir al dia activo y mostrar fila de confirmacion con "Cambiar dia" y "Deshacer"; reutilizar `placeScope` (400 km, paises del viaje) | M / M | Banner con texto, no solo color; sin emoji en confirmacion |
| P4 | Anadir lugar | **Anadir por ubicacion / enlace en vez de teclear** | NN/g: usar GPS y camara; Wanderlog actual: importar desde enlace pegado o reels (ficha App Store) | Teclear en movil es propenso a error | Boton "Cerca de mi" (si hay geolocalizacion y la parada existe) y "Pegar enlace de Google Maps" (ya tenemos `mapsLink`) | M / M (permiso geolocalizacion, privacidad) | Ninguno |
| P5 | Reordenar | **Asa de agarre visible + menu "Mover" + botones** | Google Maps: modo "Customize list order" con cuatro lineas; Wanderlog: pulsacion larga sobre el asa y menu de tres puntos para secciones; NN/g: asa que no parezca hamburguesa/kebab, haptica, vecinos que se apartan; WCAG 2.5.7 | Descubribilidad (asa visible) + alternativa precisa (menu) cumple 2.5.7 | Ya tenemos menu "More" y botones; anadir asa con sombra y hueco animado; modo "Reordenar" explicito (como Google) que oculta otras acciones y muestra Guardar/Cancelar | M / M (arrastre tactil con scroll de pagina: usar `touch-action: none` solo en el asa) | Asa distinta de kebab; el elemento levantado usa borde y sombra, no radio; anunciar posicion a lector |
| P6 | Reordenar | **Modo "Reordenar" dedicado, no siempre activo** | Google Maps exige activar "Customize list order" y luego Guardar | Evita arrastres accidentales al hacer scroll; separa lectura y edicion | En el editor, toggle "Reordenar dias y lugares"; mientras esta activo los taps de fila no abren detalle | S-M / B | Estado del modo por texto + cambio de barra superior, no solo color |
| P7 | Dias | **Navegacion de dias horizontal fija ("chips" o pestanas) + filtrar el mapa por dia** | Wanderlog: capas del mapa para elegir dias; mapa coloreado por dia o categoria | Navegacion por pestanas conserva el contexto; color por dia ya esta en nuestro modelo (`Day.color`) | Barra de dias pegajosa con numero y etiqueta; tocar filtra el mapa; ya existe la leyenda | S-M / B | Color por dia debe ir con numero o etiqueta (regla de estado no solo por color) |
| P8 | Edicion | **Editar en hoja (no en linea) para campos compuestos; en linea solo para un texto** | HIG: hoja = tarea acotada, Cancel izquierda + Done derecha; modalidad solo con beneficio claro; una hoja a la vez | Evita el teclado tapando el contexto; confirmacion de cambios sin guardar | Ya hay `Sheet`; unificar encabezado Cancelar / Hecho; aviso de cambios sin guardar al deslizar; nunca una hoja encima de otra (subpasos dentro de la hoja con Atras, como HIG multi-paso) | S-M / B | Cancelar / Hecho en texto; ninguna esquina |
| P9 | Edicion / errores | **Deshacer en vez de confirmar** para acciones reversibles | NN/g mobile: undo es mas importante en tactil; consenso secundario: undo para reversibles, confirmar solo irreversibles | Reduce friccion y fatiga de confirmacion; el error se corrige | Tras quitar un lugar o dia: barra de aviso con "Deshacer" 6-7 s (consistente con la practica web.dev de 4-7 s para snackbars); mantener `alertdialog` solo para borrar viaje o cuenta | M / M (modelo de datos debe permitir restaurar y sincronizar con colaboradores) | La barra de aviso con texto y boton, sin emoji ni radio |
| P10 | En viaje | **Modo "Hoy": primera pantalla muestra el dia actual y la siguiente parada** | TripIt: itinerario offline como base; Wanderlog: Directions a Google/Apple Maps/Waze (blog) | Glanceability: la tarea es "donde voy ahora" (NN/g: priorizar contenido) | Cuando la fecha cae dentro del viaje, la ficha del viaje abre en el dia de hoy con boton "Como llegar" y reloj de la parada; ya existen botones Mapa / Como llegar | M / M | Contraste alto, tamanos grandes; estado "ahora/despues" con texto |
| P11 | Offline | **Guardar para offline explicito + indicador de estado** | Wanderlog: planes offline automaticos, mapa offline de pago; TripIt: itinerario offline (conflicto sobre tier); nosotros: SW con precache y tiles fuera de cache por politica OSM | Honestidad sobre lo que funciona sin red evita fallos en el destino | Banner persistente "Sin conexion: puedes ver y editar el texto del viaje; el mapa base no esta disponible"; cola de cambios al volver la red; boton "Preparar para el viaje" que precachea el viaje | M-L / A (sincronizacion con colaboradores, politica de tiles de OSM impide cachear tiles) | Estado de red por texto; no usar icono solo |
| P12 | Colaboracion | **Presencia y autoria visibles** | Google Maps: quien anadio o edito cada lugar y nombres de colaboradores; Wanderlog: tiempo real "como Google Docs" y permisos ver/editar | Confianza en el trabajo conjunto; evita pisarse | En la fila de lugar: "Anadido por X"; avatar con iniciales; indicador "X esta editando" por texto; permisos editar/ver como lista claro | M-L / A (necesita canal en tiempo real o sondeo; privacidad) | Avatares cuadrados, sin emoji; presencia con texto, no solo punto de color |
| P13 | Compartir | **Hoja de compartir con tres estados claros: privado, enlace para ver, invitar a editar** | Google Maps: Private / Shared, enlace para ver o editar, "Let others edit" apagable | Un modelo mental de tres opciones; reversible | Ya existe `share.ts` y transferencia; unificar en una hoja con el estado actual en texto y opcion de revocar | S-M / M | Ninguno |
| P14 | Onboarding / vacio | **Estado vacio con una accion primaria y ejemplo** | Wanderlog: crear viaje con destino y fechas; importar desde enlace; Apple Maps: crear guia con nombre y portada opcional | El estado vacio es el momento de mayor intencion | Sin viajes: una sola accion "Crear mi primer viaje" + "Probar con el itinerario de Japon" (demo ya existe); sin lugares en un dia: "Buscar lugar" | S / B | Sin ilustraciones con emoji; SVG lineal |
| P15 | Instalacion | **Instalar tras valor, nunca antes** | web.dev: esperar `beforeinstallprompt`, tras conversion o inicio de sesion; snackbar 4-7 s; no reiterar; en iOS mostrar instrucciones manuales | Pedir tras demostrar valor; evita fastidio | Tras crear el primer viaje (o iniciar sesion): aviso con "Instalar" / "Ahora no"; en iOS, instrucciones "Compartir > Anadir a inicio"; memoria del descarte; ya existe aviso de WebViews | S-M / B | Aviso con texto, sin emoji |
| P16 | Notificaciones | **Pedir permiso solo ante un gesto y con motivo** | WebKit: solo en respuesta a toque; solo si esta instalada | Permiso con contexto sube la aceptacion; iOS lo impone | Si algun dia hay avisos de colaboracion o recordatorios de salida, ofrecer boton "Avisarme de cambios" dentro del viaje; no al cargar | M / M | Ninguno |
| P17 | Carga | **Esqueleto estatico para pagina completa, spinner para modulo** | NN/g: estatico mejor que shimmer; menos de 1 s nada; mas de 10 s progreso | Reduce espera percibida sin distraer; accesible | Ya reservamos altura (CLS 0.001); usar bloques grises estaticos en dashboard y trip; spinner solo en widgets (clima, noticias); respetar `prefers-reduced-motion` | S / B | Bloques cuadrados, sin radio; sin animacion por defecto |
| P18 | Haptica y gestos | **Haptica solo como mejora opcional; los gestos siempre con alternativa** | NN/g sugiere haptica al agarrar; WebKit no implementa Vibration API; el truco `switch` es fragil | Haptica no es base fiable en iOS | Usar `navigator.vibrate` con deteccion de caracteristica solo en Android; nunca depender de ello; no usar el truco `switch` | S / B (si se hace con deteccion) | Ninguno |
| P19 | Navegacion | **Lista -> detalle con Atras; no hojas para navegacion** | Android: en ancho compacto lista o detalle y Atras vuelve; NN/g: no usar hojas para reemplazar paginas | Atras predecible; navegacion jerarquica real | Dashboard -> viaje -> editor como paginas con URL propia; hojas solo para tareas acotadas (ya hecho en fase 1) | S / B | Ninguno |
| P20 | Modo oscuro / exterior | **Glanceability exterior: contraste alto, tamanos grandes, tema claro por defecto en sol** | NN/g mobile (priorizar contenido); la verificacion especifica del lider sobre modo oscuro/exterior **[no verificado]** | Lectura rapida con una mano y mucha luz | Mantener `color-scheme` y `theme-color` de la fase 1; en el modo "Hoy" subir contraste y tamano; el filtro CSS del mapa oscuro no debe bajar legibilidad de pines | S-M / B | Mantener numero en marcadores (no solo color) |

Nota: P1 es el unico patron con riesgo alto de ingenieria (gestos de hoja contra Leaflet). Antes de comprometerlo, hacer un prototipo con `pointer events` y un asa dedicada de 44 px; si falla, la alternativa de menor riesgo es el layout "lista o mapa" con conmutador de dos botones (Lista | Mapa) que Android describe para ancho compacto.

---

## 4. Scorecard contra el lider (estimacion mia, 1-5)

Escala: 5 = a la par o por encima del lider en ese viaje; 3 = funcional pero con brechas claras; 1 = ausente o rota. **Estimacion a partir de la investigacion; no incluye medicion de nuestra app.** Dos fuentes de incertidumbre: no vi Wanderlog en un dispositivo, y partes de nuestro estado las inferi del HANDOFF y de la lista de funciones del encargo.

| Viaje | Nota | Razon (referencia al lider) |
|---|---|---|
| Descubrir / demo | 4 | Itinerario de 30 dias con mapa y leyenda, buscador global y cuenta atras; falta un camino de un toque a "probar mi viaje" desde la demo (P14). Wanderlog tiene guias y plantillas publicas |
| Alta e inicio de sesion | 4 | Passkeys y Keycloak con tema v2 ya adaptado a movil superan a muchas apps de viaje; el riesgo es el salto de dominio y el redireccionamiento. No hay comparacion verificada con Wanderlog |
| Planificar un viaje | 3 | Editor con destinos, dias, mapa y planificador IA; falta anadir con valor por defecto ("ultimo dia editado") y hoja anclable con mapa (P1, P3). Wanderlog optimiza el camino de anadir |
| Anadir / editar / reordenar lugares y dias | 3 | Menu "More" y botones cumplen WCAG 2.5.7; falta asa de agarre, modo Reordenar y deshacer (P5, P6, P9). Google Maps y Wanderlog ya tienen asa y modo dedicado |
| Transito y presupuesto | 3 | Existen, pero sin lineas por dia ni tiempos entre paradas visibles en mapa (Wanderlog las muestra). Sin evidencia de optimizador de ruta |
| Colaborar / compartir / transferir | 3 | Colaboradores, compartir y transferir existen; faltan autoria y presencia visibles (P12) y una hoja de compartir unica (P13); Google Maps muestra quien anadio que |
| Gestionar viajes | 4 | Dashboard con tarjetas Ver / Editar y carga diferida; falta ordenar y archivar (no verificado en el lider); estados vacios mejorables (P14) |
| Cuenta y seguridad | 4 | Passkeys, perfil, borrado de cuenta y recuperacion con pagina propia; es mas fuerte que lo habitual. Sin comparacion directa |
| Uso en viaje | 2 | Sin modo "Hoy" ni primera parada visible ni cola de cambios offline (P10, P11); Wanderlog y TripIt priorizan este momento. El mayor hueco frente al lider |
| Instalar / offline | 3 | PWA completa (manifest con `id`, maskable, SW en dos niveles, atajo "Mis viajes"); sin promocion de instalacion ni estado de red claro, y los tiles de OSM no pueden cachearse (restriccion de politica, no defecto). Wanderlog y TripIt ofrecen offline nativo, parte de pago |

---

## 5. Antipatrones a evitar

1. **Hoja sobre hoja** (NN/g, HIG): nunca abrir una hoja desde otra; usar pasos con Atras dentro de una sola hoja.
2. **Cerrar solo con swipe o solo con asa**: el gesto vertical choca con gestos del sistema; siempre un boton cerrar visible y Atras del navegador.
3. **Arrastre como unica via de reordenar** (WCAG 2.5.7): conservar el menu y los botones; no retirar la alternativa de la fase 1.
4. **Asa que parece menu**: evitar iconos tipo hamburguesa o kebab para el asa (NN/g).
5. **Hoja para contenido largo o complejo** (NN/g): el editor completo no debe ser una hoja; es pagina.
6. **Elegir hoja inferior "por alcance del pulgar"** (NN/g): decidirlo por tarea, no por reachabilidad.
7. **Esqueleto con shimmer animado o solo marco** (NN/g): estatico y con la forma real del contenido.
8. **Pedir permiso de notificaciones o instalar al cargar** (WebKit, web.dev): solo tras valor y un gesto.
9. **Depender de haptica o de `navigator.vibrate`** (W3C): no existe en iOS.
10. **Confirmar todo**: la fatiga de dialogos los convierte en ruido; reservar `alertdialog` para irreversibles.
11. **Prometer offline que no hay**: los tiles de OSM no se cachean por politica; el aviso debe decirlo, no ocultarlo.
12. **Copiar esquinas redondeadas de las hojas de HIG o M3**: nuestra regla `--jp-radius: 0` es obligatoria; el asa, las hojas, los avatares y los chips son rectangulos.
13. **Estado por color o glifo solo**: cada estado de dia, presencia, red o modo lleva texto.
14. **Mapa que roba el scroll de la pagina**: ya mitigado con la fase 1 (tactil de Leaflet); no regresar al introducir hojas.

## 6. Adaptaciones obligatorias a nuestras reglas (resumen)

- Toda superficie de lider con radio (hojas HIG, chips M3, avatares circulares de Google Maps) se adopta con esquina cuadrada; el asa pasa a barra horizontal con etiqueta accesible.
- Todo icono o estado que el lider muestre con emoji o glifo (pines, banderas, valoraciones) se sustituye por SVG de 24 de viewBox, `stroke="currentColor"` o por palabra.
- Los tests `ui-square-corners.test.ts` y `ui-no-emoji.test.ts` cubren las superficies nuevas; anadir las hojas anclables a su alcance.

## 7. Preguntas abiertas y que no pude verificar

- Pasos exactos de Wanderlog para mover, anadir y presencia: centro de ayuda 403; se uso resumen de buscador y FAQ.
- Offline de Wanderlog y TripIt: fuentes contradictorias sobre que es gratis (plan de texto) y que es de pago (mapa); comprobar en dispositivo.
- Material 3: pagina oficial de bottom sheets ilegible; no se citan medidas ni "snap points" de M3 como hechos.
- Airbnb (hoja del mapa), Google Maps "Trips", Notion y Linear mobile, Apple Maps reordenar guias: sin fuente primaria.
- Modo oscuro y legibilidad exterior del lider: sin fuente.
- Los 20 patrones son hipotesis de adopcion; los de mayor riesgo (P1, P11, P12) requieren prototipo y medicion antes de comprometerse.

## 8. Fuentes (todas accedidas el 2026-11-13)

| Fuente | URL | Uso |
|---|---|---|
| Wanderlog, App Store | https://apps.apple.com/us/app/wanderlog-travel-planner/id1476732439 | Funciones, offline, colaboracion, valoracion, version 2.228 |
| Wanderlog, blog "Wanderlog vs TripIt" (2024-11-26) | https://wanderlog.com/blog/2024/11/26/wanderlog-vs-tripit | Mapa al frente, offline Pro, precios; fuente interesada |
| Wanderlog FAQ | https://wanderlog.com/blog/faq/ | Anadir lugar, compartir, offline |
| Wanderlog ayuda, anadir desde guia | https://help.wanderlog.com/hc/en-us/articles/5159511810843-Add-a-place-from-a-guide-to-trip-plan | "Add" al ultimo dia, banner "Change" (articulo antiguo) |
| Wanderlog ayuda, mover un lugar | https://help.wanderlog.com/hc/en-us/articles/5159751100443-Move-a-place | 403: solo resumen de buscador |
| Google Maps Help, listas | https://support.google.com/maps/answer/7280933?hl=en | Crear, anadir, reordenar, compartir |
| Apple Support, guias de Maps | https://support.apple.com/guide/iphone/organize-places-with-custom-guides-iph0a53d4d7f/ios | Crear guia, Add to Guides |
| Apple HIG, Sheets | https://developer.apple.com/design/human-interface-guidelines/sheets.md | Detents, grabber, no modal, botones |
| Apple HIG, Modality | https://developer.apple.com/design/human-interface-guidelines/modality.md | Buenas practicas de modalidad |
| NN/g, Bottom sheets | https://www.nngroup.com/articles/bottom-sheet/ | Tipos y reglas |
| NN/g, Drag and drop | https://www.nngroup.com/articles/drag-drop/ | Asa, alternativas, haptica |
| NN/g, Skeleton screens | https://www.nngroup.com/articles/skeleton-screens/ | Umbrales y tipos |
| NN/g, Mobile UX | https://www.nngroup.com/articles/mobile-ux/ | Undo, tecleo, interrupciones |
| W3C, WCAG 2.5.7 | https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html | Alternativa a arrastrar |
| Android Developers, layouts canonicos | https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts | Lista-detalle, panel de apoyo |
| web.dev, promover instalacion | https://web.dev/articles/promote-install | Momento y forma |
| web.dev, aviso de instalacion | https://web.dev/learn/pwa/installation-prompt | Evento y respaldo |
| WebKit, Web Push en iOS | https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ | Requisitos iOS |
| W3C, Vibration API, informe de implementacion | https://w3c.github.io/vibration/reports/implementation.html | Sin soporte en WebKit (leido solo via resultado de buscador) |
| TripIt, precios | https://www.tripit.com/uhp/pricing | Offline y Pro (leido solo via resultado de buscador; discrepa) |
| Airbnb, novedades otono 2026 | https://news.airbnb.com/airbnb-2026-fall-update | Solo contexto social, no usado en patrones |
