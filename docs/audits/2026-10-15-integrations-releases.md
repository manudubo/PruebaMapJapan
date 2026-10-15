# Integraciones externas y continuidad entre releases

Fecha: 2026-10-15. Revisión complementaria a IAM, UX y operaciones. Alcance: código, workflows y scripts versionados; pruebas sin tocar producción. Los riesgos inferidos se distinguen de las reproducciones. No se cambiaron servicios, credenciales ni dependencias.

## Resultado y qué faltaba

La auditoría anterior mencionaba estos ámbitos, pero no había seguido cómo un fallo de terceros, una instalación parcial de PWA y dos releases concurrentes afectan al usuario. El repositorio tiene defensas útiles: geocoder autenticado, caché acotada, URL configurable, rate limit, timeout upstream, rechazo de redirects, validación de coordenadas; tiles con atribución; forecast del viaje con timeout y retry; SHA de checkout ligado al CI y acciones fijadas por hash. No basta con que cada pieza funcione por separado: faltan garantías en sus transiciones.

## IR-01 — La activación del SW elimina cachés que no pertenecen a esta aplicación

**P2, reproducido en simulación del código real.** `frontend/public/sw.js:71-75` enumera toda CacheStorage y elimina cualquier nombre diferente del actual. No filtra por prefijo `japan-trip-`. CacheStorage se comparte por origen, aunque los service workers tengan scopes distintos. En un origen Pages que hospede varios proyectos, esta activación puede eliminar los recursos offline de otra aplicación. No presupone que hoy exista otra aplicación con caché en ese origen.

Prueba con `node:vm`, leyendo el SW actual y simulando `caches.keys()` con `other-app-cache`, `japan-trip-old` y la caché nueva: activación eliminó **las dos primeras**, luego llamó a `clients.claim()`. Sin navegador ni red: demuestra la selección de nombres, no la topología real de Pages.

Aceptación: borrar únicamente nombres propiedad de esta aplicación y versiones retiradas según política; incluir prueba de caché ajena, dos proyectos con scope diferente y un rollback.

## IR-02 — Un SW con todos sus chunks opcionales fallidos todavía puede activarse y retirar el anterior

**P2, instalación parcial reproducida; impacto completo de pestaña antigua pendiente de E2E de dos releases.** `frontend/public/sw.js:43-59` sólo exige `/`, `index.html` y manifest. Los JS/CSS inyectados en `BUILD_ASSETS` se añaden mediante `Promise.allSettled`, igual que iconos y páginas opcionales. Si todos fallan, la promesa de instalación se resuelve y sólo hay un warning. El SW ya llamó a `skipWaiting()` (`:46`); activación retira la caché anterior (`:74`) y toma clientes (`:75`).

En la simulación, `cache.addAll(CORE_ASSETS)` tuvo éxito y **todos** los `cache.add` opcionales rechazaron: instalación resuelta, un warning, una llamada a skipWaiting y una a claim. Esto prueba que HTML presente no garantiza que el shell sea ejecutable offline. No implica que skipWaiting active un worker cuya propia instalación haya rechazado.

El caso de negocio es una conexión intermitente durante actualización: había una versión offline usable y ahora puede quedar HTML nuevo sin CSS/JS. También una pestaña antigua mantiene código antiguo, pero perdió sus chunks cacheados antes de una importación lazy. El defecto UX de lazy chunk ya consta en el informe anterior; aquí se identifica la transición de release que lo facilita.

Aceptación: distinguir recursos esenciales ejecutables de enriquecimiento; mantener activos los recursos que todavía necesitan clientes anteriores o coordinar actualización con el usuario; probar N abierto durante N+1, instalación parcial, pestaña suspendida en móvil, modo offline y editor con trabajo sin guardar. Evitar recargas automáticas indiscriminadas.

Fuente primaria sobre instalación, espera, skipWaiting y claim: [ciclo de vida del SW, web.dev](https://web.dev/articles/service-worker-lifecycle). El SW no es sólo una optimización de performance: es un gestor de versiones del cliente.

## IR-03 — Pages y backend tienen publicación independiente, sin barrera de contrato compartida

**P2, brecha comprobada en automatización; no se afirma incompatibilidad actual.** `.github/workflows/deploy-frontend.yml:3-16` y `.github/workflows/deploy-backend.yml:16-27` reaccionan por separado al CI y utilizan grupos de concurrencia distintos. Aunque ambos usan el SHA validado, no coordinan el orden ni verifican que el par cliente/API sea compatible. Además, el workflow backend publica a **Cloudflare Workers**, mientras el backend local descrito por el usuario se actualiza con scripts selfhost. No inferir que un push a main actualiza ese servidor.

El job Workers puede terminar verde sin publicar cuando falta token (`deploy-backend.yml:45-54`). Ese verde informa de la ejecución del workflow, no de que producción ejecuta el nuevo backend. La auditoría no consultó secretos de Actions ni afirma que ese camino esté habilitado.

`deploy/selfhost/scripts/update.sh:27-45` hace backup, pull, deploy y finalmente un **plan** de Keycloak. Puede existir un intervalo con frontend nuevo, backend anterior y configuración IAM todavía anterior. El plan explícito es una protección frente a cambios automáticos de IAM, pero requiere una estrategia de compatibilidad.

Aceptación: inventario visible de release frontend, API, esquema, configuración IAM y theme; matriz N/N-1; contratos aditivos y expand/contract; smoke del par realmente público; evidenciar backend omitido como estado distinto de publicado; declarar cómo se despliega el servidor local. No bloquear un frontend compatible por exigir versiones idénticas sin necesidad.

## IR-04 — Rollback del código no equivale a rollback de plataforma y datos

**P2, límite explícito documentado en scripts.** `deploy/selfhost/scripts/update.sh:8-10` propone volver al commit anterior y desplegar; señala correctamente que DB sólo migra hacia delante y que restaurar backup es otra operación. `deploy/selfhost/scripts/deploy.sh:62-77` migra antes de recrear servicios. Si falla la aplicación nueva después de migrar, el esquema nuevo ya existe mientras puede quedar código anterior.

No se encontró en estos scripts una prueba automática de compatibilidad del binario anterior con el esquema posterior ni una reversión automática basada en smoke funcional. `/health/ready` acredita disponibilidad/dependencias/esquema según sus checks, no que login, refresh, recuperación y edición conservan sus contratos.

Aceptación: ensayo aislado con escrituras antes y después del upgrade, aplicación anterior contra esquema nuevo, theme anterior/nuevo contra Keycloak candidato, y restauración integral coordinada. Medir pérdida de escrituras del intervalo y tiempo de recuperación. Mantener imágenes/artefactos anteriores identificados por digest; una reconstrucción desde un commit con bases o rangos de dependencias distintos no debe llamarse artefacto idéntico sin comprobarlo.

## IR-05 — Timeout y failover son inconsistentes entre los dos sistemas de widgets

**P2, inferencia directa de control de flujo.** `frontend/src/modules/widgets.ts:81` hace fetch de clima sin timeout; `:146-147` espera primero allorigins antes de intentar corsproxy; `:169` también hace fetch sin señal ni plazo. Si el primer proxy queda pendiente, no hay condición temporal de salida hacia el segundo. El loader permanece ocupado hasta que el navegador o la conexión fallen. Un endpoint caído con error inmediato y uno que acepta conexión sin completar son escenarios distintos.

En contraste, `frontend/src/modules/tripWeather.ts:260-278` limita también la lectura del JSON mediante AbortController y dispone de estado problem/retry. Es una implementación reutilizable del repo que conviene tomar como referencia antes de añadir otra dependencia. El geocoder frontend (`modules/geocoder.ts:29,43`) tampoco limita la espera local: el proxy limita su upstream, pero eso no cubre una conexión frontend→proxy bloqueada. La pérdida de clasificación 401/403/429 ya consta en AQ-06 y no se cuenta como hallazgo nuevo.

Aceptación: presupuesto de latencia total por widget, timeout de headers y cuerpo, cancelación al desmontar, estados degradados independientes y retry manual acotado. No lanzar retries automáticos sin distinguir consulta idempotente de operación sensible. Probar primer proxy colgado, JSON/XML truncado, respuesta vacía, ambos caídos, cambio de ciudad durante petición y restauración de red.

## IR-06 — El límite de respuesta del geocoder se comprueba después de cargar el cuerpo completo

**P2, límite de recursos insuficiente por inspección; no explotado contra producción.** `backend/src/routes/geocode.ts:171-172` ejecuta `await res.text()` y después compara `text.length` con `MAX_UPSTREAM_BYTES`. El nombre de constante promete bytes, pero length cuenta unidades UTF-16. Evita parsear un texto excesivo después de recibirlo; no evita descargarlo ni alojarlo completo antes de comprobar tamaño.

El riesgo depende de un upstream anómalo/comprometido o mal configurado, no de que el usuario controle libremente NOMINATIM_URL: esa URL es configuración del servidor y además los redirects están bloqueados. Concurrencia más respuestas grandes puede consumir memoria dentro de los ocho segundos permitidos. No es prueba de SSRF explotable.

Aceptación: lectura incremental con contador real de bytes y cancelación al superar el límite; Content-Length puede ser indicio temprano, nunca el único control. Probar cuerpo chunked sin longitud, longitud falsa, stream lento, Unicode y cancelación; asegurar que no se mantiene contenido completo en logs al fallar.

## IR-07 — El límite de Nominatim es por proceso, pero el contrato del proveedor es por aplicación

**P2 condicionado a escalar/recrear instancias; no incumplimiento probado hoy.** `backend/src/routes/geocode.ts:45-47,122-129` conserva caché y siguiente slot en memoria. Resuelve adecuadamente el proceso único, pero dos procesos, una migración con solapamiento o varios isolates Workers no comparten esos datos. Una sola réplica hoy no convierte esa propiedad en garantía para el futuro.

La [política oficial de Nominatim](https://operations.osmfoundation.org/policies/nominatim/) impone máximo de una petición por segundo para la aplicación completa, exige caché y prohíbe autocomplete. El proveedor debe poder cambiarse sin actualización del software: el proxy configurable facilita esto; el camino demo directo sigue teniendo endpoint compilado (`frontend/src/modules/geocoder.ts:37`). La documentación de la función exige búsqueda por acción explícita, una buena restricción que debe conservarse en UX.

Aceptación: declarar proceso único como limitación operativa o centralizar presupuesto/cache antes de escalar; coalescer búsquedas idénticas en vuelo; backoff ante 429/503 sin agravar incidentes; verificar política y atribución del proveedor al cambiarlo. No usar Nominatim público como servicio ilimitado ni enviar material personal/confidencial.

## Privacidad de dependencias: inventario de transferencias

| Camino | Datos observables por tercero | Garantía / límite |
|---|---|---|
| Geocoder producción proxy | Búsqueda de lugar, idioma e IP del backend | No envía bearer al proveedor; cache compartida de consultas en memoria. Texto libre puede incluir domicilio u otros datos personales. |
| Geocoder demo directo | Búsqueda, idioma e IP del visitante | Sin límite agregado entre navegadores ni cambio runtime de endpoint. |
| Tiles OSM | IP, Referer según política del navegador y coordenadas de teselas solicitadas | Puede revelar área explorada, no equivale a enviar el viaje completo. El SW los deja a red. |
| Open-Meteo | IP del visitante y coordenadas solicitadas | Viajes del usuario pueden señalar destino; widgets demo usan ciudades fijas. |
| allorigins/corsproxy | IP y URL Google RSS solicitada, consulta de ciudad/eventos | Son intermediarios adicionales de confianza; su ausencia de credenciales no elimina exposición de metadatos. |
| SMTP | Destinatario y contenido del mensaje | Aceptación SMTP no acredita entrega al buzón ni lectura por titular. La cadena SPF/DKIM/DMARC, rebotes y reputación requiere evidencia del dominio/proveedor. |

No se afirma incumplimiento legal: faltan audiencia, jurisdicción, aviso de privacidad y contratos. Antes de ampliar producto, definir minimización, lista de proveedores, retención y condiciones de uso. Los [términos oficiales de Open-Meteo](https://open-meteo.com/en/terms) deben contrastarse con el modelo comercial y volumen reales; no asumir que una API sin key carece de restricciones.

## Evidencia ejecutada y pendientes

- **PASS:** suites frontend `tests/geocoder.test.ts` y `tests/geocoder-proxy.test.ts`: 14/14 pruebas, dos archivos, 2.21 s. Validan el comportamiento mock previsto, no cuota agregada real del proveedor.
- **PASS como reproducción de defecto:** VM del SW real con mocks de CacheStorage: se instala con todos los recursos opcionales fallidos y borra caché ajena. No es una prueba E2E del navegador ni de pérdida real de trabajo.
- **Revisión estática:** workflows, scripts de update/deploy, plugin de versionado del SW, widgets, forecast y geocoder. No se publicaron builds, enviaron correos ni llamaron proveedores con datos personales.
- **Pendiente:** E2E con dos builds independientes y una pestaña persistente; fallos parciales y rollback con datos sintéticos; pruebas de stream grande; verificación de dominio de correo y entrega; cuotas, contratos y privacidad de proveedores según uso real.
- **No aplicable a este documento:** nuevos build/typecheck/coverage de aplicación; se añadió documentación y no se modificó código. No se declara cobertura medida de estas zonas.

La siguiente ronda útil es un laboratorio reproducible de dos releases, no más happy paths sobre un solo dist: cliente N abierto, API N+1, SW N+1 incompleto, conexión cortada, vuelta a API N y verificación del trabajo del usuario. Incluir explícitamente que la sesión sigue siendo de la misma persona y que datos privados no reaparecen al cambiar de cuenta; otra especialidad revisa los cachés autenticados en esta ampliación.
