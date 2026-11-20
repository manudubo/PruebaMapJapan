# WP-16: colaboracion y gestion visibles

Estado: hecho. Evidencia de origen: `research/02` P12, P13, P14 y `research/01` F16. Filas de `COVERAGE.md`: U84 a U88, U90 (estado vacio), U91, U94, U106 y N10.

## Que cambia

| pieza | antes | ahora (interruptor encendido) |
|---|---|---|
| Autoria | ningun lugar decia quien lo anadio | cada lugar de un viaje compartido dice por texto "Added by Ana" / "Added by you" (es: "Agregado por Ana" / "Agregado por vos"): en la lista de la pagina del viaje y en su propia linea de la fila del editor. Nada en un viaje de una sola persona ni en lugares sin autor conocido |
| Estado de edicion | solo el Viewer tenia texto ("View only") | chip de la cabecera del viaje: "Owner" (solo si hay mas gente), "You can edit", "View only"; nota en el editor: "You can edit..." para un Editor, "Owner..." para el propietario de un viaje compartido; la tarjeta de "Compartidos conmigo" dice "Shared by Ana. You can edit." / "View only." en lugar del nombre del rol suelto |
| Tarjeta del dashboard | solo View y Edit | View, Edit y **More** (44 px minimo); Share, Duplicate y Delete salen de More en una hoja, cada uno con una linea que dice que hace. No se repiten en la tarjeta |
| Compartir | casilla y panel de personas en el paso 3 del editor | una hoja de compartir con tres estados (abajo), accesible desde la tarjeta. El paso 3 del editor **no se toco** (ver "No cubierto") |
| Duplicar | no existia | progreso, resultado y enlace a la copia, o el motivo en palabras con Try again |
| Borrar | solo al final del paso Trip | desde More, con la confirmacion que ya existia |

### Toques medidos (390x844, `tests/e2e/mobile-collab-visible.spec.ts`, el propio test cuenta los toques)

| tarea | toques | pantallas |
|---|---|---|
| Compartir (abrir la hoja) | 2 (More, Share) | 1 |
| Duplicar y ver el resultado | 2 (More, Duplicate) | 1 |
| Borrar (llegar a la confirmacion) | 2 (More, Delete); 3 con el boton de confirmar | 1 |
| Activar el enlace desde privado | 4 (More, Share, Link to view, Turn on the link) | 1 |
| Invitar: abrir el panel | 3 (More, Share, Invite to edit), mas el correo | 1 |

Antes (estimado, sin medir): compartir unos 5 toques en 3 pantallas (editor, paso 3, casilla); duplicar no existia; borrar al final del paso Trip.

## La hoja de compartir: tres estados

Un modelo sobre dos hechos que guarda el servidor (enlace encendido, personas invitadas):

| estado | cuando es el actual | descripcion en pantalla | que hace elegirlo |
|---|---|---|---|
| Private | enlace apagado y nadie invitado | "Only you can open it." | apaga el enlace si estaba encendido (el servidor cambia la direccion: el enlace viejo no vuelve). No se ofrece mientras haya personas invitadas: dice que se las quite primero |
| Link to view | enlace encendido (aunque haya invitados: la frase lo dice) | "Anyone with the link can look at the plan, the notes and the saved links. They can't change anything." + enlace y Copy link | **pide confirmacion** (descripcion de lo que se publica, foco en "Keep it private") y recien ahi envia el cambio |
| Invite to edit | enlace apagado y alguien invitado, o elegido sin invitados todavia | "Only the people you invite..." + el panel de personas del editor (invitar, rol, reenviar, quitar, ofrecer propiedad) | apaga el enlace si estaba encendido (restriccion: sin confirmacion; el mensaje lo dice) |

El estado actual se marca con la palabra "Current setting" (no solo con la seleccion) y una frase dice quien puede abrir el viaje. Cada cambio se confirma en una linea `role="status"` dentro de la hoja ("Done. This trip is private now. The old link no longer works."); un fallo usa las frases de WP-03 mas "Nothing changed." y deja el estado como estaba. Mientras corre un cambio las opciones se bloquean y la hoja no se cierra.

Usa los endpoints existentes: `PATCH /trips/:id { is_public }` y las llamadas de colaboradores del editor (`mountCollaboratorsPanel` reutilizado, no copiado). Sin endpoint nuevo.

## Estados de las pantallas tocadas

| pantalla | cargando | vacio | error | sin red / sesion caducada |
|---|---|---|---|---|
| Lista de viajes | esqueleto estatico (WP-01) | "Plan your first trip": una accion primaria (Create your first trip) y un enlace secundario a la demo; lo fija `mobile-collab-visible.spec.ts` | "We couldn't load your trips" con Try again como unica accion primaria (WP-03) | pieza de WP-03 |
| "Compartidos conmigo" | carga diferida | oculta si no hay nada (decision: una lista vacia mas seria ruido) | oculta en silencio, como antes (lo fija `collaboration.test.ts`; no cubierto) | idem |
| Hoja de compartir | "Loading people..." y opciones bloqueadas hasta contar a las personas | "Nobody is invited yet. Add the people you want below." | el panel de personas dice "Could not load the people..." con Try again; un cambio fallido dice la frase del fallo | frase de red de WP-03 |
| Duplicar | "Copying "X". Keep this open for a moment." (`aria-busy`, la hoja no se cierra) | un viaje sin destinos: "nothing to copy. Add a destination first." (sin reintento: no ayudaria) | "The copy could not be made. Nothing was created." con la frase del fallo y Try again | idem |
| Borrar | boton ocupado (ya existia) | n/a | mensaje en la confirmacion (ya existia) | idem |

## Duplicar: que copia y que no

Reusa `POST /trips/import` (el del planificador con IA), todo o nada y sin ruta nueva de backend. Copia fechas, paises, destinos (con zoom), hoteles (con fechas), dias y lugares con notas, horas, coordenadas y la marca de opcional. **No copia** tramos de transporte, presupuesto, enlaces guardados (el de cada lugar y el del hotel), imagen de portada, la marca "zona general", ni nada de lo compartido: la copia es privada y sin colaboradores. La hoja lo dice con esas palabras. Limites del import (20 destinos, 12 lugares por dia, 600 lugares): pasados esos, dice que es demasiado grande en lugar de fallar con un 422. El nombre es "X (copy)" ("X (copia)" en es), recortado a 255.

## Privacidad

- "Added by" usa solo el **nombre para mostrar** (`users.name`), el mismo que el panel de personas ya muestra a los colaboradores; nunca un correo ni un id de usuario (un test recorre la respuesta buscando `@example.com`, `created_by` y `user_id`).
- Solo para el propietario y los colaboradores **aceptados** de ese viaje, y solo si el autor sigue siendo propietario o colaborador aceptado: quien se fue o fue quitado no muestra nombre; una cuenta borrada (nombre vaciado) tampoco.
- Solo si hay al menos un colaborador aceptado: un viaje de una persona no lleva nombres en la respuesta.
- Nunca en la pagina publica (`getTripBySlug` es otra consulta y no lee la tabla), ni en el calendario, ni en la exportacion de la cuenta, ni en las respuestas de crear o editar un lugar (la autoria vive en una tabla aparte justamente para que ninguna consulta existente la arrastre).
- Borrar la cuenta borra las filas de autoria de esa persona (`account/deletion.ts`); los lugares quedan, el nombre no.
- Un invitado no ve correos de otras personas: no cambia. El mensaje de la invitacion sigue igual para cualquier direccion.

## Cambio de backend (aditivo, solo hacia adelante)

- Migracion `0032_activity_authors.sql`: tabla `activity_authors (activity_id PK -> activities ON DELETE CASCADE, user_id -> users ON DELETE CASCADE, created_at)` mas un indice por usuario. `CREATE ... IF NOT EXISTS`, idempotente; los lugares anteriores no tienen fila y no muestran nombre.
- `createActivity` recibe el autor y lo guarda (ruta, ruta con `Idempotency-Key` e importacion).
- `GET /trips/:id` suma `added_by_name` y `added_by_you` por lugar y `shared_with_others` en el viaje (solo cuando corresponde), en la **misma sentencia** (BUG-14 sigue exigiendo una).
- El guardian de esquema exige la tabla nueva (`schema-guard.ts`).
- Pruebas: `routes/activity-authors.test.ts` (14 casos: cada via de creacion, reglas de privacidad, pagina publica, forma de las respuestas, cascadas, importacion), `db/migrations.test.ts` (aditiva sobre 0031, cascadas, idempotente, diario), `db/schema-guard.test.ts`, `account/deletion.test.ts`.
- **Reversion**: desplegar la imagen anterior del backend. La tabla no se lee ni se escribe y no estorba; no hay que tocar datos. Para borrarla del todo: `DROP TABLE activity_authors;` (pierde solo la autoria). El frontend nuevo contra un backend viejo funciona: los campos no llegan y no se muestra nada de autoria.

## Interruptor

`VITE_FEATURE_COLLAB_VISIBLE=false|0|off|no` en el build apaga todo lo de frontend: la tarjeta vuelve a View y Edit, la pagina del viaje y el editor no dicen autoria ni acceso, y "Compartidos conmigo" vuelve a su frase anterior. Cableado como `VITE_FEATURE_CHANGE_QUEUE`: modulo `src/modules/collabVisibleFlag.ts`, `ARG` y `ENV` en `deploy/selfhost/frontend/Dockerfile`, `docker-compose.frontend.yml` (`FEATURE_COLLAB_VISIBLE`) y `.env.example`; en el servidor, poner `FEATURE_COLLAB_VISIBLE=false` y `./scripts/update.sh` (reconstruye el frontend). El cambio de backend no esta detras del interruptor: solo agrega campos.

## Lupa mobile (resumen; el detalle va en el PR)

Pulgar: More en la fila de acciones al pie de la tarjeta; las hojas salen de abajo y quedan sobre la barra y el teclado (primitiva `Sheet`). Objetivos de 44 px (opciones de la hoja, botones, More). Reflujo a 320 y 195 px sin scroll horizontal (`mobile-collab-visible.spec.ts`). Cada gesto tiene boton. Ninguna accion se repite: Share, Duplicate y Delete solo estan detras de More. Claro y oscuro (solo tokens), movimiento reducido (sin transiciones propias), nombres y `role="status"` dentro de la hoja (con una hoja modal abierta la pagina de atras esta inerte, por eso la region viva esta adentro).

## Pruebas

Unitarias: `collab-visible.test.ts` (interruptor y cableado, autoria en pagina y editor, chip, nota, tarjeta, "Compartidos conmigo", store), `share-sheet.test.ts` (estados, confirmacion, fallos, duplicar, hoja de More), mas el backend de arriba. e2e: `mobile-collab-visible.spec.ts` (proyectos `mobile` y `mobile-android`; con el build apagado, `COLLAB_VISIBLE_OFF=1`). Ajustada por el cambio de texto: `collaboration.test.ts` (frase de la tarjeta compartida).

## No cubierto

- El paso 3 del editor ("Review and share": casilla `#trip-public`, enlace, revocar, panel de personas) **no se movio a la hoja**: sus selectores los usan especificaciones de pila real (`real-stack-trips.spec.ts`) y de editor que no puedo correr aqui, y no queria debilitarlas. La hoja y el paso 3 usan las mismas llamadas, asi que no se contradicen, pero hay dos superficies para compartir (en pantallas distintas). Unificarlas es trabajo de un paquete con la pila real a mano.
- Presencia en tiempo real ("X esta editando") no existe en el backend y no se invento.
- Duplicar sin perdida (tramos, presupuesto, enlaces) pide una ruta de backend propia.
- Deshacer al borrar un viaje: el servidor borra de verdad.
- "Compartidos conmigo" que no carga sigue oculto en silencio.
- Telefonos reales, WebKit local (las especificaciones con Keycloak simulado fallan alli por el entorno; corre el trabajo `e2e-webkit` de CI), lectores de pantalla reales.
