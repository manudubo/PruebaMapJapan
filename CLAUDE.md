# Japan Itinerary 2026 — Claude Code Guide

## What this is
Multi-page PWA travel itinerary for a 30-day Japan trip (Feb–Mar 2026).
One HTML file per city, all sharing a single TypeScript entry point via Vite.
Deployed to GitHub Pages at `/PruebaMapJapan/`.

## Commands
```bash
npm run dev          # Dev server on http://localhost:3000 (opens browser)
npm run build        # tsc + vite build → dist/ (needs VITE_API_URL + VITE_KEYCLOAK_URL, or CSP_ALLOW_MISSING_ORIGINS=true for a demo-only build)
npm run preview      # Preview production build locally
npm run typecheck    # tsc --noEmit (no output, just type errors)
npm run test         # Vitest in watch mode
npm run test:run     # Vitest single run (for CI)
npm run test:coverage
npm run check:tiles  # opt-in, needs internet: 1 real tile per theme must not be a placeholder
```

## Architecture

### Pages
Each city has its own HTML file at root level:
`index.html`, `tokyo.html`, `nagoya.html`, `takayama.html`, `kyoto.html`,
`osaka.html`, `naoshima.html`, `hakone.html`, `tokyo2.html`

All pages load `src/main.ts`. The map is identified by `<div id="map" data-city="...">`.

### Key files
| File | Role |
|------|------|
| `src/data/itinerary.ts` | All city/day/activity data — single source of truth |
| `src/data/maps.ts` | Google Maps links per place |
| `src/data/tiles.ts` | Tile provider (URL, attribution, hosts) — feeds Leaflet, CSP img-src and tile guard tests |
| `src/types/index.ts` | All TypeScript interfaces (`Activity`, `Day`, `CityData`, etc.) |
| `src/main.ts` | App bootstrap — initializes theme, countdown, map, widgets |
| `src/modules/map.ts` | Leaflet map init for city pages and overview |
| `src/modules/search.ts` | Global search across all itinerary data |
| `src/modules/countries.ts`, `src/data/countries.ts` | ISO country list, picker search, trip countries (chosen, else derived from stops) |
| `src/modules/placeScope.ts` | Place search scope: 400 km radius around the stop, trip-country restriction |
| `src/modules/mapsLink.ts` | `googleMapsPlaceUrl`: free Google Maps search link by name (no Places API) |
| `src/modules/suggestions.ts` | Suggestion rules: 3 cards, replace on add, never planned places |
| `src/modules/theme.ts` | Light/dark mode, system preference detection |
| `src/modules/widgets.ts` | Weather (Open-Meteo API) and news (Google RSS) widgets |
| `src/modules/countdown.ts` | Trip countdown on index page |
| `src/components/Navbar.ts` | Web Component — city navigation bar |
| `src/components/SearchBar.ts` | Web Component — global search UI |
| `src/styles/main.css` | All styles, CSS custom properties for theming |
| `public/sw.js` | Service Worker for PWA/offline support |
| `public/manifest.json` | PWA manifest |

### Data shape
```
Itinerary → Record<cityKey, CityData>
CityData  → { name, center, zoom, hotel, dates, days }
days      → Record<dayKey, Day>
Day       → { label, color, hasOptions?, activities }
Activity  → { name, coords, notes, optional?, isGeneric? }
```

## Engineering standards
Follow Google Engineering Practices (https://github.com/google/eng-practices) for all code written or reviewed in this repo:
- CLs must be small and focused — one logical change per commit
- CL description: short imperative first line + WHY in body
- Approve when code improves health, not only when perfect
- Review comments: must-fix vs suggestion vs nit (prefix accordingly)
- Self-review your own diff before declaring done

## UI standards (owner rules, guarded by tests)
- Square corners everywhere: `--jp-radius: 0`, never a non-zero `border-radius` (also none on Leaflet controls, Keycloak theme, e-mails). `frontend/tests/ui-square-corners.test.ts`
- No emojis: use inline SVG icons (24 viewBox, `stroke="currentColor"`) or words; never convey state by glyph or colour alone. `frontend/tests/ui-no-emoji.test.ts`

## TypeScript rules (tsconfig.json)
- Strict mode ON — `strict: true`
- `noUnusedLocals` and `noUnusedParameters` — no dead variables
- `noEmit: true` — tsc is type-check only, Vite handles transpilation
- Path alias: `@/` → `src/`

## Testing
Vitest + jsdom. Tests live in `tests/`:
- `utils.test.ts` — pure utility functions
- `search.test.ts` — search module logic
- `modules.test.ts` — module initialization

Always run `npm run typecheck && npm run test:run` before committing.

## Deployment
- GitHub Actions deploys `dist/` to GitHub Pages on push to `main`
- Base URL default must stay `/PruebaMapJapan/` (`DEFAULT_BASE` in `frontend/build/basePath.ts`); `VITE_BASE=/` is only for the self-hosted frontend (`FRONTEND_MODE=selfhost`, docs/design/FRONTEND-SAME-ORIGIN.md)
- Node 22 required (see `engines` in package.json)

## External APIs (no keys required)
- Weather: Open-Meteo (`https://api.open-meteo.com`) — free, no auth
- News: Google RSS feeds — public
- Tiles: OpenStreetMap Foundation tile server (`tile.openstreetmap.org`) — keyless, light use only:
  keep the "© OpenStreetMap contributors" attribution visible, never bulk-prefetch or SW-cache tiles.
  Dark mode is a CSS filter on `.leaflet-tile-pane`. CartoDB basemaps now need an API key (placeholder tiles).
