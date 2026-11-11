// Replays esbuild with one target over every JS and CSS file of a build and prints the failures as JSON.
// Usage: node scripts/check-browser-floor.mjs <dist-dir> <target>
// Run as a child process by tests/build-target.test.ts: esbuild cannot load inside the jsdom test environment.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'esbuild';

const [dir, target] = process.argv.slice(2);
const assets = readdirSync(join(dir, 'assets'));
const failures = [];
let checked = 0;
for (const f of assets) {
  const loader = f.endsWith('.js') ? 'js' : f.endsWith('.css') ? 'css' : null;
  if (!loader) continue;
  checked++;
  try {
    await transform(readFileSync(join(dir, 'assets', f), 'utf8'), { loader, target, format: loader === 'js' ? 'esm' : undefined, logLevel: 'silent' });
  } catch (e) {
    failures.push(`${f}: ${e?.errors?.[0]?.text ?? String(e)}`);
  }
}
console.log(JSON.stringify({ checked, failures }));
