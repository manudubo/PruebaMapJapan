// WP-19: the build switch VITE_FEATURE_TRIP_DOCS and how it is wired, that none of it is in a page's entry chunk, and the privacy
// guards: the documents are only on this device (no request, no log, no export, not in the saved trip copy).
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isTripDocsEnabled } from '@/modules/tripDocsFlag';

const root = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

describe('the build switch VITE_FEATURE_TRIP_DOCS', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['anything', true],
    ['false', false], ['FALSE', false], ['0', false], ['off', false], ['no', false], [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isTripDocsEnabled(flag)).toBe(expected);
  });

  it('is wired like the other switches: Dockerfile ARG and ENV, compose build arg, .env.example, the self-hosting doc', () => {
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_TRIP_DOCS=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_TRIP_DOCS=${VITE_FEATURE_TRIP_DOCS}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_TRIP_DOCS: ${FEATURE_TRIP_DOCS:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_TRIP_DOCS=true$/m);
    expect(read('docs/SELF-HOSTING.md')).toContain('FEATURE_TRIP_DOCS');
  });
});

describe('where it shows', () => {
  const page = read('frontend/src/pages/tripDetail.ts');

  it('the trip page loads it only behind the switch, only for a signed-in viewer, and only as a lazy chunk', () => {
    expect(page).toContain('const tripDocsOn = isTripDocsEnabled();');
    expect(page).toMatch(/if \(!tripDocsOn \|\| mode !== 'owner' \|\| !sub \|\| !trip \|\| !root\) return;/);
    const staticImports = page.split('\n').filter((l) => /^import\b/.test(l) && /tripDocs\//.test(l) && !/^import type\b/.test(l));
    expect(staticImports).toEqual([]);
    expect(page).toContain("import('@/modules/tripDocs/mount')");
    expect(read('frontend/src/modules/todayNowCard.ts')).not.toMatch(/tripDocs/);
  });

  it('is mounted for a stored copy too, so a ticket opens in a cold start without a connection', () => {
    expect(page).toMatch(/mountQueue\(record\.sub\);\s*mountDocs\(record\.sub\);/);
  });

  it('trip.html has the one section, hidden until it has something to say, after the saved-trip panel', () => {
    const html = read('frontend/trip.html');
    expect(html.match(/id="trip-docs"/g)).toHaveLength(1);
    expect(html).toMatch(/<section class="trip-docs" id="trip-docs" hidden><\/section>/);
    expect(html.indexOf('id="trip-docs"')).toBeGreaterThan(html.indexOf('id="offline-trip"'));
  });

  it('the sign-out guard asks about documents only behind the switch', () => {
    const guard = read('frontend/src/auth/signOutGuard.ts');
    expect(guard).toContain('isTripDocsEnabled() ? unsentChangeCount(sub, undefined, DOCS_COUNT_KEY_PREFIX) : 0');
    expect(guard).toContain("import('./signOutAsk')");
  });
});

describe('documents live only on this device', () => {
  const dir = resolve(root, 'frontend/src/modules/tripDocs');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  const code = (f: string): string => stripComments(readFileSync(join(dir, f), 'utf8'));

  it('no request leaves the module: no fetch, no XMLHttpRequest, no beacon, no socket, no API client, no logging', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const text = code(f);
      expect(text, f).not.toMatch(/\bfetch\s*\(/);
      expect(text, f).not.toMatch(/XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
      expect(text, f).not.toMatch(/from '@\/api\//);
      expect(text, f).not.toMatch(/console\./);
      expect(text, f).not.toMatch(/clientErrors|reportClientError/);
    }
  });

  it('the file picker does not use `capture` (iOS then offers Photo Library, Take Photo and Choose File)', () => {
    expect(code('view.ts')).not.toMatch(/capture/i);
    expect(code('view.ts')).toContain("'image/*,application/pdf'");
  });

  it('nothing but the count of documents goes to localStorage (never a name or a type)', () => {
    for (const f of files) {
      for (const m of code(f).matchAll(/(?:local|session)Storage|\.setItem\(([^)]*)\)/g)) {
        expect(m[0], f).not.toMatch(/label|name|mime/);
      }
    }
    expect(code('controller.ts')).toContain('storage.setItem(COUNT_KEY_PREFIX + sub, String(n))');
  });

  it('user text goes in with textContent, never innerHTML', () => {
    for (const f of files) expect(code(f), f).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
  });

  it('the saved trip copy, its refresh and the service worker know nothing of documents', () => {
    for (const f of readdirSync(resolve(root, 'frontend/src/modules/offlineTrip'))) {
      if (f === 'store.ts') continue; // the one place that names the stores: the database step v3
      expect(readFileSync(resolve(root, 'frontend/src/modules/offlineTrip', f), 'utf8'), f).not.toMatch(/tripDocs|docblobs/);
    }
    expect(read('frontend/public/sw.js')).not.toMatch(/tripDocs|docblobs|travelmap\.docs/);
  });

  it('no server file knows about documents: nothing to upload to, nothing to delete', () => {
    const backend = resolve(root, 'backend');
    const hits: string[] = [];
    const walk = (d: string): void => {
      for (const name of readdirSync(d, { withFileTypes: true })) {
        if (name.name === 'node_modules' || name.name === 'dist') continue;
        const full = join(d, name.name);
        if (name.isDirectory()) walk(full);
        else if (/\.(ts|sql)$/.test(name.name) && /tripDocs|trip_documents|docblobs/i.test(readFileSync(full, 'utf8'))) hits.push(full);
      }
    };
    if (existsSync(backend)) walk(backend);
    expect(hits).toEqual([]);
  });
});
