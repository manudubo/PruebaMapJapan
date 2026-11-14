# Spikes de framework (A3): lista de 200 filas de actividad

Que es: la misma pantalla en 5 implementaciones (vanilla, Preact + signals, Lit, Svelte 5, Solid) para medir coste real
en un movil emulado. NO es producto: no se importa desde `frontend/`, no tiene pruebas y no esta en el workspace de npm.
Informe: `../research/03-framework-spike.md`.

Pantalla (identica en todos, mismo CSS en `shared/style.css`, datos en `shared/data.js`):
200 filas con boton de numero, input de nombre, input de hora, etiquetas, boton Details (abre notas), menu More
(Move up, Move down, Delete), borrar con snackbar y Undo, indicador "Saving / Saved" con autoguardado simulado.
El reordenado es por botones (alternativa WCAG 2.5.7); el arrastre por puntero no se implemento en los spikes
(en el editor real vive en `ui/sortable.ts`, 139 lineas, y es independiente del framework).

Variantes: `vanilla` (reconciliacion con clave a mano), `preact` (signals por campo; `?naive=1` usa estado plano y
re-renderiza toda la lista al teclear), `lit` (un `te-row` por fila, DOM de luz), `svelte` (runes), `solid` (store + For).

## Reejecutar

```bash
mkdir /tmp/spike && cp -r . /tmp/spike && cd /tmp/spike   # fuera del repo: tiene su propio package.json
npm install                                               # Vite 8, preact, lit, svelte 5, solid; playwright (use el del sistema)
node build-all.mjs                                        # dist/<candidato>/
PW_CHROMIUM=/ruta/a/chromium node measure.mjs 7           # 7 repeticiones x 3 niveles de CPU (1x, 4x, 6x); escribe results.json
# subconjunto: node measure.mjs 5 vanilla,solid 4         # args: repeticiones, variantes, tasas
```

`measure.mjs` sirve `dist/` por HTTP local, abre un contexto movil nuevo por repeticion (390x844, DPR 2, isMobile),
aplica `Emulation.setCPUThrottlingRate`, y mide: bytes gzip -9 y brotli q11 de JS+CSS, tiempo hasta pintar 200 filas
(dos rAF tras montar), latencia evento -> siguiente pintura (rAF + setTimeout 0, desde `event.timeStamp`) de
More / Move down / Delete / Undo, tareas largas (>50 ms), latencia por tecla escribiendo 20 caracteres en un input con la lista montada,
y heap JS tras GC antes y despues de 20 interacciones.

`real-editor/editor-perf.spec.ts.txt` es el spec de Playwright que mide el editor real con 200 filas en un dia
(renombrar a `tests/e2e/zz-a3-editor-perf.spec.ts` y correr con `cd tests && SKIP_REAL_AUTH=1 npx playwright test -c pw.local.config.ts zz-a3`;
borrarlo despues). Usa los fixtures `mockKeycloakLoggedIn`, `mockTripStore`, `apiRows`.

Resumen de tablas: `node summarize.mjs` (lee `results/results.json` copiado a la raiz, y `REAL=real20.json` para el editor real con 20 filas;
los datos crudos usados en el informe estan en `results/`). Prueba de jsdom: `CAND=svelte npx vitest run` (cambie `CAND` por cada candidato).
Variables del spec del editor real: `N` (filas, 200 por defecto), `RUNS` (5), `OUT` (JSON de salida); correr con `--project=chromium`.
