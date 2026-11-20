# Cobertura: cada caso de uso, pasado por la lupa mobile

Para el plan de `PLAN.md`. Parte del inventario de `research/01-use-cases-and-tap-cost.md` (89 casos de uso, identificadores U**). Cada fila dice que se vio con la lupa mobile y que se hace con ello. "Sin cambio" significa que se examino y no hay hallazgo, no que se omitio. "Prueba en dispositivo" y "fixture" son casos que no se pudieron medir en el sandbox (ver la seccion de cobertura del informe 01) y que WP-00 deja medibles.

Regla para lo que venga: toda funcion nueva se agrega a esta tabla en el mismo cambio que la introduce, con su veredicto de la lupa (practica propuesta en `PLAN.md`, seccion 8).

| id | tarea | hallazgo con la lupa mobile | disposicion |
|---|---|---|---|
| U01 | Portada y cuenta atras | Sin hallazgos | Sin cambio |
| U02 | Ir a la demo | Sin hallazgos | Sin cambio |
| U03 | Abrir una ciudad de la demo | Sin hallazgos | Sin cambio |
| U04 | Tocar marcador del mapa general | Area de toque (28-32 px) no verificada con dedo real | Prueba en dispositivo (WP-00) |
| U05 | Cambiar de dia en una ciudad | T03: chips no fijos en la medicion | Verificar en WP-00; la barra de dias de la demo es pegajosa desde la fase 1 |
| U06 | Resaltar lugar desde mapa o lista | Sin hallazgos | Sin cambio |
| U07 | Como llegar / Mapa (Google) | Sin Apple Maps en iOS | Hecho en WP-09 para la tarjeta Hoy (enlace a Apple Maps solo en iOS y Safari de macOS); la leyenda y los popups siguen solo con Google |
| U08 | Centrar en el hotel | Sin hallazgos | Sin cambio |
| U09 | Expandir y cerrar el mapa | F15: Close map arriba, fuera del pulgar | Resuelto en WP-05: en telefono (hasta 640 px) el boton queda abajo a la izquierda del mapa a pantalla completa, en la fila del boton de hotel, de 44 px y dentro del tercio inferior (`mobile-a11y-polish.spec.ts`); desde 641 px sigue arriba a la derecha |
| U10 | Clima, noticias y eventos de la ciudad | D-09: un fallo de red se lee como sin resultados | Hecho en WP-03: pieza de fallo por tipo (red, servidor, limite con `Retry-After`) con Try again solo de esa tarjeta; "sin resultados" solo cuando un proxy respondio vacio (`WP-03-errors.md`) |
| U11 | Buscar en todo el itinerario | El campo de busqueda de la cabecera repetia el item Search de la barra inferior (requisito de no duplicados) | Resuelto en WP-18: en movil el campo se oculta (`display:none`) y el item Search de la barra lo abre (`SearchBar.open()`); a partir de 641 px y en horizontal corto sigue en la cabecera |
| U12 | Volver al inicio | El logo con enlace de la cabecera repetia el item Home de la barra inferior | Resuelto en WP-18: en movil la cabecera muestra el nombre del producto como texto sin enlace; Home queda solo en la barra |
| U20 | Iniciar sesion | IdP real no medido; Sign in de la cabecera y 4o item de la barra | Resuelto en WP-18: sin sesion el 4o item de la barra dice "Sign in" (mismo lugar, boton que inicia el acceso) y la cabecera movil ya no lo repite; pendiente: prueba en dispositivo (WP-00) |
| U21 | Registrarse | IdP real no medido; Sign up fuera de la cabecera en movil | Resuelto en WP-18: Sign up sigue en los CTA de la portada y en el aviso de la pagina de viajes sin sesion (`data-signup`), y en el enlace de registro de la pagina de acceso de Keycloak (`login.ftl`, si el realm lo permite); pendiente: prueba en dispositivo (WP-00) |
| U22 | Entrar con passkey | No medido | Prueba en dispositivo (WP-00) |
| U23 | Recuperar contrasena | Sin hallazgos (OTP con auto-envio) | Sin cambio |
| U24 | Verificar correo con codigo | Sin hallazgos | Sin cambio |
| U25 | Invitacion de passkey tras primer login | Sin hallazgos; arreglo de redireccion ya entregado | Sin cambio |
| U26 | Reautenticar al caducar la sesion y restaurar borrador | D-06: mensajes que se contradicen; el borrador si se conserva | Hecho en WP-03: un 401 persistente pasa la cabecera y la barra a invitado y deja un solo aviso, acoplado sobre la barra inferior (dentro de la hoja si hay una abierta); en telefono el unico Sign in es el item de la barra, el aviso solo dice que hacer, y donde no hay barra lleva su boton; el dashboard no pinta ademas el bloque de acceso ni un error de lista; la vista del viaje usa su pieza con la misma regla. El borrador sigue igual |
| U27 | Cerrar sesion | Sign out sale de la cabecera movil y pasa a la pagina de la cuenta | Resuelto en WP-18: boton "Sign out" al principio de `profile.html`, bajo el nombre y el correo (una sola vez: se quito la fila Session de mas abajo) |
| U28 | Errores del IdP | No medido | Prueba en dispositivo (WP-00) |
| U40 | Crear viaje desde el dashboard | F5: 7 toques y 14.6 s; New Trip arriba del documento; D-03: error 5xx ilegible | Hecho en WP-07 (F5): 5 toques y 9.4 s estimados con los atajos de inicio y de duracion (antes 7 y 14.6); New Trip flota sobre la barra inferior en telefono, el mismo boton. D-03 hecho en WP-03: la frase del tipo va junto a Create (sin toast), lo escrito se conserva y el foco vuelve a Create |
| U41 | Crear viaje en el editor | F5 | Hecho en WP-07: los mismos atajos de inicio y duracion mientras el viaje no tiene fechas (nuevo, o sin fechas) |
| U42 | Descripcion, portada y paises | Sin hallazgos | Sin cambio |
| U43 | Planificar con IA | F4: clave propia por sesion, 15 campos | Hecho en WP-17 (decision 5 del dueno): primer paso con clave, descripcion y dias (9 entradas a la vista y 5 preguntas, antes 14 y 8; medido); la clave se recuerda solo en este dispositivo con la casilla "Remember my key on this device" (con la clave guardada: 6 entradas y 2 preguntas, 2 toques); "Forget key", borrado al cerrar sesion, errores de clave, limite y sin red en palabras; el formulario completo sigue en "More options"; interruptor `VITE_FEATURE_AI_REMEMBER` (`WP-17-ai-planner-mobile.md`) |
| U44 | Anadir una ciudad a la ruta | Sin hallazgos | Sin cambio |
| U45 | Cambiar fechas de una ciudad | F5: pickers nativos | Sin atajos en la ciudad (decision de WP-07: la primera fila de lugar de WP-06 no cede otros 44 px; el formulario de "Add to route" ya trae las dos fechas); los pickers nativos siguen |
| U46 | Quitar una ciudad | F10: 1 toque sin dialogo (con Undo) | WP-04 (hecho): sigue en 1 toque y sin dialogo; deshacer de 10 s con pausa, dentro de la pantalla y sobre la barra inferior |
| U47 | Abrir el plan de una ciudad | Sin hallazgos | Sin cambio |
| U48 | Anadir lugar por busqueda | F3: primera fila de lugar bajo la barra inferior; P3 valor por defecto | Hecho en WP-06 (primera fila y=546 en 390x844, antes 755; medido) y los resultados de busqueda terminan sobre un teclado de 336 px; hecho en WP-13 (P3, P4, P9): el lugar va al dia en pantalla (la ciudad se abre en el ultimo dia editado, solo en el dispositivo) con fila de confirmacion (Cambiar dia, Deshacer), "Pegar un enlace de Google Maps" y "Cerca de mi"; 1 toque tras la busqueda (3 con otro dia; medido, `WP-13-add-place-default.md`) |
| U49 | Anadir lugar soltando un pin | F1: el mapa queda fuera de pantalla | Hecho en WP-06: "Drop a pin" lleva al mapa y a su pista (el scroll vuelve arriba); WP-13 solo recuerda su dia como ultimo editado; el cursor ya va al nombre y no muestra la fila de confirmacion |
| U50 | Aceptar una sugerencia | Sin hallazgos | Sin cambio |
| U51 | Renombrar lugar y poner hora | F3; picker de hora nativo (F5) | Hecho en WP-06 para la posicion (primera fila a la vista); hecho en WP-07 para la hora: interruptor "Type times" (teclado numerico) como alternativa a la rueda nativa |
| U52 | Detalles de un lugar | F3 | Hecho en WP-06: la fila queda en la primera pantalla y "Saved" se ve tras abrir Details y escribir (medido en 13 tareas) |
| U53 | Reordenar un lugar | F8: 2 toques por posicion; asa no medida | WP-14 (hecho, interruptor `VITE_FEATURE_REORDER_MODE`): asa rectangular de 44 px que solo ella toma el dedo; mover 5 posiciones = 1 arrastre (medido, toques CDP en Chromium) o 5 toques en el modo "Reordenar" (+1 para entrar, +1 Listo; medido; antes 10); Deshacer movimiento; teclado Espacio / flechas / Escape con posiciones habladas; menu y botones intactos. WP-08: reordenar a 20 filas y 6x 134 ms, las filas se deslizan. Arrastre en iOS real: sin probar (DEVICE-CHECKLIST) |
| U54 | Mover un lugar a otro dia | F8: 3 toques | WP-14 |
| U55 | Borrar un lugar y deshacer | D-05: menu bajo la barra inferior; D-08: deshacer 7 s sin pausa | WP-04 (hecho): el menu sube con scroll sobre la barra y Delete queda a 8 px de Move down; deshacer de 8 s con pausa por foco o toque y sin Dismiss; WP-08 (hecho): borrar a 20 filas y 6x pasa de 227 a 141 ms |
| U56 | Titulo y color del dia | Sin hallazgos | Sin cambio |
| U57 | Poner o quitar hotel | F9: resultados bajo el teclado | Hecho en WP-06: los resultados del hotel terminan sobre un teclado de 336 px (fondo 716 antes, 500 ahora a 390x844; stand-in, no teclado real) |
| U58 | Ver el mapa mientras se edita | F7: mapa y lista nunca juntos en vertical | WP-15 |
| U59 | Moverse entre pasos Trip, Route, Share, Budget | F7: barra de pasos no fija | Hecho en WP-06: la barra de pasos es fija bajo la fila del titulo; un toque cambia de paso desde cualquier punto (`mobile-editor-first-screen.spec.ts`) |
| U60 | Deshacer y rehacer | D-08 | WP-04 (hecho): ventana de 8 s (10 s para una ciudad) que se pausa mientras haya foco, cursor o dedo en la barra y se reinicia completa al soltar |
| U61 | Guardado automatico y su estado | F6: estado no fijo, fuera de pantalla en 9 de 13 tareas | Hecho en WP-06: el estado de guardado esta en la fila fija de arriba; "Saved" visible tras 13 de 13 tareas (antes 5 y 3 de 13 a 390x844 y 360x740) |
| U62 | Reintentar guardado | D-06: aviso y boton en sitios distintos | Hecho en WP-03 para la sesion: sin banner propio, el aviso unico va dentro de `#te-banners` y dice tambien que los ultimos cambios no se guardaron (F2); Sign in en el aviso solo donde no hay barra inferior; "Retry now" de los fallos transitorios no cambia |
| U63 | Ver el viaje publicado desde el editor | Sin hallazgos | Sin cambio |
| U70 | Anadir un tramo de transporte | F5: horas con picker nativo; el fake ya modela `transits` (WP-00) | Hecho en WP-07 para las horas: las de salida y llegada siguen el interruptor "Type times" (uno dentro de cada tramo abierto) |
| U71 | Editar o quitar un tramo | Medible desde WP-00 (fixture `transits`, `transit-fake.spec.ts`); sin hallazgos aun | WP-07 no mide el flujo completo del tramo; solo cambia sus campos de hora (sin hallazgos nuevos) |
| U72 | Pasar el tramo al presupuesto | Sin hallazgos | Sin cambio |
| U73 | Fijar moneda principal | Sin hallazgos | Sin cambio |
| U74 | Anadir un gasto | F9: el boton queda bajo el teclado; en viaje hace falta un gasto rapido | Hecho en WP-06: el boton Add expense es fijo sobre el teclado mientras se llena el formulario (fondo 890 antes, 500 ahora); Hecho en WP-11 (gasto rapido en viaje): hoja de importe y categoria en la tarjeta Hoy, con la ultima moneda, el importe convertido con las tasas guardadas y la cola si no hay red (`WP-11-change-queue.md`) |
| U75 | Editar o borrar un gasto | Enlaces de texto: area de toque no medida | WP-05 |
| U76 | Tasas de cambio | Sin hallazgos | Sin cambio |
| U77 | Resumen, grafico y CSV del presupuesto | Sin hallazgos | Sin cambio |
| U80 | Hacer publico y copiar enlace | F14: casilla de 22 px | Resuelto en WP-05 (comprobado, ya era cierto con puntero grueso): la casilla mide 22 px y su etiqueta `.checkbox-label` mide 44 px de alto y es tocable en las palabras, no solo en el cuadro; ahora lo fija `mobile-a11y-polish.spec.ts` |
| U81 | Revocar enlace | Sin hallazgos | Sin cambio |
| U82 | Copiar enlace publico | Sin hallazgos | Sin cambio |
| U83 | Anadir al calendario | Sin hallazgos | Sin cambio |
| U84 | Invitar colaborador | Teclado y 17 teclas; autoria y presencia ausentes (P12) | Hecho en WP-16: "Invitar a editar" es el tercer estado de la hoja de compartir (`Compartir` en "Mas" de la tarjeta, 2 toques medidos) y monta el mismo panel de personas del editor; autoria como texto "Agregado por X" en cada lugar de un viaje compartido (`WP-16-collaboration-visible.md`). El teclado de 17 teclas del correo sigue igual |
| U85 | Cambiar rol, reenviar o quitar colaborador | Autoria y presencia ausentes (P12) | Hecho en WP-16: rol, reenviar y quitar siguen en el panel de personas (ahora tambien dentro de la hoja de compartir); el estado de edicion se dice con palabras (Propietario, Podes editar, Solo lectura). Presencia en tiempo real no existe: no cubierto (`WP-16-collaboration-visible.md`) |
| U86 | Ofrecer o retirar transferencia | Ruta ya modelada (`collab-fakes.spec.ts`); falta medir toques | Toques medidos en WP-16 por la hoja: oferta y retiro viven en el panel de personas de la hoja de compartir (Mas, Compartir, Invitar a editar, "Ofrecer propiedad" = 4 toques); `collab-fakes.spec.ts` sigue cubriendo la ruta |
| U87 | Responder invitaciones, salir, bloquear | Rutas ya modeladas (`collab-fakes.spec.ts`); falta medir toques | Sin cambio de flujo en WP-16: las rutas de invitaciones, salir y bloquear siguen en "Compartidos conmigo"; la tarjeta compartida dice con palabras lo que podes hacer ("Podes editar" / "Solo lectura") (`WP-16-collaboration-visible.md`) |
| U88 | Aceptar una transferencia | Ruta ya modelada (`collab-fakes.spec.ts`); falta medir toques | Sin cambio de flujo en WP-16 (la aceptacion sigue en "Compartidos conmigo"); toques no medidos de nuevo |
| U89 | Ver un viaje publico por enlace | D-02: CLS 0.185 en 3G | Hecho en WP-01: la linea "Checking sign-in" ya no empuja la tarjeta; CLS 0.003 en 3G + CPU 4x y en 4G lenta (`WP-01-stable-load.md`) |
| U90 | Ver mis viajes (lista, vacio, esqueleto) | D-01: hoja en blanco y CLS 0.319 en 3G; D-11 sin aviso de demora; P14 estado vacio | WP-01 hecho: esqueleto estatico y cuadrado en `dashboard.html` (alto de la primera tarjeta, lugar de la tarjeta Upcoming) en el primer pintado; aviso "tarda mas de lo normal" desde que arranca la pagina, tambien mientras se espera la sesion; CLS 0 en 3G + CPU 4x y en 4G lenta. WP-16: el estado vacio ya tenia una accion primaria ("Crea tu primer viaje") y un enlace secundario a la demo; ahora lo fija una prueba y se agrego el estado de error al duplicar y compartir (`WP-16-collaboration-visible.md`) |
| U91 | Abrir un viaje o su editor | F16: la tarjeta solo ofrece View y Edit | Hecho en WP-16: la tarjeta suma "Mas" despues de Ver y Editar; Compartir, Duplicar y Borrar salen de ahi en 2 toques medidos (`WP-16-collaboration-visible.md`) |
| U92 | Tarjeta Hoy o Proximo viaje | F2: solo dice Currently in X | Hecho en WP-09: "Open itinerary" abre la ciudad y el dia de hoy con el chip del dia activo (`destIndex` y `day`) |
| U93 | Barra inferior de 4 destinos | Positivo: 56 px en el pulgar; la cabecera movil no repite sus items | Guarda de regresion y de no duplicados: `tests/e2e/mobile-no-duplicate-controls.spec.ts` (WP-18) |
| U94 | Borrar un viaje | F16: no existe en el dashboard ni duplicar | Hecho en WP-16: Borrar en "Mas" abre la confirmacion que ya existia (`alertdialog`, foco en Cancelar, dice que se pierde); no hay Deshacer porque el servidor borra de verdad. Duplicar existe: progreso, resultado y enlace a la copia; copia el plan, no los tramos, el presupuesto, los enlaces guardados ni lo compartido (`WP-16-collaboration-visible.md`) |
| U95 | Ver el viaje (general, ciudad, dia, clima) | D-02; F2: lugares de hoy sin enlace | WP-01 hecho: cabecera y resumen reservan su alto mientras carga el viaje, esqueleto estatico y cuadrado, CLS 0.003 en 3G + CPU 4x y en 4G lenta; WP-09 hecho: los lugares de hoy son enlaces a Maps y hay tarjeta Ahora / Siguiente |
| U100 | Ver nombre, correo y usuario | El enlace con el nombre de la cabecera repetia el item Account; el nombre se ve en la pagina de la cuenta | Resuelto en WP-18: el enlace con el nombre sale de la cabecera movil; nombre y correo siguen en la cabecera de `profile.html` |
| U101 | Cambiar contrasena | Flujo ya modelado (`password-change.spec.ts`); D-10 desborda a 195 px | Resuelto en WP-05: el boton de la pantalla Perfil parte la etiqueta en lineas a 195 px (antes la pagina medida 268 px de ancho); el dialogo no se midio por separado |
| U102 | Anadir y borrar passkeys | D-10 a 195 px | Resuelto en WP-05: la pantalla Perfil y la pantalla `passkey-dialog` no desbordan a 195 px (`mobile-reflow-195.spec.ts`) |
| U103 | Descargar mis datos | Sin hallazgos | Sin cambio |
| U104 | Borrar la cuenta | Flujo ya modelado (`account-delete.spec.ts`); D-10 | Resuelto en WP-05: "Delete my account..." y su nota parten en lineas a 195 px; la rejilla etiqueta/valor del perfil pasa a una columna por debajo de 260 px |
| U105 | Ver privacidad | Sin hallazgos | Sin cambio |
| U106 | Ajustes de invitaciones | Ruta ya modelada (`collab-fakes.spec.ts`); falta medir toques | Sin cambio en WP-16 (los ajustes de invitaciones siguen en "Compartidos conmigo"); toques no medidos de nuevo |
| U110 | Abrir la app en destino y ver Hoy | F2 | Hecho en WP-09: tarjeta Ahora / Siguiente, hora de Japon y diferencia con casa (interruptor `VITE_FEATURE_TODAY`) |
| U111 | Llegar al Como llegar de la primera parada | F2: 3 toques, 3 swipes, 6.6 s | Hecho en WP-09: 2 toques y 0 deslizamientos desde el dashboard a 390x844 (medido, `tests/e2e/mobile-today-view.spec.ts`) |
| U112 | Ver el clima del dia | Sin copia guardada del ultimo pronostico | Hecho en WP-10: "Guardar para el viaje" deja el ultimo pronostico de cada ciudad con su hora; sin red el clima de la ciudad se muestra como "Pronostico guardado ... Puede estar desactualizado" (la tarjeta Hoy sigue sin clima) |
| U113 | Leer el plan sin red | D-04: vacio y mudo si la pagina nunca se abrio con red; mapa en blanco sin red | WP-02 resuelto en lo mudo: trip, editor y dashboard abiertos sin red por primera vez dicen que no estan disponibles sin conexion en ~1.5 s (`WP-02-offline-cold.md`); Hecho en WP-10: tras "Guardar para el viaje", abrir el viaje en frio sin red muestra el itinerario y las notas completos (`mobile-offline-trip.spec.ts`, aceptacion) y el mapa dice "Mapa no disponible sin conexion" con los marcadores sobre fondo liso y "Abrir en Maps" (WP-12 opcion A, `WP-10-save-for-the-trip.md`) |
| U114 | Editar sin red | F12: los cambios viven en memoria (la pestana puede descartarse) | Hecho en WP-11: "Anadir un lugar aqui", gasto rapido y "Editar nota" en la tarjeta Hoy se guardan en IndexedDB (almacen `outbox`) y salen al volver la red sin duplicar (`Idempotency-Key` en las altas, `If-Match` en la nota); sobreviven a cerrar la pagina o a que el sistema descarte la pestana (`tests/e2e/mobile-change-queue.spec.ts`). El editor completo (`trip-edit.html`) sigue escribiendo directo: no pasa por la cola |
| U115 | Aviso de desconexion | Positivo (texto explicito); falta estado de sincronizacion; la pagina nunca abierta no avisaba (D-04) | WP-02 resuelto en el aviso de pagina nunca abierta (mensaje, Reintentar, Volver al inicio); Hecho en WP-10: estado de una linea "Copia guardada de hoy a las 21:40 - sin conexion" (o "servidor lento"); Hecho en WP-11: una sola linea de estado con el numero ("2 cambios esperando para enviarse", "Inicia sesion para enviar 2 cambios", "1 cambio esta en conflicto") en `#change-queue`, el unico lugar donde se escribe la cuenta |
| U120 | Instalar la PWA | F11: sin aviso ni boton; sin guia para iOS | Hecho en WP-10: despues de guardar, boton "Instalar la app" en Android Chromium y guia de 3 pasos en Safari de iOS; nada al cargar ni con la app instalada |
| U121 | Atajos del icono | F11: sin atajo Hoy | Hecho en WP-09: atajo "Hoy" (`dashboard.html?today=1`, sin pagina nueva); los otros cuatro se conservan |
| U122 | Aviso en navegadores in-app | Sin hallazgos | Sin cambio |
| U123 | Persistencia de almacenamiento | Ya activa; falta el boton Guardar para el viaje | Hecho en WP-10: el boton existe, pide `storage.persist()` en el toque y muestra fecha y tamano de la copia; "Quitar la copia guardada" con Deshacer; WP-11 la pide tambien al encolar el primer cambio (nunca al cargar) y avisa, con palabras, si el navegador borro la base ("Este telefono elimino 2 cambios sin enviar")  |
| U130 | Modo claro u oscuro | D-13: contraste del skip link y de la demo en oscuro | Resuelto en WP-05: skip link de 3.65:1 a 4.70:1 en oscuro (relleno `--jp-accent-solid`); lo de la demo no era un artefacto sino el desvanecido a 70 % del texto de la portada al hacer scroll (3.51:1 claro, 4.30:1 oscuro, Sign up 2.9:1): el texto ya no se desvanece, 7.26:1 claro y 8.16:1 oscuro |
| U131 | Cambiar idioma | F13: solo en el pie; D-10 a 195 px | Resuelto en WP-05: el selector tambien esta en el Perfil (id propio `language-select-account`, mismo comportamiento) y el del pie se queda; ambos parten en lineas a 195 px. No se agrego nada a la cabecera ni se duplica la barra inferior |
| U132 | Privacidad y volver | Sin hallazgos | Sin cambio |

Resumen: 89 casos; 25 sin cambio tras examinarlos; 64 con paquete de trabajo, prueba en dispositivo o fixture pendiente.

## Casos de uso nuevos que el plan introduce (a medir cuando existan)

| id | tarea | paquete |
|---|---|---|
| N01 | Ver Hoy: ahora, siguiente, como llegar, hora de Japon | WP-09 (hecho; ver `WP-09-today.md`) |
| N02 | Guardar el viaje para usarlo sin red y ver cuando se guardo | Hecho en WP-10 |
| N03 | Instalar la app despues de mostrar valor (Android: boton; iOS: guia) | Hecho en WP-10 |
| N04 | Anadir un lugar o un gasto en destino sin red y verlo pendiente | Hecho en WP-11: el lugar o el gasto queda en el telefono y aparece como "Esperando para enviarse" en la lista de hoy y en la lista de la linea de estado |
| N05 | Resolver un conflicto de edicion con un companero | Hecho en WP-11 para las notas de un lugar (la unica edicion de algo existente que pasa por la cola): tarjeta "Cambio en conflicto" con las dos versiones y tres salidas (Quedarme con la mia, Quedarme con la suya, Conservar las dos); nunca se pisa en silencio. Pendiente: el resto de ediciones, que siguen en el editor |
| N06 | Compartir un pin desde el telefono | Hecho en WP-11: "Compartir este lugar" abre la hoja del sistema con el enlace de Apple Maps (iPhone, iPad, Safari de macOS) o de Google Maps, o copia el enlace si no hay hoja; sin enviar nada a nuestro servidor. No cubre compartir "mi ubicacion" |
| N07 | Descargar el mapa de una zona para usarlo sin red | WP-12 (decision) |
| N08 | Reordenar con asa o en modo Reordenar | WP-14 (hecho): `tests/e2e/mobile-reorder.spec.ts`, `trip-edit-reorder.spec.ts` |
| N09 | Cambiar el dia de un lugar recien anadido desde el aviso | Hecho en WP-13: "Cambiar dia" en la fila de confirmacion (3 toques tras la busqueda, medido), con "Deshacer" que no deja cambios en cola sin red |
| N10 | Ver quien anadio cada lugar y compartir con un solo modelo mental | Hecho en WP-16 (`WP-16-collaboration-visible.md`): "Agregado por X" por texto en cada lugar de un viaje compartido (tabla `activity_authors`, migracion 0032) y una sola hoja de compartir con tres estados (Privado, Enlace para ver, Invitar a editar) |
| N11 | Cerrar sesion desde la pagina de la cuenta (movil) | WP-18 |
| N12 | Cabecera movil con marca (sin enlace) y tema, sin repetir la barra inferior | WP-18 |
| N13 | Escribir en un lugar de un dia con 200 lugares sin retraso (una tecla repinta solo su fila) | WP-08 |
