# WP-17: planificador con IA en el telefono

Estado: hecho. Decision del dueno (PLAN.md, seccion 7, decision 5): recordar la clave en este dispositivo solo con opt-in explicito y reducir el primer paso a lo esencial; la clave NO pasa al servidor y la llamada a la IA sigue saliendo del navegador. Fila de `COVERAGE.md`: U43. Evidencia de origen: F4.

## Que cambia

Pantalla de pedido de "Plan with AI" (`frontend/src/pages/aiPlanner.ts`), con el interruptor encendido:

1. Arriba, el bloque de clave. Sin clave guardada: proveedor, clave (campo de contrasena, enmascarado) y la casilla **Remember my key on this device** (apagada por defecto, con su aviso). Con clave guardada: una linea ("Using the key saved on this device for <proveedor> (••••1234)"), el aviso de que "Forget key" borra la copia de este navegador y el boton **Forget key** (44 px).
2. Lo esencial: descripcion del viaje (destino y preferencias en una frase) y dias (3, 5, 7, 10, 14). El primer dia arranca 30 dias despues de hoy y una linea lo dice ("First day: ... Change it under More options.").
3. Una frase fija sobre lo que sale del dispositivo: "Your trip details and preferences go to <proveedor>. Your key goes only to <proveedor>, never to TravelMap." (sigue al selector).
4. **More options** (cerrado): ritmo, primer dia, cantidad exacta de dias, modelo, cargar modelos y probar conexion. El formulario completo anterior sigue alcanzable; todos los `id` se conservan.
5. Una clave pegada que empieza con `AIza`, `sk-or-` o `sk-` cambia el proveedor y lo anuncia (pista; no se envia nada).

Errores (palabras llanas, con salida): clave rechazada ("wrong, expired or revoked", boton **Use a different key** que borra la guardada y deja el cursor en el campo, mas **Back to request**), limite de pedidos (texto existente con su espera), sin conexion ("You are offline. Nothing was sent to <proveedor> and nothing was saved."). Ningun texto lleva la clave: `scrubSecrets` ya la quita de los mensajes del proveedor y hay prueba con un proveedor que la repite.

## Campos y toques (rotulados)

| | antes (main dff9b4f3) | despues, primera vez | despues, clave guardada |
|---|---|---|---|
| entradas del panel a la vista a 390x844 | 14 de 15 (medido) | 9 (medido) | 6 (medido) |
| preguntas distintas (un grupo de chips es una) | 8 (medido) | 5 (medido) | 2 (medido) |
| toques desde el planificador abierto hasta Generate | 5 o mas (estimado: clave, descripcion, selector nativo de fecha de 2 o mas, Generate) | 4 (contado en `mobile-ai-planner.spec.ts`: clave, recordar, descripcion, Generate) | 2 (descripcion, Generate) |

Las "entradas" cuentan inputs, selects y textareas visibles (cada chip es un radio). "Medido" = contadas en el navegador (Chromium con perfil de iPhone, 390x844); los toques que pasan por un selector del sistema no se miden aqui. La primera vez cuesta un toque mas por la casilla, pero ahorra la fecha; a partir de la segunda sesion solo quedan 2.

## Almacenamiento y modelo de amenazas

- Sin opt-in: igual que antes. La clave vive en una variable del modulo (`modules/ai/keyStore.ts`), se borra en `pagehide` y al cerrar sesion. Nada en storage, URL ni cookies.
- Con opt-in: `localStorage`, una entrada por cuenta, `travelmap.aiKey.<sub>` = `{"v":1,"provider":"...","key":"..."}` en texto plano (`modules/ai/rememberedKey.ts`). Sin cuenta no se ofrece la casilla.
- Por que localStorage y no IndexedDB: ambos son legibles por cualquier script del mismo origen y por quien abra el perfil del navegador; IndexedDB no mejora eso, y cifrarla con una clave guardada en el mismo navegador solo oculta el dato a una mirada casual. localStorage ademas queda cubierto por el borrado por prefijo de `auth/clientState.ts`. Es la primera cosa secreta que la app deja en el navegador despues de cerrar la pestana, y solo si la persona lo pide.
- Que NO hay: servidor, cookie, URL (la clave viaja en un encabezado, `x-goog-api-key` o `Authorization`, solo al proveedor elegido), registros (`console`), reporte de errores, analitica, copia sin conexion del viaje (WP-10) ni cola de cambios (WP-11). Hay pruebas: `ai-remember.test.ts` (ningun storage sin opt-in, ningun `console` con la clave, las fuentes de `offlineTrip/` y `changeQueue/` no mencionan la clave) y `mobile-ai-planner.spec.ts`.
- CSP, la mitigacion (`frontend/build/cspPlugin.ts`): `script-src 'self'` mas hashes de los scripts en linea del arranque, sin `unsafe-inline` para scripts (un script inyectado sin hash se bloquea); `connect-src` lista los origenes exactos (API, Keycloak, Open-Meteo, los dos proxies de noticias y, solo en `dashboard.html`, los tres proveedores de IA); `form-action 'self'`, `base-uri 'self'`, `default-src 'none'`. Limites honestos: `style-src` admite `unsafe-inline`, `img-src` admite los hosts de teselas y Wikimedia, y los dos proxies de noticias ya permitidos en `connect-src` serian un relevo posible para un script que ya corriera en la pagina. La CSP reduce la probabilidad, no hace la clave inaccesible. Por eso es opt-in, con una clave con limite de gasto.

## Borrado

- Cierre de sesion voluntario (`logout`): `clearAiKey()` (memoria) y `clearUserStorage()` (el prefijo `travelmap.aiKey.` esta en `USER_STORAGE_PREFIXES`, borra la de todas las cuentas del navegador).
- Borrado de cuenta (`accountDeleted`): `clearUserStorage()`.
- Un 401 que solo termina la sesion NO la borra (igual que la copia del viaje de WP-10): es la misma persona en el mismo dispositivo; la siguiente cuenta que entre usa su propia entrada y no ve la de otra.
- **Forget key** (boton visible) y **Use a different key** (tras un rechazo): borran la entrada de la cuenta y la de memoria.
- Interruptor apagado: al abrir el dialogo se borra cualquier clave que dejo una version anterior.

## Interruptor y reversion

`VITE_FEATURE_AI_REMEMBER` (por defecto encendido; `false`, `0`, `off`, `no` lo apagan), `src/modules/aiRememberFlag.ts`; en el servidor propio `FEATURE_AI_REMEMBER=false` en `deploy/selfhost/.env` y reconstruir (`./scripts/update.sh`; Dockerfile ARG, `docker-compose.frontend.yml`, `.env.example`). Apagado, el dialogo es el de antes: un solo pliegue "AI provider, key and dates" abierto sin clave, clave solo en memoria, sin casilla, sin Forget key, sin fecha por defecto, mismos textos de error (`ai-remember.test.ts`, bloque "with the switch off"). Reversion completa: un PR, `git revert -m 1`.

## Lupa mobile

1. Recorrido U43, costo arriba (rotulado). 2. Pulgar y teclado: Generate en el tercio inferior (barra fija sobre `--jp-kb`); con un teclado de 336 px, descripcion, clave y Generate quedan visibles (prueba). 3. Estados: errores de clave, limite y sin red con palabras y salida; clave guardada o no. 4. Objetivos de 44 px (chips, resumen, casilla, Forget key; prueba), reflujo a 320 y 195 px sin desplazamiento horizontal (prueba). 5. Datos: la clave solo con opt-in, por cuenta, borrada al cerrar sesion. 6. Nada repetido: la frase de privacidad esta una vez. 7. Fila U43.

## No cubierto

- Generacion con un proveedor real y una clave real (nunca se llama a uno en pruebas).
- Teclado real de iOS y Android, gestor de contrasenas que ofrece guardar el campo (`autocomplete=off` y atributos de exclusion como antes) y WebKit local: ver el informe del PR.
- La clave guardada no se cifra; quien tenga el dispositivo desbloqueado y el navegador abierto puede leerla (dicho en el aviso de la casilla).
- Un guardado en otro dispositivo o navegador no existe: cada uno pide la clave una vez.
- La migracion del overlay a `Sheet` (PLAN.md, fuera de alcance) no se hizo.
