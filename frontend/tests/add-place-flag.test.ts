// WP-13, the build switch and where its code lives.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isAddDefaultEnabled } from '@/modules/addPlaceFlag';
import { recallLastDay, rememberLastDay, LAST_DAY_KEY_PREFIX } from '@/pages/trip-edit/lastDay';
import { USER_STORAGE_PREFIXES } from '@/auth/clientState';

const root = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');

describe('the build switch VITE_FEATURE_ADD_DEFAULT', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['anything', true],
    ['false', false], ['FALSE', false], ['0', false], ['off', false], ['no', false], [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isAddDefaultEnabled(flag)).toBe(expected);
  });

  it('is wired like the other switches: Dockerfile ARG and ENV, compose build arg, .env.example', () => {
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_ADD_DEFAULT=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_ADD_DEFAULT=${VITE_FEATURE_ADD_DEFAULT}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_ADD_DEFAULT: ${FEATURE_ADD_DEFAULT:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_ADD_DEFAULT=true$/m);
  });

  it('the city view loads the add-place code only behind the switch and only as a lazy chunk', () => {
    const view = read('frontend/src/pages/trip-edit/views/cityView.ts');
    expect(view).toContain('const addDefaultOn = isAddDefaultEnabled();');
    expect(view).toContain('if (addDefaultOn && addedSlot && addTools) {');
    expect(view).toContain("import('../addPlace')");
    // No static value import of the chunk, of the link reader, or of the geolocation helper (types are erased).
    const staticImports = view.split('\n').filter((l) => /^import\b/.test(l) && !/^import type\b/.test(l) && /addPlace'|googleMapsLink|changeQueue\//.test(l));
    expect(staticImports).toEqual([]);
    // Nothing else in the editor's entry reaches the link reader or the location helper either.
    for (const file of ['placeSearch.ts', 'ui/placeBox.ts', 'store.ts', 'app.ts']) {
      expect(read(`frontend/src/pages/trip-edit/${file}`), file).not.toMatch(/googleMapsLink|changeQueue\/geo/);
    }
  });

  it('the location helper is the WP-11 one, called only from a tap handler of the lazy chunk', () => {
    const chunk = read('frontend/src/pages/trip-edit/addPlace.ts');
    expect(chunk).toContain("from '@/modules/changeQueue/geo'");
    expect(chunk).not.toMatch(/watchPosition|navigator\.geolocation\.getCurrentPosition/);
    // locateOnce is referenced once, inside the click handler of "Use my location".
    expect(chunk.match(/locateOnce\(/g)).toHaveLength(1);
    expect(chunk.indexOf("useBtn.addEventListener('click'")).toBeLessThan(chunk.indexOf('locateOnce('));
  });
});

describe('the day last edited, on this device only', () => {
  it('is kept under a per-account prefix that sign-out clears', () => {
    expect(USER_STORAGE_PREFIXES).toContain(LAST_DAY_KEY_PREFIX);
  });

  it('round-trips a date per trip and ignores anything that is not a date', () => {
    window.localStorage.clear();
    rememberLastDay('7', '2026-03-01');
    expect(recallLastDay('7')).toBe('2026-03-01');
    expect(recallLastDay('8')).toBeNull();
    rememberLastDay('7', 'tomorrow');
    rememberLastDay('', '2026-03-02');
    expect(recallLastDay('7')).toBe('2026-03-01');
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}9`, '<script>');
    expect(recallLastDay('9')).toBeNull();
  });

  it('never sends anything to a server', () => {
    const source = read('frontend/src/pages/trip-edit/lastDay.ts');
    expect(source).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|api\/client/);
  });
});
