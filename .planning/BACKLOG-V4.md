# Backlog v4.0 — Owner-reported items 2026-10-16

> 2026-12-06: this backlog is closed (14 of 17 shipped, see below). The UX work continues in `docs/design/ux-redesign-v4/`.

Items raised by the owner in a single batch. Full descriptions, file targets, and implementation notes per item.
Summary in `ROADMAP.md` section "v4.0 Product Growth".

> [!NOTE]
> **Estado de Reconciliación con el Código (Auditoría 2026-10-26):**
> Todos los 17 ítems de este backlog fueron verificados contra el código fuente y el historial de Git (`main`). **14 están 100% implementados (Shipped)**, **1 fue descartado por decisión de diseño (F6 Dropped)** y **2 de investigación fueron evaluados y cerrados (E1, E2)**.
>
> | Ítem | Estado | PR / Commit / Archivos Clave | Resumen de Implementación |
> |---|---|---|---|
> | **B1** — Orden cronológico de paradas | ✅ Shipped | PR #76 (`d9dfc0a`) | `modules/destinationOrder.ts`, `store.ts`, `routeView.ts` |
> | **B2** — Ancho y wrapping de pestañas | ✅ Shipped | PR #27 / `trip-view.css` | `max-width: min(240px, calc(100vw - 48px));` con wrap legible |
> | **B3** — Validación temprana de solapamiento | ✅ Shipped | `cityView.ts` L60 | `findDestinationOverlap` inline en el picker antes de guardar |
> | **U1** — Límites dinámicos de fecha (`min`/`max`) | ✅ Shipped | `cityView.ts`, `tripView.ts` | `end.min = start.value` y `start.max = end.value` automáticos |
> | **U2** — Subformulario de fechas al agregar ciudad | ✅ Shipped | `routeView.ts` | `dateSubForm` con `suggestDestinationDates` en inserción |
> | **F1** — Botón explícito "Edit days" | ✅ Shipped | `routeView.ts` | Botón `te-edit-days-btn` visible en `te-row-actions` |
> | **F2** — Países visitados en el viaje | ✅ Shipped | PR #76 / Migración 0014 | `trips.countries`, selector de países y chips en `tripView.ts` |
> | **F3** — Búsqueda de destinos acotada a países | ✅ Shipped | PR #76 (`d9dfc0a`) | `placeScope.ts`, `geocoder.ts`, forwarding de `countrycodes` |
> | **F4** — Búsqueda de lugares acotada a la ciudad | ✅ Shipped | PR #76 (`d9dfc0a`) | `placeScope.ts`, `cityView.ts`, límite 400 km + etiquetas de distancia |
> | **F5** — Sugerencias de lugares icónicos | ✅ Shipped | PR #76 (`d9dfc0a`) | `suggestions.ts`, endpoint `/api/suggestions` (Wikidata SPARQL) |
> | **F6** — Previsualización Wikipedia | ⛔ Dropped | PR #76 (Fase 49) | Descartado por lentitud y diseño; reemplazado por Maps (`mapsLink.ts`) |
> | **F7** — Sección "Today" en detalle de viaje | ✅ Shipped | PR #98 (`34c726e`) | `todayCard.ts`, `tripDetail.ts` ("Today in [City]" y cuenta regresiva) |
> | **F8** — Widget "Today" en el dashboard | ✅ Shipped | `dashboard.ts` | `renderTodayWidget` con viaje activo o cuenta regresiva del próximo |
> | **I1** — Consola Keycloak solo por Tailscale | ✅ Shipped | PR #77 (`c1a618a`) | `KC_ADMIN_VIA_TAILSCALE=true` en Caddy por cabecera de Tailscale |
> | **I2** — Auto-registro de usuarios | ✅ Shipped | PR #25 (`41f43d4`) | Habilitado en realm (`registrationAllowed: true`) en Pages y Selfhost |
> | **E1** — Atribución Leaflet / OpenStreetMap | 📋 Evaluado | Concluido | Mantenido conforme a licencia ODbL sin recargar la interfaz |
> | **E2** — Evaluación de Google Maps API | 📋 Evaluado | Concluido | Places API descartada por costos; se adoptaron enlaces directos por nombre |


---

## Bugs

### B1 — Chronological ordering in route list
**Files:** `frontend/src/pages/trip-edit/views/routeView.ts`, `store.ts`

The destination list must always render sorted by `start_date` ascending. Today, adding a city appends it to the end regardless of dates, causing the list to appear in manual-insertion order (e.g. Buenos Aires 22–24 Oct appearing as stop #1 while Mendoza 18–20 Oct is stop #2).

Rules:
- On render, sort destinations by `start_date`; destinations without dates go last.
- On insert (after U2 is done), insert at the correct chronological position.
- Two destinations may share at most one day (last day of A = first day of B = transition day).
- Manual reorder (drag / ▲▼) should warn if the new order contradicts dates, not silently allow it.

### B2 — Tab text truncated for long city names
**Files:** `frontend/trip.html`, `frontend/src/styles/main.css`

`<a class="dest-tab">` has no `max-width`, so "Ciudad Autónoma de Buenos Aires" wraps or clips without ellipsis and without a native tooltip.

Fix:
- Add `max-width` (e.g. `160px`) on `.dest-tab` with `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`.
- Ensure the `title` attribute carries the full name (the template already has it; verify it's set on dynamic tabs too).

### B3 — Overlap validation error shown too late
**Files:** `frontend/src/pages/trip-edit/model.ts`, `frontend/src/pages/trip-edit/views/cityView.ts` (destination date fields), `backend/src/routes/trips.ts`

The server returns "Destinations may only share their first/last day" only after an attempted save. By then the user has already committed to the dates.

Fix:
- In the date-picker for a destination's start/end dates, validate overlap against sibling destinations client-side (same logic already in `model.ts`) and show an inline error before the save fires.
- Related to U1 (the `min` attribute already prevents most invalid ranges; overlap with siblings is the remaining case).

---

## UX — Date pickers

### U1 — End-date min bound
**Files:** `frontend/src/pages/trip-edit/views/tripView.ts`, `cityView.ts`

When editing any "Ends" date input (trip or destination), the browser's native date picker must grey out dates before "Starts".

Fix:
- On `input`/`change` of the "Starts" field, set `endInput.min = startInput.value`.
- If "Ends" is already set to a date earlier than the new "Starts", clear it and show a validation message.
- For destination date inputs, also set `max` to the trip's `end_date` and `min` no earlier than the trip's `start_date`.

### U2 — Ask for dates when adding a destination
**Files:** `frontend/src/pages/trip-edit/views/routeView.ts`, `frontend/src/pages/trip-edit/ui/placeBox.ts`

After the user selects a city in "Add a destination", show an inline date sub-form (two `<input type="date">` fields) before the "Add" button becomes active.

Design:
- Pre-populate suggested dates: start = day after last destination ends; duration = same as previous destination (fallback: 3 days).
- `min` for start = trip `start_date` (if set); `max` for end = trip `end_date` (if set).
- Apply U1 (end `min` = start value) within this sub-form.
- On confirm, insert the destination in chronological order (B1).
- Free-text / pasted-link paths also open the date sub-form.

---

## Route editor

### F1 — Clearer "Edit itinerary" button per city
**File:** `frontend/src/pages/trip-edit/views/routeView.ts`

Currently clicking the destination name navigates to the city editor. This is not discoverable.

Fix:
- Add a secondary button with a pencil/calendar icon labeled "Edit days" to the destination row actions (`te-row-actions`), next to the ▲/▼/🗑 buttons.
- On mobile, the button is always visible (don't hide behind hover).

### F2 — Show visited countries on Trip tab
**Files:** `frontend/src/pages/trip-edit/views/tripView.ts`, `frontend/src/pages/trip-edit/model.ts`

The `country` field already exists on each destination. Derive unique countries and show them in the Trip tab as a summary.

Implementation:
- Add a `countries(trip)` helper in `model.ts` that returns `Array.from(new Set(trip.destinations.map(d => d.country).filter(Boolean)))`.
- Render as pill badges in the trip summary section, below the date range.
- This list feeds F3 (search context).

---

## Contextual search

### F3 — Destination search scoped to trip countries
**Files:** `frontend/src/modules/geocoder.ts`, `frontend/src/pages/trip-edit/placeSearch.ts`, `routeView.ts`

Nominatim supports `countrycodes` (comma-separated ISO 3166-1 alpha-2, e.g. `ar,cl`).

Implementation:
- Derive `countrycodes` from the trip's destination list (F2) using a country-name → ISO code lookup table (small static map for the most common travel countries, fallback to no filter).
- Pass `countrycodes` as a soft bias (Nominatim does not guarantee it restricts results, but it strongly prioritizes them).
- Do not use `bounded=1` — the user must still be able to add cities outside the trip countries.

### F4 — Place search scoped to city
**Files:** `frontend/src/modules/geocoder.ts`, `frontend/src/pages/trip-edit/views/cityView.ts`

Nominatim supports `viewbox=lng1,lat1,lng2,lat2` as a bounding box bias.

Implementation:
- When opening the city editor, pass the destination's `lat`/`lng` as center and compute a `viewbox` of ±1.5° (~150 km) to cover same-day excursions (e.g. Takayama → Shirakawa-go, Madrid → Toledo).
- Use `bounded=0` so results outside the box are still shown if the query matches them.
- In the result list, show a distance label (e.g. "68 km from Takayama") for results more than 30 km from the city center.

---

## Discovery

### F5 — Iconic-place suggestions per city
**Files:** `frontend/src/pages/trip-edit/views/cityView.ts`, new backend endpoint `/api/trips/:id/destinations/:destId/suggestions`

Always show 3 suggestions below the day editor. When a suggestion is added to the itinerary, replace it with the next one (never suggest what's already in the itinerary).

Data source options (in priority order):
1. **Wikidata SPARQL** (preferred): free, no key, good coverage. Query: top tourist attractions/landmarks for a given city, ranked by Wikipedia page views or `wd:P18` (image) presence. Cache results per city in the backend for 24 h.
2. **OpenTripMap** (fallback): OSM-based, free tier, structured categories. Requires sign-up for API key.
3. **Foursquare Places** (paid): richer data, global coverage.

Backend: new `GET /api/suggestions?lat=…&lng=…&city=…` endpoint that queries Wikidata and returns `[{name, description, lat, lng, imageUrl, wikiUrl}]`. Cached.

Frontend: render as a horizontal scroll of 3 cards with photo, name, and "+ Add" button.

### F6 — Place info preview when adding an activity

> **DROPPED by owner decision (Phase 49).** The Wikipedia preview was ugly and of little use (a disambiguation line and a link), and the richer alternative, Google Places photos and ratings, needs a billing account. The panel, its CSS, `/api/place-info` and the tests were removed; `/api/suggestions` (F5) stays. "View on Maps" now opens the place by name through the free Maps URL (`docs/design/PLACE-SCOPE-AND-LINKS.md`). The text below is kept as history.
**Files:** `frontend/src/pages/trip-edit/placeSearch.ts`, `cityView.ts`, new backend endpoint

When a place is selected in "Add a place", show an inline preview panel before confirming:
- Cover photo
- Short description (first sentence of Wikipedia extract)
- External link ("View on Wikipedia" / "View on Google Maps")

Data source: Wikipedia API (`/api/rest_v1/page/summary/{title}`) + Wikimedia Commons for the thumbnail. No key required.

If a Google Places API key is available in the environment, upgrade to Photos API + rating + opening hours.

Implementation:
- After geocode resolves, fire a parallel request to the backend's `/api/place-info?name=…&lat=…&lng=…` endpoint.
- Render as a collapsible panel below the search result before the "Add" button.
- If the request fails or returns nothing, skip the preview silently (it's purely additive).

---

## Trip viewer

### F7 — "Today" section in trip.html when trip is active
**Files:** `frontend/src/pages/tripDetail.ts`, `frontend/trip.html`

Logic:
- Compare `today` with each destination's `start_date`/`end_date`.
- If a destination is active, find the matching day in its `days` array and surface its activities.
- Render as a sticky or pinned card at the top of the page: "Today in [City]: [list of activities]".
- If trip hasn't started: show the departure countdown (reuse the existing countdown module).
- If trip is over: hide the section entirely.

### F8 — Dashboard "today" widget
**Files:** `frontend/src/pages/dashboard.ts`, `frontend/dashboard.html`

On dashboard load:
- Check if any trip has `start_date ≤ today ≤ end_date`.
- If yes: fetch that trip's full data, find today's destination and day, render a "What's happening today" card at the top of the dashboard.
- If no active trip: find the next upcoming trip and show its departure countdown.
- If no trips at all: keep the current "Create your first trip" CTA.

---

## Infrastructure

### I1 — Keycloak admin console only via Tailscale
**Files:** `terraform/keycloak/main.tf`, Railway/Nginx proxy config, `SETUP.md`

Goal: the Keycloak admin console (`/auth/admin/`) is only reachable when connected to the server's Tailscale network (effectively a VPN).

Status (OWNER-ADMIN-02): the SSH-tunnel idea does NOT work for the browser console (hostname mismatch, 3p-cookies iframe 404 on the public URL). Delivered instead: `KC_ADMIN_VIA_TAILSCALE` gate (on by default, closed until `KC_ADMIN_TAILSCALE_LOGIN` is set) on the `Tailscale-User-Login` header set by `tailscale serve`; `kcadm.sh` as fallback. The CGNAT-range idea below is obsolete (the proxy never sees the tailnet source address through Funnel/serve). Unverified against a live Tailscale.

Plan:
1. **Network layer**: configure the Railway service or a Nginx/Caddy reverse proxy to return 403 on `/auth/admin/*` for requests not originating from Tailscale IP ranges. Tailscale CGNAT range: `100.64.0.0/10`.
2. **Terraform**: add a `keycloak_user` resource in `terraform/keycloak/main.tf` for the owner's admin account (realm = `master`, role = `admin`). Credentials go in `local.tfvars` (already gitignored). Variable names: `admin_username`, `admin_password`.
3. After applying, disable the default `admin/admin` account or change its password.
4. Document the Tailscale connect → admin console workflow in `SETUP.md`.

Note: relates to S-19 from `ANALISIS-REPO.md` (`KC_ADMIN_CLIENT_SECRET`/`manage-users` over-privilege already fixed in v3.2). This item is about the *human* admin access path, not the service account.

### I2 — Enable user registration
**Files:** `terraform/keycloak/main.tf`, `frontend/src/`, landing page

Terraform:
- Set `registration_allowed = true` on the realm.
- Add `verify_email` as a default required action to prevent junk registrations.
- Consider `registration_email_as_username = true` for simplicity.

Frontend:
- Add "Don't have an account? Sign up" link on the login screen (Keycloak theme `login.ftl` already supports this if `realm.registrationAllowed` is true — verify template variable).
- On the landing/home page, add a visible "Create a free account" CTA.

---

## Exploratory / research

### E1 — Leaflet attribution
The OSM ODbL license **requires** visible credit. The "© OpenStreetMap contributors" text cannot be removed. Options:
- Restyle the attribution control to blend with the app's design (font, colors, border).
- Move it to a less prominent position (it's already `bottomright` in Leaflet's default).
- Accept it as-is (recommended for now; not worth the effort of a custom tile source just for attribution placement).

### E2 — Google Maps evaluation
Cost: $200/month free credit = ~28,000 map loads/month at $7/1000 (Dynamic Maps). For personal/small-group use: effectively $0.

Benefits over current stack:
- Better tile quality (especially Japan, where OSM coverage varies).
- Google Places API: photos, ratings, opening hours — ideal for F6.
- Places Autocomplete: better than Nominatim for fuzzy/ambiguous queries.
- Street View integration.

Recommendation: implement F5 and F6 using open sources (Wikidata, Wikipedia) first. If data quality is insufficient, introduce Google Places API for F6 only (no need to replace the map tiles). Full Google Maps migration is a larger effort and not necessary until scale demands it.
