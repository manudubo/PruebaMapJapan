// Usage: node measure.mjs [runs=7] [variants=comma list] [rates=1,4,6]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const RUNS = Number(process.argv[2] || 7);
const VARIANTS = (process.argv[3] || 'vanilla,preact,preact-naive,lit,svelte,solid').split(',');
const RATES = (process.argv[4] || '1,4,6').split(',').map(Number);
const DIST = path.resolve('dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = path.join(DIST, decodeURIComponent(u.pathname));
  if (p.endsWith(path.sep)) p += 'index.html';
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(b); } });
}).listen(0);
const port = server.address().port;

const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const mm = (a) => ({ med: med(a), min: Math.min(...a), max: Math.max(...a) });

function bytes(dir) {
  let js = 0, css = 0, jsB = 0, cssB = 0, jsRaw = 0;
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|css)$/.test(f.name)) {
    const b = fs.readFileSync(p); const g = zlib.gzipSync(b, { level: 9 }).length; const br = zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    if (f.name.endsWith('.js')) { js += g; jsB += br; jsRaw += b.length; } else { css += g; cssB += br; } } } };
  walk(dir);
  return { jsGzip: js, cssGzip: css, jsBrotli: jsB, cssBrotli: cssB, jsRaw };
}

async function once(browser, variant, rate) {
  const [dirName, q] = variant === 'preact-naive' ? ['preact', '?naive=1'] : [variant, ''];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await cdp.send('Performance.enable');
  await page.goto(`http://localhost:${port}/${dirName}/index.html${q}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  const load = await page.evaluate(() => ({ ready: window.__ready, mount: window.__ready - window.__t0, long: window.__long.slice(), rows: document.querySelectorAll('[data-key]').length, nodes: document.getElementsByTagName('*').length }));
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); const m = await cdp.send('Performance.getMetrics'); return m.metrics.find((x) => x.name === 'JSHeapUsedSize').value; };
  const heap0 = await heap();
  await page.evaluate(() => { window.__lat.length = 0; window.__long.length = 0; });
  const row = (k, r) => page.locator(`[data-key="${k}"] [data-role="${r}"]`);
  const settle = () => page.waitForTimeout(150);
  // reorder: open More on a100, Move down; delete: More on a120, Delete, Undo
  await row('a100', 'more').click(); await settle();
  await row('a100', 'down').click(); await settle();
  await row('a120', 'more').click(); await settle();
  await row('a120', 'delete').click(); await settle();
  await page.locator('[data-role="undo"]').click(); await settle();
  const act = await page.evaluate(() => ({ lat: window.__lat.slice(), long: window.__long.slice() }));
  const orderOk = await page.evaluate(() => { const k = [...document.querySelectorAll('[data-key]')].map((e) => e.getAttribute('data-key')); return k.indexOf('a100') === 101 && k.length === 200; });
  // typing
  await page.evaluate(() => { window.__lat.length = 0; window.__long.length = 0; });
  await page.locator('[data-key="a50"] [data-role="name"]').click();
  await page.keyboard.type('abcdefghijklmnopqrst', { delay: 60 });
  await page.waitForTimeout(300);
  const typing = await page.evaluate(() => ({ lat: window.__lat.filter((x) => x.l === 'input:name').map((x) => x.d), long: window.__long.slice() }));
  // memory: 20 interactions (menu already open on a100): 10 down + 10 up
  for (let i = 0; i < 10; i++) { await row('a100', 'down').click(); await row('a100', 'up').click(); }
  await settle();
  const heap1 = await heap();
  const lat = (l) => act.lat.filter((x) => x.l === l).map((x) => x.d);
  await ctx.close();
  return {
    mount: load.mount, ready: load.ready, loadLong: load.long.length, loadLongMs: load.long.reduce((a, b) => a + b, 0), rows: load.rows, nodes: load.nodes,
    more: lat('click:more')[0], reorder: lat('click:down')[0], del: lat('click:delete')[0], undo: lat('click:undo')[0],
    actLong: act.long.length, actLongMs: act.long.reduce((a, b) => a + b, 0),
    typeMed: med(typing.lat), typeMax: Math.max(...typing.lat), typeN: typing.lat.length, typeLong: typing.long.length,
    heap0, heap1, orderOk,
  };
}

const out = { runs: RUNS, bytes: {}, results: {} };
for (const v of VARIANTS) out.bytes[v] = bytes(path.join(DIST, v === 'preact-naive' ? 'preact' : v));
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
for (const rate of RATES) for (const v of VARIANTS) {
  const rs = [];
  for (let i = 0; i < RUNS; i++) { try { rs.push(await once(browser, v, rate)); } catch (e) { console.error(v, rate, 'run', i, e.message.split('\n')[0]); } }
  out.results[`${v}@${rate}x`] = rs;
  const k = (f) => mm(rs.map(f).filter((x) => x === x));
  console.log(v, rate + 'x', 'n=' + rs.length, 'mount', k((r) => r.mount).med?.toFixed(0), 'reorder', k((r) => r.reorder).med?.toFixed(0), 'del', k((r) => r.del).med?.toFixed(0), 'type', k((r) => r.typeMed).med?.toFixed(0));
  fs.writeFileSync('results.json', JSON.stringify(out, null, 1));
}
await browser.close(); server.close();
