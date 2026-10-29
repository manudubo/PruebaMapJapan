// Lighthouse summary for the CI job page (PERF-01). Usage: node scripts/ci/lhci-summary.mjs [dir]
// Reads the lhr-*.json files `lhci collect` leaves in .lighthouseci and prints a markdown table of the
// category scores and the lab metrics (LCP, FCP, TBT, CLS) per URL, to stdout and to
// $GITHUB_STEP_SUMMARY when set. It never fails the job: the gate is the lhci assertion in security.yml.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] ?? '.lighthouseci';
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^lhr-.*\.json$/.test(f)) : [];
if (files.length === 0) {
  console.log(`lhci-summary: no lhr-*.json in ${dir}`);
  process.exit(0);
}

const num = (audits, id) => audits[id]?.numericValue ?? NaN;
const rows = files.map((f) => {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const a = j.audits;
  const pct = (c) => Math.round((j.categories[c]?.score ?? 0) * 100);
  return `| ${new URL(j.finalUrl).pathname} | ${pct('performance')} | ${pct('accessibility')} | ${Math.round(num(a, 'largest-contentful-paint'))} | ${Math.round(num(a, 'first-contentful-paint'))} | ${Math.round(num(a, 'total-blocking-time'))} | ${num(a, 'cumulative-layout-shift').toFixed(3)} |`;
});
const table = ['| Page | Performance | Accessibility | LCP ms | FCP ms | TBT ms | CLS |', '|---|---:|---:|---:|---:|---:|---:|', ...rows].join('\n');
const text = `### Lighthouse (lab run on the CI host with Lighthouse default throttling; not a real phone)\n\n${table}\n`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
