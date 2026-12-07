import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runViewTransition, withStageTransition } from '@/modules/motion';

/**
 * V4-05: a View Transition that is skipped or aborted rejects ready, finished and updateCallbackDone. Left
 * unhandled they show up in the console as "Uncaught (in promise) AbortError/InvalidStateError". These tests fail
 * if any of them reaches the page as an unhandled rejection.
 */
type Doc = { startViewTransition?: unknown };

function skippedTransition() {
  const err = (): DOMException => new DOMException('Transition was skipped', 'AbortError');
  return { ready: Promise.reject(err()), finished: Promise.reject(err()), updateCallbackDone: Promise.reject(err()) };
}

function collectUnhandled(): { list: unknown[]; stop: () => void } {
  const list: unknown[] = [];
  const on = (reason: unknown): void => { list.push(reason); };
  process.on('unhandledRejection', on);
  return { list, stop: () => process.off('unhandledRejection', on) };
}

afterEach(() => {
  delete (document as unknown as Doc).startViewTransition;
  vi.unstubAllGlobals();
});

describe('view transitions never leave an unhandled rejection', () => {
  for (const [name, run] of [['runViewTransition', runViewTransition], ['withStageTransition', withStageTransition]] as const) {
    it(`${name}: a skipped transition rejects all three promises and nothing escapes`, async () => {
      const update = vi.fn();
      (document as unknown as Doc).startViewTransition = vi.fn((cb: () => void) => { cb(); return skippedTransition(); });
      const seen = collectUnhandled();
      run(update);
      await new Promise((r) => setTimeout(r, 20));
      seen.stop();
      expect(update).toHaveBeenCalledTimes(1);
      expect(seen.list).toEqual([]);
    });

    it(`${name}: runs the update once when startViewTransition throws`, () => {
      const update = vi.fn();
      (document as unknown as Doc).startViewTransition = vi.fn(() => { throw new Error('boom'); });
      run(update);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it(`${name}: runs the update at once without the API`, () => {
      const update = vi.fn();
      run(update);
      expect(update).toHaveBeenCalledTimes(1);
    });
  }
});

describe('every startViewTransition call in src handles its promises', () => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.ts$/.test(p)) files.push(p);
    }
  };
  walk(join(__dirname, '..', 'src'));

  it('only motion.ts and reorderMode.ts call it, and both attach ready/finished/updateCallbackDone handlers', () => {
    const callers = files.filter((f) => /\.startViewTransition\(|startViewTransition\.call|vt\.call\(/.test(readFileSync(f, 'utf8')));
    expect(callers.map((f) => f.split('/src/')[1]).sort()).toEqual(['modules/motion.ts', 'pages/trip-edit/views/reorderMode.ts']);
    for (const f of callers) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).toMatch(/\.ready\.catch\(/);
      expect(src, f).toMatch(/\.updateCallbackDone\.catch\(/);
      expect(src, f).toMatch(/\.finished\.(then|catch)\(/);
    }
  });
});
