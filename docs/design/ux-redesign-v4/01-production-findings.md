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
| Calendario: crear enlace (3,5 s), servir el `.ics` | Funciona; `text/calendar`, check-in/out, estancia, `REFRESH-INTERVAL` 1 h. Apagar el enlace: no pude confirmar el resultado (la prueba chocó con el estado de carga "taking longer than usual") |
| Reordenar con teclado (Espacio, flechas) y volver atrás | Funciona; anuncia "Dropped ... at position 2 of 3" |
| Borrar un lugar y deshacer | Funciona; "Undo is available", el lugar vuelve |
| Passkey: agregar (cuenta con contraseña) y abrir "Delete passkey?" | Funciona; el nombre es automático ("Chrome on Linux (fecha)") y no se puede renombrar |
| Lectura de pantalla | La región en vivo mezcla mensajes ocultos del mapa ("Click the map to drop a pin... Cancel Undo") con el estado real |

## 3. No probado todavía (honesto)
Rol Editor (solo se probó Viewer); apagar el enlace del calendario; portada con foto; tránsitos; borrar destino; borrar el último passkey y la regla; cambio de contraseña hasta el final; "Guardar para el viaje" sin conexión; pasada completa en oscuro y móvil; límites de tasa; impresión en producción; dispositivos reales.

## 4. Pendiente de limpieza
Las cuentas +21 (con un passkey y una invitación aceptada en el viaje 17) y +22 siguen existiendo; +22 tiene una invitación de Editor pendiente (la +23 se borró con el flujo de eliminación). El viaje de prueba de la cuenta +10 se conserva.
