import { describe, it, expect } from 'vitest';
import { etagOf, parseIfMatch } from './versioning';

// Pure: no database. The route behaviour is in routes/row-versions.test.ts.

describe('parseIfMatch', () => {
  it('reads one quoted version, strong or weak, with surrounding spaces', () => {
    expect(parseIfMatch('"3"')).toEqual({ kind: 'version', version: 3 });
    expect(parseIfMatch('W/"12"')).toEqual({ kind: 'version', version: 12 });
    expect(parseIfMatch('  "1"  ')).toEqual({ kind: 'version', version: 1 });
  });

  it('no header is "none"; the null a framework may hand over too', () => {
    expect(parseIfMatch(undefined)).toEqual({ kind: 'none' });
    expect(parseIfMatch(null)).toEqual({ kind: 'none' });
  });

  it('refuses everything else, including "match anything", which would be an overwrite by another name', () => {
    for (const bad of ['*', '3', '"3", "4"', '"abc"', '""', '"-1"', '"1.5"', '"1234567890"', 'W/3', '"3"x']) {
      expect(parseIfMatch(bad), bad).toEqual({ kind: 'invalid' });
    }
  });

  it('an empty header is invalid, not "none" (a client that sent the header meant something)', () => {
    expect(parseIfMatch('')).toEqual({ kind: 'invalid' });
  });
});

describe('etagOf', () => {
  it('is the form If-Match sends back', () => {
    expect(etagOf(7)).toBe('"7"');
    expect(parseIfMatch(etagOf(7))).toEqual({ kind: 'version', version: 7 });
  });
});
