import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync('results.json'));
const real = JSON.parse(fs.readFileSync(process.env.REAL || 'real5.json'));
const med = (a) => { const s = a.filter(x=>x===x).sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const f = (a, d = 0) => `${med(a).toFixed(d)} (${Math.min(...a).toFixed(d)}-${Math.max(...a).toFixed(d)})`;
console.log('BYTES'); for (const [k, b] of Object.entries(r.bytes)) console.log(k, JSON.stringify(b));
const all = { ...r.results, ...real };
for (const rate of [1, 4, 6]) {
  console.log('\nRATE', rate);
  for (const [k, rs] of Object.entries(all)) { if (!k.endsWith('@' + rate + 'x')) continue;
    const g = (fn) => rs.map(fn);
    const mount = k.startsWith('real') ? g((x) => x.ready) : g((x) => x.mount);
    console.log(k.padEnd(16), 'n', rs.length, '| mount', f(mount), '| ready', f(g((x) => x.ready)), '| more', f(g((x) => x.more)), '| reorder', f(g((x) => x.reorder)), '| del', f(g((x) => x.del)), '| undo', f(g((x) => x.undo || NaN)),
      '| actLong', f(g((x) => x.actLong)), 'ms', f(g((x) => x.actLongMs)), '| loadLong', f(g((x) => x.loadLong ?? NaN)), '| type', f(g((x) => x.typeMed)), 'max', f(g((x) => x.typeMax)), 'typeLong', f(g((x) => x.typeLong ?? NaN)),
      '| heap0 MB', f(g((x) => x.heap0 / 1e6), 1), 'heap1', f(g((x) => x.heap1 / 1e6), 1), 'nodes', rs[0].nodes);
  }
}
