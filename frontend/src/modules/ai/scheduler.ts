/**
 * A small task queue with a concurrency limit, for the per-stop requests (free provider tiers allow
 * about 15 requests a minute, so at most 2 run at once). The clock and the delay are injectable so the
 * tests need no real waiting; nothing here knows about the DOM or about providers.
 *
 * `serialize(holdMs)` is the answer to a provider 429: from then on one task at a time, and no task
 * starts for `holdMs`.
 */

export type DelayFn = (ms: number) => Promise<void>;

export interface QueueOptions {
  /** Most tasks running at once (>= 1). */
  limit: number;
  /** Resolves after `ms` (default: setTimeout). */
  delay?: DelayFn;
  /** Milliseconds clock (default: Date.now). */
  now?: () => number;
  /** Called each time the queue becomes empty with nothing running. */
  onIdle?: () => void;
}

interface Entry {
  key: string;
  run: () => Promise<void>;
}

export class TaskQueue {
  private limit: number;
  private readonly delay: DelayFn;
  private readonly now: () => number;
  private readonly queued: Entry[] = [];
  private readonly active = new Set<string>();
  private holdUntil = 0;
  private holdTimer = false;
  private readonly onIdle: (() => void) | undefined;
  private waiters: Array<() => void> = [];
  /** Highest number of tasks that ran at the same time (for tests and diagnostics). */
  maxActive = 0;

  constructor(opts: QueueOptions) {
    this.limit = Math.max(1, Math.floor(opts.limit));
    this.delay = opts.delay ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.onIdle = opts.onIdle;
  }

  get running(): number {
    return this.active.size;
  }

  get waiting(): number {
    return this.queued.length;
  }

  has(key: string): boolean {
    return this.active.has(key) || this.queued.some((e) => e.key === key);
  }

  /** Queue a task; a key that is already queued or running is ignored. */
  push(key: string, run: () => Promise<void>): boolean {
    if (this.has(key)) return false;
    this.queued.push({ key, run });
    this.pump();
    return true;
  }

  /** Drop a task that has not started. */
  remove(key: string): boolean {
    const i = this.queued.findIndex((e) => e.key === key);
    if (i < 0) return false;
    this.queued.splice(i, 1);
    this.settleIfIdle();
    return true;
  }

  /** Drop every task that has not started (running ones are the caller's to abort). */
  clear(): void {
    this.queued.length = 0;
    this.settleIfIdle();
  }

  /** After a rate limit: one task at a time from now on, and nothing starts for `holdMs`. */
  serialize(holdMs: number): void {
    this.limit = 1;
    this.holdUntil = Math.max(this.holdUntil, this.now() + Math.max(0, holdMs));
  }

  get isSerialized(): boolean {
    return this.limit === 1;
  }

  /** Resolves when nothing is queued and nothing is running. */
  idle(): Promise<void> {
    if (this.active.size === 0 && this.queued.length === 0) return Promise.resolve();
    return new Promise<void>((r) => this.waiters.push(r));
  }

  private settleIfIdle(): void {
    if (this.active.size > 0 || this.queued.length > 0) return;
    const w = this.waiters;
    this.waiters = [];
    for (const r of w) r();
    this.onIdle?.();
  }

  private pump(): void {
    while (this.queued.length > 0 && this.active.size < this.limit) {
      const wait = this.holdUntil - this.now();
      if (wait > 0) {
        if (!this.holdTimer) {
          this.holdTimer = true;
          void this.delay(wait).then(() => {
            this.holdTimer = false;
            this.pump();
          });
        }
        return;
      }
      const e = this.queued.shift()!;
      this.active.add(e.key);
      this.maxActive = Math.max(this.maxActive, this.active.size);
      void e
        .run()
        .catch(() => undefined) // a task reports its own outcome; the queue only keeps going
        .finally(() => {
          this.active.delete(e.key);
          this.pump();
          this.settleIfIdle();
        });
    }
  }
}
