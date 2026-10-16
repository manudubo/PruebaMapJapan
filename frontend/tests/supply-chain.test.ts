// Supply-chain guards (audit "dependencies"): packages the backend bundle
// imports at runtime must be dependencies, or `npm audit --omit=dev` and
// `npm ci --omit=dev` under-report what actually ships.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

const ROOT = resolve(__dirname, '../..');
const backend = JSON.parse(readFileSync(join(ROOT, 'backend/package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

/** Source files that end up in the production bundles, excluding dev-only entry points and test helpers. */
const DEV_ONLY = new Set(['dev.ts', 'seed.ts']);
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'test-utils' ? [] : sources(p);
    return /\.ts$/.test(n) && !DEV_ONLY.has(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}

describe('backend runtime packages are declared as dependencies', () => {
  const imported = new Set<string>();
  for (const f of sources(join(ROOT, 'backend/src'))) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/^(?:import|export)\s[^'"]*?from\s+'([^'./][^']*)'/gm)) {
      if (/^import\s+type\b/.test(m[0])) continue;
      const spec = m[1]!;
      if (spec.startsWith('node:')) continue;
      imported.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!);
    }
  }

  it('finds the runtime imports', () => {
    expect([...imported]).toEqual(expect.arrayContaining(['hono', 'pg', '@hono/node-server']));
  });

  it.each([...imported].sort())('%s is not only a devDependency', (pkg) => {
    expect(backend.dependencies[pkg] ?? null, pkg).not.toBeNull();
    expect(backend.devDependencies[pkg]).toBeUndefined();
  });
});
