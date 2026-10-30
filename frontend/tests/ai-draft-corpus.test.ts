import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateDraft, type DraftWindow } from '../src/modules/ai/draft';

// AI-BYOK-01: the browser half of contracts/ai-draft-corpus.json (the server half is
// backend/src/validation/ai-draft-corpus.test.ts).

interface Case {
  id: string;
  note: string;
  window: DraftWindow;
  draft: unknown;
  client: 'ok' | 'reject';
  sent?: unknown;
}

const corpus = JSON.parse(readFileSync(resolve(__dirname, '../../contracts/ai-draft-corpus.json'), 'utf8')) as {
  cases: Case[];
};

describe('ai-draft corpus (browser)', () => {
  describe.each(corpus.cases)('$id', (c) => {
    it(`client: ${c.client}`, () => {
      const r = validateDraft(structuredClone(c.draft), c.window);
      expect(r.ok).toBe(c.client === 'ok');
      if (r.ok) expect(r.draft).toEqual(c.sent);
    });
  });
});
