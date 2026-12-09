# New-user walkthrough, production, 2026-12-08

Method: `docs/practices/new-user-walkthrough.md`. Fresh account (+45), 390 x 844, cold device, production. Pictures were looked at, not only the DOM text.

## Findings (screen, what a new person sees, why it costs, change)
1. **First visit, dashboard** (about 4 s): "Still loading your trips. The server is taking longer than usual. You can wait, or try again." A normal first load (2.8 to 3.7 s) triggers a message that reads like a failure. Fix: the slow notice must only appear when something really is slow; show the last known list at once when there is one.
2. **After Create trip, editor**: a blank page with only "Loading trip..." for about 3.7 s. Fix: paint the trip name, dates and the route skeleton from what the person just typed, then fill.
3. **Create trip dialog**: first thing is a "Plan with AI" banner that needs "your own AI provider key" (a barrier before the first success), then the name, six quick buttons, a bare "Days" box, two native date fields and a description. Fix: name first; dates as one compact choice; AI offered only to people who have it set up (or after the trip exists).
4. **Editor, empty route**: the sentence "Each city becomes a numbered stop on the map" appears twice (helper under the search and inside the empty card). Fix: say it once.
5. **Editor, first city**: after picking Lisbon a "Dates for Lisbon" form asks for arrival and departure that are already the trip's own dates. Fix: add the first city with the trip dates at once; "Change dates" afterwards.
6. **Editor, city card**: "0 places" with only a pencil and a red trash can, same weight, no word saying what comes next. Fix: a text action ("Add places") as the main one; delete tucked into the edit view or a menu.
7. **Every page**: Language, Theme and Privacy sit under the content (half a screen in the editor and the dashboard) while an Account tab exists. Fix: settings in Account; a small Privacy link only.
8. **Dashboard empty state**: "New Trip" at the top and "Create your first trip" below do the same; a dashed placeholder icon sits over a heading that already says it. Fix: one action, no placeholder.
9. **Landing**: the heading "Your next trip, perfectly planned." and the line "Plan your next trip." say the same; the picture is a Japanese shrine with Japanese text for a planner that is for any place. Fix: one sentence; a neutral or rotating photo.
10. **Sign-up** (seen earlier): account, then a passkey page whose way out ("Get a code by email") is a small link. On devices without passkeys the e-mail code should be the main path.

## Not a defect
The editor's top bar is cleaner than feared: Share and Budget are icons, Plan and Map is one switch. The conclusion of the first review about "five doors" was too strong.

## Estado tras la implementación (2026-12-08)
Hechos: 1, 2 (primer pintado, aviso lento a 8 s, lista en caché, shell del editor), 3, 4, 5, 6, 7, 8, 9 (texto), 10 (CSS/JS, sin WebAuthn).
Pendientes: foto neutra para la portada (no hay imagen libre en el repo); detectar dispositivo con WebAuthn pero sin passkey utilizable (requiere plantilla -vN); e2e verificados con build de CI (API :8787, KC :8080): `session-lifecycle` y `mobile-ai-planner` pasan; `mobile-session-doubt` (8) y `trip-create-dialog-a11y` 'Escape does nothing while...' fallaban igual en la línea base 5434707: sus specs probaban el diálogo de crear que ya no espera (creación optimista). Corregidos: `mobile-session-doubt` dispara ahora el 401 con un DELETE en el editor (8/8 pasan) y `trip-create-dialog-a11y` comprueba el traspaso inmediato al editor.
Despliegue: frontend + `keycloak-apply.sh`.

## Medido en producción tras el despliegue (2026-12-09, cuenta +45, 390x844)
- Panel con la lista guardada en el dispositivo: primera tarjeta a ~250-280 ms (antes la lista esperaba 2,8-3,7 s al servidor); el aviso "Still loading" no aparece.
- Crear viaje: el editor se abre a ~1,0 s con nombre, fechas y tres bloques de ruta; el id real llega a ~3,7 s (antes ~3,7 s de pantalla en blanco).
- Revisadas con captura: diálogo de crear (nombre primero, fechas plegadas, IA como enlace), editor temprano y listo (ruta vacía con la frase una sola vez), pie solo con Privacidad.
- Se creó el viaje "Prueba primer pintado" en la cuenta +45; se conserva como dato de prueba.

## Portada neutra (2026-12-09)
La foto del santuario se sustituyó por una ilustración propia (mapa de curvas de nivel con ruta punteada), `landing-photo-v2-*`, 3 a 39 KB, sin licencia de terceros; vista a 390 y 1280 px, claro y oscuro. Pendiente de desplegar: solo frontend (`update.sh`), no hace falta `keycloak-apply.sh`.

## Segundo recorrido (2026-12-09, cuenta +45, 390x844)
Hallazgo: en el paso de ruta, bajo el buscador se apilaban dos avisos ("Añadida X con las fechas del viaje" y "Cambiar fechas"), y "Cambiar fechas" quedaba separado de la ciudad a la que afecta.
Arreglo: se quitó el aviso (el anuncio para lectores de pantalla se conserva con `announce`) y "Cambiar fechas" pasó al menú Más de cada tarjeta de ciudad, junto a Eliminar (botones de 44 px).
Pruebas: los e2e abren el menú Más antes de eliminar una ciudad. El helper `openEditor` ahora espera a que desaparezca el esqueleto (`#te-shell`): con la pintura temprana, "listo" ya no significa "editor montado", y el test de "sin conexión" cortaba la red antes de cargar los módulos perezosos. No es un fallo de la app: el usuario real está en línea al montar.
