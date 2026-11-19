# WP-07: fechas y alta rapida

Paquete WP-07 de `PLAN.md` (Ola B). Hecho el 2026-11-19 sobre `main` en `6bdad3e7` (ya traia WP-00 a WP-06, WP-08, WP-09 y WP-18). Evidencia: F5 (`research/01`). Filas de `COVERAGE.md` que toca: U40, U41, U45, U51, U70, U71. Prueba: `tests/e2e/mobile-quick-create.spec.ts` (proyectos `mobile` y `mobile-android`, 390x844 y 360x740) y las pruebas de Vitest `date-shortcuts.test.ts` y `typed-time.test.ts`.

## Que cambio

| zona | antes | ahora |
|---|---|---|
| "New Trip" (`#new-trip-btn`) | arriba del documento (y=98) | en telefono (el mismo criterio que `<bottom-nav>`: hasta 640 px, salvo horizontal corto) flota sobre la barra inferior, borde derecho, 48 px de alto; mismo id, mismo nombre accesible, mismo manejador. Con el teclado abierto se esconde (la barra tambien se aparta). El pie de la pagina deja 72 px para que nada quede detras. Desde 641 px no cambia |
| hoja "Create New Trip" | nombre, descripcion, dos fechas | nombre, **atajos**, dos fechas, descripcion. La descripcion baja para que el nombre y los atajos queden juntos sobre el teclado |
| atajos de fecha (`modules/dateShortcuts.ts`) | no existian | inicio: "Today", "Next Monday", "Next month" (el dia 1); duracion: "3 days", "1 week", "2 weeks" y un campo "Days" numerico (1 a 366, `inputmode="numeric"`, Enter lo aplica y no envia el formulario). Escriben los `<input type="date">` nativos y disparan `input` y `change` como un picker, asi que min/max, mensajes y autosave corren igual. Un largo sin fecha de inicio empieza hoy. Cambiar el inicio mueve el rango entero. Estado con `aria-pressed` (peso y marco, no solo color) y una linea `role="status"` para lectores de pantalla |
| editor, paso Trip | solo pickers | los mismos atajos mientras el viaje no tiene fechas (nuevo, o nunca las tuvo). Un viaje con fechas no los muestra: un toque de mas no lo mueve |
| hora de un lugar y de un tramo (`modules/typedTime.ts`) | solo `<input type="time">` (rueda en iOS) | un interruptor por pantalla, "Type times" / "Use the time picker": convierte los campos de hora en texto con teclado numerico y los devuelve. La eleccion es del dispositivo (`localStorage`, `jp-time-entry`) y por defecto sigue la rueda nativa. Se acepta `0930`, `930`, `9:30`, `09.30`, `21`, y con marca de 12 horas (`9:30 pm`, `9 a. m.`); se guarda siempre `HH:MM` de 24 h, que es lo que guarda la API y lo que muestra la app (`tripClock` usa `h23`). Una hora invalida dice que esta mal (formato, hora, minutos), no se guarda y el mensaje se va al volver a teclear. Hasta que el texto es una hora valida, los manejadores de la pagina no se enteran (`input` se frena, `change` solo pasa si es valida) |
| textos | | area nueva `quick` (`i18n/catalog/{en,es}/quick.ts`, `i18n/areas/quick.ts`), voseo argentino |

## Medicion (estimada con el modelo de `research/01`; Chromium, compilacion de CI)

El modelo: 0.8 s por toque, 0.3 s por tecla, 0.6 s por giro de rueda, 1.2 s por pantalla o dialogo nuevo; un picker nativo cuenta 2 toques y 3 giros (supuesto de iOS, no medido). La prueba cuenta cada paso que hace una persona y comprueba lo que recibe la API.

| camino | toques | teclas | giros | pantallas | estimado | pasos |
|---|---|---|---|---|---|---|
| antes (T11, sigue disponible: dos pickers nativos) | 7 | 10 | 6 | 2 | 14.6 s | New Trip > nombre > picker inicio (2) > picker fin (2) > Create |
| ahora: atajos | **5** | 10 | 0 | 2 | **9.4 s** | New Trip > nombre > "Next month" > "2 weeks" > Create |
| ahora: inicio con picker, largo con atajo | 6 | 10 | 3 | 2 | 12.0 s | New Trip > nombre > picker inicio (2) > "2 weeks" > Create |

Iguales a 390x844 y 360x740, en `mobile` y `mobile-android`. Limites: es un modelo, no un cronometro; el "nombre" cuenta 1 toque aunque la hoja ya lo enfoca (conservador, igual que T11: en un telefono real el teclado puede no salir solo); el 5 depende de que el inicio sea hoy, el proximo lunes o el mes que viene, y cualquier otro inicio cuesta el picker (6). La hoja crece unos 330 px por los atajos (el boton Create sigue fijo abajo).

"New Trip": y=724 a 772 de 844 (390x844) y y=620 a 668 de 740 (360x740), con la barra inferior desde 787 / 683: dentro del 40 % inferior (umbral y>=506 de 844 de `research/01`), hoy en y=98.

## Principio 9 y la lupa

1. **Recorrido y costo.** J3 / U40, U41, U51, U70 (tabla de arriba, estimado; 390x844 y 360x740).
2. **Pulgar y teclado.** New Trip abajo a la derecha; con teclado se esconde. En la hoja, el nombre y los atajos van juntos y Create sigue fijo (`--jp-kb`). El interruptor de hora va bajo la lista de lugares, junto al compositor.
3. **Estados.** Sin red o con la sesion caducada New Trip no se muestra (la hoja y el aviso de sesion ya eran asi); si el trozo de los atajos no carga, la hoja abre igual y las fechas se escriben a mano; un numero de dias invalido y una hora invalida tienen mensaje propio con la accion ("Enter a number of days from 1 to 366", "Use a time like 09:30 or 9:30 pm").
4. **Alternativas y reflujo.** Todo es boton o campo; objetivos de 44 px (la prueba lo mide a 320 px); campos de 16 px (sin zoom de iOS); los atajos envuelven en filas, sin desborde a 320 px.
5. **Datos.** Solo `localStorage` con la preferencia "picker o teclado" (no es dato personal ni sale del dispositivo).
6. **Nada repetido.** El unico "New Trip" de la pantalla es el flotante: la cabecera y la barra inferior no lo tienen (la prueba cuenta 1). Un interruptor de hora por pantalla, no uno por fila.
7. **Cobertura.** Filas U40, U41, U45, U51, U70, U71 de `COVERAGE.md`; fila "Fechas" de `DEVICE-CHECKLIST.md` ampliada.

## Decisiones

- **New Trip flotante en vez de barra pegada o segundo boton.** Un segundo boton repite la accion (principio 9). Una barra pegada de ancho completo cuesta 60 px de pantalla siempre. El boton flotante solo mueve el existente a la zona del pulgar, a la derecha (la mano mas comun; sigue alcanzable con la izquierda); lo que tapa lo cubre el margen del pie. Desde 641 px y en horizontal corto (sin barra inferior) queda arriba.
- **Los atajos son botones que escriben los campos nativos**, no un calendario propio: la validacion, el picker y la accesibilidad nativos siguen siendo la fuente de verdad. Por eso se dispara `input` y `change`.
- **Atajos de inicio.** Sin ellos el camino con picker cuesta 6 toques y no llega a 5. "Hoy", "Proximo lunes" y "Mes que viene" son los inicios mas probables de un viaje que se planifica sobre la marcha; el picker nativo cubre el resto.
- **Hora tecleable como alternativa y a nivel de pantalla.** Un boton por fila no cabe en la fila compacta de 94 px (WP-06) ni respeta el principio 9; un interruptor por pantalla, que recuerda el dispositivo, cuesta un toque una sola vez. Nunca reemplaza la rueda: se vuelve con "Use the time picker". Los textos 12/24 h: se escribe en cualquiera de los dos, se muestra y guarda en 24 h, como el resto de la app.
- **Sin atajos en las fechas de una ciudad.** La fila de fechas de la ciudad esta sobre la primera fila de lugar; otros 44 px rompen el objetivo de WP-06 (y<600 y la fila entera a 360x740). El formulario de "Add to route" ya trae las dos fechas sugeridas. Si hace falta, es un paquete aparte.
- **Un viaje con fechas no muestra los atajos** en el editor, para que un toque de mas no mueva todo el viaje.

## Presupuesto de bundle

Los atajos y la hora tecleable entran en `trip-edit` (se usan al construir las vistas) y suman area `quick`. El dashboard solo carga los atajos al abrir la hoja (chunk propio), pero New Trip suma CSS a la pagina. Los techos que se tocan estan anotados con fecha en `frontend/build/bundle-budget.json`.

## Limites honestos (no verificado)

- Teclado numerico real de iOS y de Android, pickers nativos reales y el efecto del boton flotante con la barra de Safari: solo se probo en Chromium con el stand-in de teclado del repo (`DEVICE-CHECKLIST.md`, Ola B).
- WebKit: ver el PR (comando y resultado).
- Los tiempos son un modelo, no cronometro con personas.
- iOS no tiene la tecla `:` en el teclado numerico: por eso se acepta `0930` sin separador.

## Reversion

Los atajos y la hora tecleable son aditivos: quitar `dateShortcuts(...)` de `dashboard.ts` y `tripView.ts`, y `typedTimeField` / `timeEntrySwitch` de `activityRow.ts`, `transitZone.ts` y `cityView.ts` devuelve el comportamiento anterior (los modulos quedan sin uso y se borran con `quickDates.css` y el area `quick`). New Trip arriba: borrar el bloque `WP-07` de `dashboard.css`. La descripcion vuelve a ser el segundo campo de `dashboard.html` (y de `CREATE_FIELDS`).
