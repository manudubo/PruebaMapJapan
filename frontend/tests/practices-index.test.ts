import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * docs/practices is binding for every AI and human. This keeps it discoverable: every practice file
 * is listed in the index, every index link resolves, and each tool entry point defers to AGENTS.md.
 */
const REPO = resolve(__dirname, '../..');
const DIR = join(REPO, 'docs/practices');
const read = (p: string) => readFileSync(join(REPO, p), 'utf8');

describe('docs/practices', () => {
  const index = readFileSync(join(DIR, 'README.md'), 'utf8');
  const files = readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'README.md');

  it('has at least one practice', () => expect(files.length).toBeGreaterThan(0));

  it.each(files)('index lists %s', (f) => expect(index).toContain(`(${f})`));

  it('every relative link in the index resolves', () => {
    for (const m of index.matchAll(/\]\(([^)#]+\.md)\)/g)) {
      expect(existsSync(join(DIR, m[1])), m[1]).toBe(true);
    }
  });

  it('AGENTS.md and CLAUDE.md point to the index', () => {
    expect(read('AGENTS.md')).toContain('docs/practices/README.md');
    expect(read('CLAUDE.md')).toContain('docs/practices/README.md');
  });

  it.each(['GEMINI.md', '.github/copilot-instructions.md'])('%s defers to AGENTS.md', (f) => {
    expect(read(f)).toContain('AGENTS.md');
  });
});
