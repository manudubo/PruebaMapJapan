import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LedgerError } from '../account/deletion';
import { fileDeletionLedger } from './deletion-ledger';

let dir: string | undefined;
afterEach(() => {
  if (dir) {
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  }
  dir = undefined;
});
const fresh = () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'ledger-'));
  return path.join(dir, 'sub', 'deleted-subs.log');
};
const SUB = '0b1f6c2e-8d3a-4c55-9a40-2f6a7d1e9b10';
const AT = new Date('2026-10-28T12:00:00.000Z');

describe('file deletion ledger (ACC-01)', () => {
  it('appends one line per deletion: the id and the UTC time, nothing else', async () => {
    const file = fresh();
    const ledger = fileDeletionLedger(file);
    await ledger.record(SUB, AT);
    await ledger.record('11111111-2222-4333-8444-555555555555', new Date('2026-10-29T01:02:03.000Z'));
    expect(readFileSync(file, 'utf8')).toBe(
      `${SUB} 2026-10-28T12:00:00.000Z\n11111111-2222-4333-8444-555555555555 2026-10-29T01:02:03.000Z\n`,
    );
  });

  it('creates the directory, and the file is private to the owner (0600)', async () => {
    const file = fresh();
    await fileDeletionLedger(file).record(SUB, AT);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('recording the same id twice (a retried deletion) adds no second line', async () => {
    const file = fresh();
    const ledger = fileDeletionLedger(file);
    await ledger.record(SUB, AT);
    await ledger.record(SUB, new Date('2030-01-01T00:00:00.000Z'));
    expect(readFileSync(file, 'utf8').trim().split('\n')).toEqual([`${SUB} 2026-10-28T12:00:00.000Z`]);
  });

  it('a file that ends without a newline (a torn write) does not glue the new id to the old line', async () => {
    const file = fresh();
    const ledger = fileDeletionLedger(file);
    await ledger.record(SUB, AT);
    writeFileSync(file, `${SUB} 2026-10-28T12:00:00.000Z`); // newline lost
    await ledger.record('22222222-3333-4444-8555-666666666666', AT);
    expect(readFileSync(file, 'utf8').split('\n').filter(Boolean)).toHaveLength(2);
  });

  it.each([
    ['a newline (one id would become two lines)', 'abc\ninjected'],
    ['a space', 'abc def'],
    ['an empty id', ''],
    ['a path separator', '../../etc'],
    ['an id that is far too long', 'a'.repeat(200)],
  ])('refuses %s', async (_label, bad) => {
    const file = fresh();
    await expect(fileDeletionLedger(file).record(bad, AT)).rejects.toBeInstanceOf(LedgerError);
    expect(() => readFileSync(file, 'utf8')).toThrow(); // nothing was written
  });

  it('a file that cannot be written is a LedgerError without the path in the message', async () => {
    const file = fresh();
    const ledger = fileDeletionLedger(file);
    await ledger.record(SUB, AT);
    chmodSync(file, 0o400);
    chmodSync(path.dirname(file), 0o500);
    try {
      if (process.getuid?.() === 0) return; // root ignores permissions: the sandbox cannot show this case
      const err = await ledger.record('33333333-4444-4555-8666-777777777777', AT).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LedgerError);
      expect((err as Error).message).not.toContain(path.dirname(file));
    } finally {
      // Give the directory back its write bit: the cleanup after the test cannot unlink from a 0o500 directory
      // (EACCES for a non-root user, which is how CI runs it).
      chmodSync(path.dirname(file), 0o700);
      chmodSync(file, 0o600);
    }
  });
});
