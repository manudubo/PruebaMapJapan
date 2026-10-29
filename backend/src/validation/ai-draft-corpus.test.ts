import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ImportTripSchema } from './import';

// AI-BYOK-01: the server half of contracts/ai-draft-corpus.json. The browser half is
// frontend/tests/ai-draft-corpus.test.ts. Whatever the browser check sends (`sent`), this schema must
// accept; and for the raw draft it must give the stated verdict.

interface Case {
  id: string;
  note: string;
  draft: unknown;
  server: 'ok' | 'reject';
  client: 'ok' | 'reject';
  sent?: unknown;
}

const corpus = JSON.parse(readFileSync(resolve(__dirname, '../../../contracts/ai-draft-corpus.json'), 'utf8')) as {
  cases: Case[];
};

describe('ai-draft corpus (server)', () => {
  it('is not empty', () => {
    expect(corpus.cases.length).toBeGreaterThan(15);
  });

  describe.each(corpus.cases)('$id', (c) => {
    it(`raw draft: ${c.server}`, () => {
      expect(ImportTripSchema.safeParse(c.draft).success).toBe(c.server === 'ok');
    });

    if (c.client === 'ok') {
      it('what the browser sends is always accepted', () => {
        const r = ImportTripSchema.safeParse(c.sent);
        expect(r.success, JSON.stringify(r.success ? '' : r.error.issues)).toBe(true);
      });
    }
  });
});
