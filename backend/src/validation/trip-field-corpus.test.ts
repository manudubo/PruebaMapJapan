import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CreateTripSchema } from './schemas';

// Server half of contracts/trip-field-corpus.json. The frontend half
// (frontend/tests/trip-field-corpus.test.ts) runs the same cases through the
// client validator; together they prove "the form accepts it => the API accepts it".

type Part = string | { repeat: [string, number] } | { concat: Part[] };
interface Case {
  id: string;
  name: Part;
  description: Part;
  start_date: Part;
  end_date: Part;
  cover: Part;
  client: 'ok' | 'reject';
  server: 'ok' | 'reject';
}

const corpus = JSON.parse(
  readFileSync(join(__dirname, '../../../contracts/trip-field-corpus.json'), 'utf8'),
) as { cases: Case[] };

function expand(p: Part): string {
  if (typeof p === 'string') return p;
  if ('repeat' in p) return p.repeat[0].repeat(p.repeat[1]);
  return p.concat.map(expand).join('');
}

/** What the client sends: NUL removed, text trimmed, empty optional fields as null. */
function clientPayload(c: Case): Record<string, unknown> {
  const clean = (s: string): string => s.replace(/\u0000/g, '');
  const cover = clean(expand(c.cover)).trim();
  return {
    name: clean(expand(c.name)).trim(),
    description: clean(expand(c.description)).trim() || null,
    start_date: expand(c.start_date) || null,
    end_date: expand(c.end_date) || null,
    cover_image_url: cover || null,
    is_public: false,
  };
}

describe('trip create corpus (server side)', () => {
  it('has the cases the client test reads', () => {
    expect(corpus.cases.length).toBeGreaterThan(40);
    expect(new Set(corpus.cases.map((c) => c.id)).size).toBe(corpus.cases.length);
  });

  it.each(corpus.cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const result = CreateTripSchema.safeParse(clientPayload(c));
    expect(result.success ? 'ok' : 'reject').toBe(c.server);
  });

  it('a form the client accepts is never a 422 (corpus invariant)', () => {
    const bad = corpus.cases.filter((c) => c.client === 'ok' && c.server === 'reject').map((c) => c.id);
    expect(bad).toEqual([]);
  });

  it('what the server rejects names the field the client will mark', () => {
    const paths = (c: Case): string[] => {
      const r = CreateTripSchema.safeParse(clientPayload(c));
      return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    };
    const byId = (id: string): Case => corpus.cases.find((c) => c.id === id)!;
    expect(paths(byId('year-5-digits'))).toEqual(['start_date']);
    expect(paths(byId('year-0000'))).toEqual(['start_date']);
    expect(paths(byId('start-after-end'))).toEqual(['end_date']);
    expect(paths(byId('name-256'))).toEqual(['name']);
    expect(paths(byId('cover-javascript'))).toEqual(['cover_image_url']);
  });
});
