# UX v4: hallazgos en producción (2026-12-06)

Medido sobre `https://legion-server.tailad4a36.ts.net` (Funnel, mismo origen), con Playwright + Chromium y un autenticador virtual WebAuthn, contra cuentas de prueba. Complementa las secciones 8 a 12 de `00-research-and-audit.md`. Todo lo de abajo es **observado en producción**, salvo lo marcado "no probado". Capturas fuera del repo (sesión de trabajo).

## 1. Flujos del IdP probados de punta a punta
| Flujo | Resultado |
|---|---|
| Registro (usuario nuevo, sin contraseña) -> passkey -> OTP por correo | Funciona (3 altas) |
| Inicio de sesión: usuario -> passkey -> "Try another way" -> contraseña | Funciona; 3 pasos para usar contraseña en cuentas con passkey |
| Recuperación por correo (OTP) y fijar contraseña | Funciona; el código es válido 10 min; no inicia sesión solo después |
| Inicio de sesión con la contraseña nueva | Funciona |
| Perfil: idioma ES, exportar datos (descarga), abrir "Cambiar contraseña" (pide OTP) | Funciona |
| Eliminar cuenta: reautenticación (passkey, "otra forma", contraseña) -> escribir correo -> borrar | **Funciona**; termina en `account-deleted.html` (6 s), explica que los respaldos conservan copia hasta 14 días |
| Tema del IdP | `japan-trip-v3` (marca TPlan) está **activo** en producción |

## 2. Hallazgos (ordenados por impacto)
1. **Errores de view transition sin manejar** en consola al navegar (producción).
2. **Búsqueda de lugares ~2,3 s**, resultados en idiomas mezclados y duplicados.
3. **Correos**: siempre en español aunque la UI esté en inglés; remitente "TravelMap" frente a la marca TPlan; asunto inconsistente (verificación empieza por el código, recuperación no). El comentario de `backend/src/email/otp-message.ts` aún dice "Japan Trip".
4. **Reenvío de código**: espera de hasta ~527 s en la verificación; es muy larga para un OTP.
5. **Contraseña en cuenta con passkey**: tres clics; sin sesión automática tras recuperar.
6. **Sin conexión**: recargar un viaje no guardado muestra un error con jerga.
7. **Modo "Hoy"**: la tarjeta no muestra hora, ETA ni clima.
8. **Planner con IA**: solo BYOK, textos y gustos con sesgo Japón (`frontend/src/modules/ai/tastes.ts`), defectos visuales (sección 8 del informe base).
9. **Dashboard y editor en móvil**: el botón flotante tapa tarjetas; "No dates yet" / "Dates not set yet" duplicado; portadas grises; cinco controles por fila; el interruptor Plan/Mapa se solapa con los selectores del pie.
10. **Página de viaje en móvil**: la primera pantalla no muestra ninguna fila del itinerario.
11. **Crear viaje** tarda ~5 s.
12. Un inicio de sesión con passkey tras cerrar sesión no encontró el campo de usuario (puede ser el guion de prueba): **reprobar**.

## 2b. Segunda tanda (2026-12-06): colaboración y flujos del editor
Probado en producción con +10 (dueño) y +21 (invitado, contraseña fijada por recuperación).

| Flujo | Resultado |
|---|---|
| Invitar a un correo sin cuenta, a uno inexistente y a uno mal escrito | Respuesta neutra ("si esa persona tiene cuenta"), no revela si existe; el mal escrito se valida. Bien |
| Invitar a uno mismo | Dice "enviada"; debería avisar |
| Lista "People on this trip" tras enviar | **No se actualiza** hasta recargar; la invitación aparece como "Pending: has not accepted yet, válida hasta 20 Dec". Debe aparecer al instante |
| Invitado: panel "Invitations" en el panel principal (Accept, Decline, Decline and block) | Funciona; aceptar mueve el viaje a "Shared with me" |
| Invitado: el estado vacío "Plan your first trip" (con el título duplicado) domina la primera pantalla aunque tenga invitaciones o viajes compartidos | Mejorar: las invitaciones primero |
| Invitado con rol Viewer en el editor | Los botones de editar y borrar están deshabilitados (el servidor no deja), pero **siguen visibles**, igual que "Add a destination", "Changes save automatically" y "Share". Mejor ocultarlos. Copia rota: "You have the Viewer role on this trip, which is owned." (falta el dueño) |
| Correo de la cuenta en el IdP a 390 px | Se parte a mitad de palabra ("manudubovis+21@gmail.co / m") |
| Cuenta sin passkey: inicio de sesión | Va directo a la contraseña (correcto); sin "Try another way" |
| Calendario: crear enlace (3,5 s), servir el `.ics` | Funciona; `text/calendar`, check-in/out, estancia, `REFRESH-INTERVAL` 1 h. Apagar el enlace pide confirmación ("Yes, turn it off") y funciona (`DELETE /api/trips/17/calendar`, 200); hay además "Download file" (`.ics` de una sola vez, `lisboa-y-oporto.ics`). Corrección: en la tanda anterior lo di por no confirmado por error de mi guion |
| Reordenar con teclado (Espacio, flechas) y volver atrás | Funciona; anuncia "Dropped ... at position 2 of 3" |
| Borrar un lugar y deshacer | Funciona; "Undo is available", el lugar vuelve |
| Passkey: agregar (cuenta con contraseña) y abrir "Delete passkey?" | Funciona; el nombre es automático ("Chrome on Linux (fecha)") y no se puede renombrar |
| Lectura de pantalla | La región en vivo mezcla mensajes ocultos del mapa ("Click the map to drop a pin... Cancel Undo") con el estado real |

## 2c. Tercera tanda (2026-12-06): rol Editor y el resto
| Flujo | Resultado |
|---|---|
| Invitar a una cuenta cuyo alta no terminó (nunca inició sesión) | La invitación no se crea y el dueño no se entera ("Invitation sent" igual). Tras el primer inicio de sesión de esa cuenta, la reinvitación sí funciona |
| Rol Editor | Acepta, edita lugares (borrar y deshacer funciona). El panel Compartir explica "Only the owner can share this trip publicly, stop sharing it or manage who collaborates". Sin Budget. Pero el listado "Before you share" (checklist) se muestra a quien no puede compartir, y "Delete Lisboa" está activo (la regla "cambiar destinos" lo permite; confirmar que es intencional) |
| Dueño: lista de personas | Ofrece "Offer ownership" y "Remove" (transferencia de propiedad **no probada**) |
| "Add transport" | Crea un registro vacío al instante ("Train: Lisboa to Oporto, no time to no time"); si se abandona queda un duplicado. Placeholder del número con sesgo Japón ("Hikari 503 or JL 082") |
| Quitar un tránsito | Funciona con deshacer; el aviso dice "Deleted “train”" en minúscula |
| Portada con foto (PNG 800x450) | `PUT /api/trips/{id}/cover` 200 |
| Crear viaje y borrarlo desde Trip details | El diálogo "Delete this trip?" es claro (nombre, qué se pierde, irreversible); `DELETE /api/trips/{id}` 200 |
| Borrar el único passkey de una cuenta con contraseña | Permitido (correcto). La regla del último passkey en cuentas **sin** contraseña no se probó aquí (la cubre `idp-passkey-last.spec.ts`) |
| "Save for the trip" | Con la pantalla "1 of 4" el guardado tarda varios segundos (>10); tras completarse, `trip.html` abre sin conexión con el plan. En offline, `dashboard.html` y `trip-edit.html` muestran "Can't reach the sign-in service", sin ofrecer abrir el viaje guardado |
| Móvil 390 px, claro y oscuro, 6 pantallas | Sin desbordes horizontales. Objetivos pequeños: en el viaje (chip H 32x32; chips 1, 2, 3 28x28) y la casilla "Make this trip public" 22x22. El selector flotante Plan/Mapa **también aparece en Budget y Share**, donde no tiene sentido, y tapa "Exchange rates". En oscuro el panel principal queda con mucho vacío |
| Impresión (PDF A4) | Viaje: una página limpia (sin mapa, sin horas ni notas visibles, "Added by you" repetido, y imprime los selectores Idioma y Tema del pie). Editor: 2 páginas con la barra de navegación, el mapa y los controles |

## 3. No probado todavía (honesto)
Transferir propiedad ("Offer ownership"); borrar un destino con lugares; regla del último passkey en cuentas sin contraseña; límites de tasa (no se golpeó producción a propósito); dispositivos reales (iOS Safari, PWA instalada); Firefox y WebKit; pasada de oscuro en pantallas de escritorio.

## 4. Pendiente de limpieza
Las cuentas +21 (con un passkey y una invitación aceptada en el viaje 17) y +22 siguen existiendo; +22 tiene una invitación de Editor pendiente (la +23 se borró con el flujo de eliminación). El viaje de prueba de la cuenta +10 se conserva.
