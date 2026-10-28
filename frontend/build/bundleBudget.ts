import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Bundle budget (PERF-01): measures the built `dist/` and compares it with `bundle-budget.json`.
 *
 * Two kinds of number, both gzip bytes (what crosses the network, level 9 so the figure is
 * deterministic and close to what a CDN or Caddy's `encode` sends):
 *  - totals: every JS file, every CSS file, and the single largest JS chunk;
 *  - per page: what the page's HTML loads up front (script, modulepreload and stylesheet
 *    links). Lazy chunks reached by a dynamic `import()` are not counted: they cost nothing
 *    until used and are covered by the totals.
 *
 * Pure functions, no Vite dependency: the test feeds them a temporary directory.
 */

export interface PageWeight {
  js: number;
  css: number;
}

export interface BundleMeasure {
  totalJs: number;
  totalCss: number;
  largestJs: { file: string; bytes: number };
  pages: Record<string, PageWeight>;
}

export interface BundleBudget {
  /** Why these numbers: the measured baseline they were set from. */
  note: string;
  totalJs: number;
  totalCss: number;
  largestJs: number;
  /** Ceiling for the up-front JS of any page. */
  pageJs: number;
  /** Ceiling for the up-front CSS of any page. */
  pageCss: number;
  /** Optional tighter ceilings for a named page (file name, e.g. `index.html`). */
  pageOverrides?: Record<string, Partial<PageWeight>>;
}

const gzipSize = (file: string): number => zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Asset URLs an HTML page loads up front, as paths relative to the dist root. */
export function upFrontAssets(html: string): string[] {
  const refs = new Set<string>();
  const tag = /<(script|link)\b[^>]*>/gi;
  for (const m of html.matchAll(tag)) {
    const t = m[0];
    const isScript = m[1]!.toLowerCase() === 'script';
    const rel = /\brel=["']([^"']+)["']/i.exec(t)?.[1]?.toLowerCase() ?? '';
    if (!isScript && rel !== 'modulepreload' && rel !== 'stylesheet') continue;
    const url = (isScript ? /\bsrc=["']([^"']+)["']/i : /\bhref=["']([^"']+)["']/i).exec(t)?.[1];
    if (!url) continue;
    const at = url.indexOf('assets/');
    if (at !== -1 && /\.(js|css)$/.test(url)) refs.add(url.slice(at));
  }
  return [...refs];
}

export function measureDist(dist: string): BundleMeasure {
  const assets = walk(path.join(dist, 'assets'));
  const sizes = new Map<string, number>();
  let totalJs = 0;
  let totalCss = 0;
  let largestJs = { file: '', bytes: 0 };
  for (const file of assets) {
    const rel = path.relative(dist, file).split(path.sep).join('/');
    const bytes = gzipSize(file);
    sizes.set(rel, bytes);
    if (file.endsWith('.js')) {
      totalJs += bytes;
      if (bytes > largestJs.bytes) largestJs = { file: rel, bytes };
    } else if (file.endsWith('.css')) {
      totalCss += bytes;
    }
  }
  const pages: Record<string, PageWeight> = {};
  for (const name of fs.readdirSync(dist).filter((f) => f.endsWith('.html')).sort()) {
    const weight: PageWeight = { js: 0, css: 0 };
    for (const ref of upFrontAssets(fs.readFileSync(path.join(dist, name), 'utf8'))) {
      const bytes = sizes.get(ref) ?? 0;
      if (ref.endsWith('.js')) weight.js += bytes;
      else weight.css += bytes;
    }
    pages[name] = weight;
  }
  return { totalJs, totalCss, largestJs, pages };
}

/** Every exceeded limit as a readable line; empty when the build is within budget. */
export function checkBudget(measure: BundleMeasure, budget: BundleBudget): string[] {
  const over: string[] = [];
  const check = (label: string, actual: number, limit: number) => {
    if (actual > limit) over.push(`${label}: ${actual} B gzip > budget ${limit} B (+${actual - limit})`);
  };
  check('total JS', measure.totalJs, budget.totalJs);
  check('total CSS', measure.totalCss, budget.totalCss);
  check(`largest JS chunk (${measure.largestJs.file})`, measure.largestJs.bytes, budget.largestJs);
  for (const [name, w] of Object.entries(measure.pages)) {
    const o = budget.pageOverrides?.[name];
    check(`${name} up-front JS`, w.js, o?.js ?? budget.pageJs);
    check(`${name} up-front CSS`, w.css, o?.css ?? budget.pageCss);
  }
  return over;
}

/** A markdown table for the CI job summary. */
export function summarize(measure: BundleMeasure, budget: BundleBudget): string {
  const row = (label: string, actual: number, limit: number) => `| ${label} | ${actual} | ${limit} | ${Math.round((actual / limit) * 100)}% |`;
  const lines = ['| Measure (gzip bytes) | Actual | Budget | Used |', '|---|---:|---:|---:|'];
  lines.push(row('total JS', measure.totalJs, budget.totalJs));
  lines.push(row('total CSS', measure.totalCss, budget.totalCss));
  lines.push(row(`largest JS chunk (${measure.largestJs.file})`, measure.largestJs.bytes, budget.largestJs));
  for (const [name, w] of Object.entries(measure.pages)) {
    const o = budget.pageOverrides?.[name];
    lines.push(row(`${name} up-front JS`, w.js, o?.js ?? budget.pageJs));
    lines.push(row(`${name} up-front CSS`, w.css, o?.css ?? budget.pageCss));
  }
  return lines.join('\n');
}
