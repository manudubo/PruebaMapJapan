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

## 3. No probado todavía (honesto)
Colaboración (invitar, aceptar, roles); `.ics`; portada con foto; reordenar, tránsitos, borrar lugar/destino con deshacer; alta y baja de passkeys y la regla del último; cambio de contraseña hasta el final; "Guardar para el viaje" sin conexión; pasada completa en oscuro y móvil; límites de tasa; impresión en producción; dispositivos reales.

## 4. Pendiente de limpieza
Las cuentas +21 y +22 siguen existiendo (la +23 se borró con el flujo de eliminación). El viaje de prueba de la cuenta +10 se conserva.
