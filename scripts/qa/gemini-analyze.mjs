#!/usr/bin/env node
/**
 * Multimodal UX/UI & Bug Analyzer powered by Gemini API (free-tier friendly).
 * Reads Playwright telemetry + screenshots + previous report + open GitHub issues,
 * produces versioned markdown reports in docs/qa-reports/ and new-bugs.json.
 */
import fs from 'node:fs';
import path from 'node:path';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const RUN_DATE = process.env.QA_RUN_DATE || new Date().toISOString().slice(0, 10);
const OUT_DIR = path.resolve(process.env.QA_OUT_DIR || path.join('qa-artifacts', RUN_DATE));
const REPORTS_DIR = path.resolve(process.env.QA_REPORTS_DIR || 'docs/qa-reports');
const OPEN_ISSUES_PATH = process.env.QA_OPEN_ISSUES_FILE || '';

if (!GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable.');
  process.exit(1);
}

const telemetryPath = path.join(OUT_DIR, 'audit-telemetry.json');
if (!fs.existsSync(telemetryPath)) {
  console.error(`Telemetry file not found: ${telemetryPath}`);
  process.exit(1);
}

const telemetry = JSON.parse(fs.readFileSync(telemetryPath, 'utf8'));
const screenshotsDir = path.join(OUT_DIR, 'screenshots');
const screenshotFiles = (telemetry.capturedScreenshots || []).slice(0, 9);

const latestReportPath = path.join(REPORTS_DIR, 'latest.md');
const previousReport = fs.existsSync(latestReportPath)
  ? fs.readFileSync(latestReportPath, 'utf8').slice(0, 6000)
  : 'No hay reporte previo (primera corrida).';

let openIssues = [];
if (OPEN_ISSUES_PATH && fs.existsSync(OPEN_ISSUES_PATH)) {
  try {
    openIssues = JSON.parse(fs.readFileSync(OPEN_ISSUES_PATH, 'utf8'));
  } catch {
    openIssues = [];
  }
}

const promptText = `Eres un Senior QA Engineer & UX/UI Specialist auditando la aplicación web **TravelMap** (${telemetry.baseUrl}) en la fecha ${RUN_DATE}.

Analiza:
1. La telemetría E2E multi-resolución (Desktop 1440x900, Tablet 768x1024, Mobile 390x844).
2. Las capturas de pantalla adjuntas (evaluando jerarquía visual, contraste en light/dark mode, superposición de elementos, usabilidad mobile, legibilidad del mapa Leaflet y tarjetas).
3. El reporte anterior (para medir mejora continua: qué mejoró, qué regresionó y qué persiste).
4. Los GitHub Issues actualmente abiertos con label "qa-bot" (para NO duplicar bugs ya reportados).

--- TELEMETRÍA JSON ---
${JSON.stringify(telemetry, null, 2)}

--- REPORTE ANTERIOR (latest.md) ---
${previousReport}

--- OPEN QA-BOT ISSUES ---
${JSON.stringify(openIssues, null, 2)}

Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "scores": {
    "overall": 0,
    "ux": 0,
    "ui": 0,
    "functional": 0
  },
  "summary": "Resumen ejecutivo conciso en español (2-4 oraciones).",
  "deltaVsPrevious": "Comparación clara contra la corrida anterior (mejoras, regresiones, pendientes).",
  "bugs": [
    {
      "title": "Título corto y accionable del bug",
      "severity": "critical | high | medium | low",
      "viewport": "desktop | tablet | mobile | all",
      "route": "index.html | tokyo.html | dashboard.html | profile.html | auth",
      "stepsToReproduce": "Pasos concretos",
      "expected": "Comportamiento esperado",
      "actual": "Comportamiento observado",
      "duplicateOfIssueNumber": null
    }
  ],
  "uxRecommendations": [
    {
      "priority": "P1 | P2 | P3",
      "area": "Navegación | Mapa | Mobile | Dark Mode | Búsqueda | Auth | Performance",
      "observation": "Qué se observó en las capturas o telemetría",
      "suggestion": "Mejora concreta de UX/UI"
    }
  ],
  "reportMarkdown": "Reporte completo en Markdown (en español) con secciones: Resumen Ejecutivo, Scores (tabla), Comparativa vs Corrida Anterior, Resultados por Resolución (Desktop/Tablet/Mobile), Bugs Detectados, y Recomendaciones UX/UI Priorizadas."
}`;

const parts = [{ text: promptText }];

for (const file of screenshotFiles) {
  const fullPath = path.join(screenshotsDir, file);
  if (!fs.existsSync(fullPath)) continue;
  const base64Data = fs.readFileSync(fullPath).toString('base64');
  parts.push({ text: `Screenshot: ${file}` });
  parts.push({
    inlineData: {
      mimeType: 'image/png',
      data: base64Data,
    },
  });
}

async function callGemini() {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errBody.slice(0, 500)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error(`Empty Gemini response: ${JSON.stringify(data).slice(0, 500)}`);
  }

  const usage = data?.usageMetadata || {};
  console.log(
    `Gemini (${GEMINI_MODEL}) tokens — prompt: ${usage.promptTokenCount ?? '?'}, output: ${usage.candidatesTokenCount ?? '?'}, total: ${usage.totalTokenCount ?? '?'}`
  );

  return JSON.parse(rawText);
}

function updateChangelog(changelogPath, analysis) {
  const header = `# TravelMap QA Continuous Improvement Log

| Fecha | Overall | UX | UI | Functional | Bugs Nuevos | Reporte |
|-------|---------|----|----|------------|-------------|---------|
`;
  const newBugsCount = (analysis.bugs || []).filter((b) => !b.duplicateOfIssueNumber).length;
  const row = `| ${RUN_DATE} | ${analysis.scores?.overall ?? '-'}/100 | ${analysis.scores?.ux ?? '-'}/100 | ${analysis.scores?.ui ?? '-'}/100 | ${analysis.scores?.functional ?? '-'}/100 | ${newBugsCount} | [${RUN_DATE}.md](./${RUN_DATE}.md) |`;

  if (!fs.existsSync(changelogPath)) {
    fs.writeFileSync(changelogPath, `${header}${row}\n`);
    return;
  }

  const existing = fs.readFileSync(changelogPath, 'utf8');
  const lines = existing.split('\n');
  const filtered = lines.filter((line) => !line.startsWith(`| ${RUN_DATE} |`));
  const tableEndIdx = filtered.findIndex((l) => l.startsWith('|-------'));

  if (tableEndIdx !== -1) {
    filtered.splice(tableEndIdx + 1, 0, row);
    fs.writeFileSync(changelogPath, filtered.join('\n').trimEnd() + '\n');
  } else {
    fs.writeFileSync(changelogPath, `${header}${row}\n`);
  }
}

async function main() {
  const analysis = await callGemini();

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const datedReportPath = path.join(REPORTS_DIR, `${RUN_DATE}.md`);
  const changelogPath = path.join(REPORTS_DIR, 'CHANGELOG.md');

  const reportHeader = `<!-- Generated automatically by TravelMap Continuous QA (${GEMINI_MODEL}) on ${RUN_DATE} -->\n\n`;
  const fullReport = reportHeader + (analysis.reportMarkdown || analysis.summary || '');

  fs.writeFileSync(datedReportPath, fullReport);
  fs.writeFileSync(latestReportPath, fullReport);
  updateChangelog(changelogPath, analysis);

  const actionableNewBugs = (analysis.bugs || []).filter(
    (b) => !b.duplicateOfIssueNumber && ['critical', 'high', 'medium'].includes(b.severity)
  );
  fs.writeFileSync(path.join(OUT_DIR, 'new-bugs.json'), JSON.stringify(actionableNewBugs, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'analysis.json'), JSON.stringify(analysis, null, 2));

  console.log(`Saved report: ${datedReportPath}`);
  console.log(`Actionable new bugs: ${actionableNewBugs.length}`);
}

main().catch((err) => {
  console.error('Fatal error in gemini-analyze.mjs:', err);
  process.exit(1);
});
