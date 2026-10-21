# Place search scope, suggestions and Google Maps links

Owner feedback on the trip editor, and what was decided. Code: `frontend/src/modules/{countries,placeScope,suggestions,mapsLink}.ts`,
`frontend/src/pages/trip-edit/ui/countryPicker.ts`, `backend/src/routes/geocode.ts`, migration `0014_trip_countries.sql`.
Tests: `frontend/tests/{countries,placeScope,suggestions,mapsLink,trip-edit-scope-views,trip-edit-countryPicker}.test.ts`,
`backend/tests/adversarial/geocode.test.ts`, `tests/e2e/trip-edit-scope.spec.ts`.

## 1. Trip countries are chosen

The Trip tab has a multi-select country picker (ISO 3166-1 list, search by English or Spanish name or by alpha-2 code, chips with a
remove button, text only: no flags, no emoji, square corners). The choice is saved as `trips.countries` (`text[] NOT NULL DEFAULT '{}'`,
migration `0014_trip_countries.sql`, forward-only and idempotent, required by the schema guard).

API: `POST /trips` and `PATCH /trips/:id` accept `countries`: trimmed, upper-cased, `^[A-Z]{2}$` each, duplicates removed, at most 30
(counted on what was sent); anything else is a 422. `GET` returns it with every trip.

Old trips have `[]`. Then everything falls back to the countries written on the destinations (`tripCountryCodes`: chosen, else derived,
else none). The derivation resolves English, Spanish, French, German, Italian and Portuguese names and common aliases ("USA", "UK",
"Czech Republic") through `Intl.DisplayNames`, because the geocoder answers in Spanish.

## 2. Destination search scope

The editor's destination search sends `countrycodes` (lower-case, comma separated) to `/api/geocode`, which now forwards it to Nominatim.
Before, the proxy dropped `countrycodes` and `viewbox`, and the client's own country table only knew English names, so a trip whose
stops were stored as "España" or "Japón" was never restricted. With no country information the search is not restricted and the page
says nothing about it. "Add without a map location" stays.

A malformed scope is a 400 (`invalid_countrycodes`, `invalid_viewbox`), never silently ignored, and the scope is part of the proxy's cache key.

## 3. Place search scope (activities): 400 km

`MAX_PLACE_DISTANCE_KM = 400` (`placeScope.ts`). A place under a city can be a day trip: Madrid to Toledo (about 70 km), Takayama to
Shirakawa-go (about 50 km), Tokyo to Nikko (about 130 km) are far inside it; a homonym in another country (the "Retiro" of Lima) is not.

- the request carries a bounded viewbox (`bounded=1`) around the stop's city, when one can be drawn;
- the answer is filtered again by haversine distance, because a bound is a request and Nominatim may ignore it;
- results beyond 30 km carry "N km from <city>";
- when the filter removed results the box says "Only places within 400 km of <city> are shown";
- no viewbox is sent when the box would cross the antimeridian or touch a pole (the distance filter alone applies, haversine wraps);
- a stop without coordinates falls back to the trip's countries and has no distance rule;
- no country restriction is added when the stop has coordinates (a day trip may cross a border).

## 4. Suggestions

Wikidata candidates are fetched once per visit; the view re-picks from them on every change: exactly three cards while at least three
candidates remain; an added place is replaced by the next candidate (no refetch); nothing already on any day of the stop is offered
(same normalised name, or within 150 m); a failed or empty fetch hides the panel; a stop without coordinates asks nothing.

## 5. The Wikipedia place preview is gone

Dropped by owner decision: it looked poor and showed little of value (a disambiguation line and a link), and the alternative, Google
Places photos and ratings, costs money (below). `/api/place-info`, its panel, CSS and tests were removed; `/api/suggestions` stays.

## 6. "View on Google Maps" without the Places API

The buttons used to open raw coordinates (`...maps/search/?api=1&query=40.41,-3.70`). They now open the place:
`https://www.google.com/maps/search/?api=1&query=<name, city>` ([official Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)),
a text query Google resolves itself. No API key, no billing account, no quota. `googleMapsPlaceUrl` (`mapsLink.ts`) builds it: https and
`www.google.com` only, control characters removed, length limited, percent-encoded; the coordinate form only when there is no usable name
(the editor's default "Pinned place" is not one).

It is used when a place is added in the editor (so `maps_url` is stored; a link the owner pastes still wins), and wherever the viewer or
the editor preview shows a link for an activity or hotel with no stored `maps_url`.

**What this is not.** The exact Google place page (`query_place_id`), ratings, photos, opening hours and the "Powered by Google"
autocomplete need Google's place_id, which only the Places API returns, and that API requires a Google Cloud billing account. This is the
free alternative; the text search can land on a different place with a very generic name, which is why the owner can always paste an
exact link.
