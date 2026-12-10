// V4-09 measurement harness (run by hand, needs internet; not part of CI).
//   node measure-map.mjs <baseUrl> <city> <runs>
//   e.g. node measure-map.mjs http://localhost:4174/PruebaMapJapan tokyo 5
// Needs a Chromium (CHROME_EXE, default the Playwright one) and playwright-core (PW_CORE, default the repo's).
// Behind the agent proxy set PROXY=http://127.0.0.1:PORT; localhost is bypassed.
// For each mode (raster = the default, vector = ?map=vector on a VITE_MAP_VECTOR=1 build) and each run, in a fresh
// browser context (cold cache): time to the first drawn tile / first vector frame, bytes on the wire for the first view,
// and the frame-time distribution of a scripted pan + zoom sequence driven through the app's own Leaflet map.
// Headless Chromium here draws WebGL with SwiftShader (software), so the vector frame times are a worst case, not a phone.
const PW = process.env.PW_CORE || '../../../../node_modules/playwright-core/index.mjs';
const { chromium } = await import(PW);
const [, , base = 'http://localhost:4174/PruebaMapJapan', city = 'tokyo', runsArg = '5'] = process.argv;
const RUNS = Number(runsArg);
const exe = process.env.CHROME_EXE || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const proxy = process.env.PROXY ? { server: process.env.PROXY, bypass: 'localhost,127.0.0.1' } : undefined;

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const med = (a) => pct(a, 50);

async function one(browser, mode) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const net = { tiles: 0, tileBytes: 0, glyphs: 0, glyphBytes: 0, other3p: 0, other3pBytes: 0, jsBytes: 0 };
  const reqs = [];
  page.on('requestfinished', async (req) => {
    const u = req.url();
    let size = 0;
    try { size = (await req.sizes()).responseBodySize + (await req.sizes()).responseHeadersSize; } catch { /* ignore */ }
    if (u.includes('tile.openstreetmap.org')) { net.tiles++; net.tileBytes += size; }
    else if (u.includes('openfreemap.org/fonts')) { net.glyphs++; net.glyphBytes += size; reqs.push(decodeURIComponent(u.split('/fonts/')[1])); }
    else if (u.includes('openfreemap.org')) { net.tiles++; net.tileBytes += size; }
    else if (u.endsWith('.js') || u.endsWith('.mjs')) net.jsBytes += size;
    else if (!u.startsWith('http://localhost')) { net.other3p++; net.other3pBytes += size; }
  });
  await page.addInitScript(() => {
    window.__t = {};
    const start = performance.now();
    const tick = () => {
      const t = performance.now();
      if (window.__t.firstPaint === undefined) {
        const raster = document.querySelector('.leaflet-tile-loaded');
        const vec = document.querySelector('.jp-vector-basemap[data-ready="true"]');
        if (raster || vec) window.__t.firstPaint = t;
      }
      if (window.__t.firstPaint === undefined) requestAnimationFrame(tick);
    };
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(tick));
    window.__t.start = start;
  });
  const url = `${base}/${city}.html${mode === 'vector' ? '?map=vector' : ''}`;
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__t.firstPaint !== undefined, null, { timeout: 30000 });
  const firstPaint = await page.evaluate(() => window.__t.firstPaint);
  await page.waitForTimeout(2500);
  const netInitial = JSON.parse(JSON.stringify(net));
  // Frame times of a scripted interaction: 90 pan steps and 4 zoom steps, one per animation frame.
  const frames = await page.evaluate(async () => {
    const map = window.currentMap;
    const deltas = [];
    let last = performance.now();
    const next = () => new Promise((r) => requestAnimationFrame((t) => { deltas.push(t - last); last = t; r(); }));
    for (let i = 0; i < 90; i++) { map.panBy([i < 45 ? 14 : -14, i < 45 ? 6 : -6], { animate: false }); await next(); }
    for (let i = 0; i < 4; i++) { map.setZoom(map.getZoom() + (i % 2 ? -1 : 1)); for (let k = 0; k < 20; k++) await next(); }
    return deltas;
  });
  const mode_ok = await page.evaluate(() => ({ ready: !!document.querySelector('.jp-vector-basemap[data-ready="true"]'), raster: !!document.querySelector('.leaflet-tile-loaded') }));
  await ctx.close();
  return { mode, firstPaint, wallMs: Date.now() - t0, net, netInitial, frames, mode_ok, glyphRanges: reqs };
}

const browser = await chromium.launch({
  executablePath: exe,
  proxy,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const out = {};
for (const mode of ['raster', 'vector']) {
  const rs = [];
  for (let i = 0; i < RUNS; i++) rs.push(await one(browser, mode));
  out[mode] = {
    firstPaintMs: rs.map((r) => Math.round(r.firstPaint)),
    firstPaintMedian: Math.round(med(rs.map((r) => r.firstPaint))),
    frameP50: +med(rs.flatMap((r) => r.frames)).toFixed(1),
    frameP95: +pct(rs.flatMap((r) => r.frames), 95).toFixed(1),
    frameOver50ms: rs.flatMap((r) => r.frames).filter((d) => d > 50).length,
    frameCount: rs.flatMap((r) => r.frames).length,
    netFirstView: rs[rs.length - 1].netInitial,
    netAfterInteraction: rs[rs.length - 1].net,
    ok: rs.map((r) => r.mode_ok),
    glyphRanges: rs[rs.length - 1].glyphRanges,
  };
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
