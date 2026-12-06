# TravelMap Continuous QA & UX/UI Reports

Auditoría automatizada de **mejora continua** que corre cada **Lunes y Jueves a las 9:00 AM ART** (y bajo demanda desde GitHub Actions).

## Arquitectura (Híbrida — Mínimo consumo de tokens)

1. **Crawler determinístico (`scripts/qa/e2e-audit.mjs` — 0 tokens LLM):**
   - Recorre las rutas públicas y autenticadas en **Desktop (`1440×900`)**, **Tablet (`768×1024`)** y **Mobile (`390×844`)**.
   - Verifica consola, red, overflow horizontal, imágenes rotas, touch targets mobile, mapa Leaflet, búsqueda global y dark mode.
   - Captura screenshots clave y guarda `audit-telemetry.json`.
2. **Analizador multimodal (`scripts/qa/gemini-analyze.mjs` — `gemini-3.5-flash-lite` free tier):**
   - Evalúa las screenshots + telemetría + [latest.md](./latest.md) (corrida anterior) + issues abiertos (`qa-bot`).
   - Genera el reporte versionado `YYYY-MM-DD.md`, actualiza [latest.md](./latest.md) y [CHANGELOG.md](./CHANGELOG.md).
3. **Integración con GitHub (`.github/workflows/qa-continuous-audit.yml`):**
   - Abre un Pull Request con el reporte versionado.
   - Crea GitHub Issues (label `qa-bot`) para bugs nuevos (`critical` / `high` / `medium`), evitando duplicados.
   - Sube las screenshots y telemetría como Artifact de GitHub Actions (30 días).

## Configuración de Secrets en GitHub

En `Settings -> Secrets and variables -> Actions` del repositorio:

| Secret | Requerido | Descripción |
|--------|-----------|-------------|
| `GEMINI_API_KEY` | Sí | API Key gratuita de Google AI Studio |
| `QA_USERNAME` | Opcional | Usuario QA en Keycloak para probar flujos autenticados |
| `QA_PASSWORD` | Opcional | Password del usuario QA en Keycloak |

## Ejecución local

```bash
# 1. Solo crawler Playwright (0 tokens)
node scripts/qa/e2e-audit.mjs

# 2. Análisis completo con Gemini
GEMINI_API_KEY="tu-key" node scripts/qa/gemini-analyze.mjs
```
