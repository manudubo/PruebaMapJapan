/**
 * Sending the outbox (WP-11). DOM-free: the network, the clock and the storage are passed in, so the rules are tested
 * without a browser (tests/change-queue-sync.test.ts) and the page wires the real ones (send.ts).
 *
 * Rules, each pinned by a test:
 *  - Entries go out oldest first. A network failure, a 5xx or a 429 stops the run and leaves the entry `pending` with a
 *    backoff (2 s doubling up to 5 min, 20% jitter); the next trigger (the `online` event, the page becoming visible or
 *    focused, a timer, the Send now button) tries again. Nothing is dropped for failing to reach the server.
 *  - A 401 stops the run and changes nothing: every entry stays `pending`, the state says `auth`, and the run resumes after
 *    the next sign-in. A session that ends never deletes a change.
 *  - A 409 `stale_trip` on an update (somebody else saved the row after the version the person saw) never overwrites. If the
 *    server already has the person's value (the first send got through and only the answer was lost) the entry is done. If the
 *    fields the person changed are the ones they saw (somebody else changed a different field) the entry is sent again on top
 *    of the new version, which overwrites nothing of theirs. Otherwise the entry becomes `conflict` and waits for the person.
 *  - Another refusal (403, 404, 422, ...) makes the entry `failed` with the reason; it stays in the list until the person
 *    discards it or tries again. A `failed` or `conflict` entry blocks later entries on the same row, not on other rows.
 *  - Only one run at a time per phone (a Web Lock when the browser has them, a flag in the page otherwise); a second
 *    trigger during a run asks for one more pass after it.
 */
import type { Outbox, OutboxEntry } from './outbox';

export type SendResult =
  | { kind: 'sent' }
  | { kind: 'retry'; status: number; code: string; afterMs?: number }
  | { kind: 'auth' }
  | { kind: 'conflict'; status: number; code: string }
  | { kind: 'failed'; status: number; code: string };

/** What the server holds now for the row an update was about. `null`: it could not be asked. */
export type TheirRow = { version: number | null; fields: Record<string, unknown> } | 'gone' | null;

export interface SyncDeps {
  outbox: Outbox;
  send(entry: OutboxEntry): Promise<SendResult>;
  fetchRow(entry: OutboxEntry): Promise<TheirRow>;
  now(): number;
  isOnline(): boolean;
  /** 0 to 1; jitter for the backoff. */
  random(): number;
  /** Run `job` only if no other tab is running one. Resolves true when it ran. */
  exclusive?(job: () => Promise<void>): Promise<boolean>;
  /** Wait that is cancelled by the returned function (a timer in the page, a fake in tests). */
  schedule(ms: number, job: () => void): () => void;
}

export interface SyncSnapshot {
  entries: OutboxEntry[];
  running: boolean;
  /** The last run met a 401: the entries wait for a sign-in. */
  auth: boolean;
  /** The last run could not get an answer from the server (no connection, or it was busy or failing). */
  offline: boolean;
  /** Entries sent by the last run (cleared by the next one that starts). */
  lastSent: number;
  /** Set when the storage failed in a way the person must hear about. */
  storage: 'ok' | 'failed';
}

export const BACKOFF_FIRST_MS = 2000;
export const BACKOFF_MAX_MS = 5 * 60 * 1000;

export function backoffMs(attempts: number, random: number): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (0.8 + 0.4 * random));
}

/** Which row an entry is about: later entries on the same row wait for an earlier one that is stuck. */
export function rowKey(entry: OutboxEntry): string | null {
  return entry.kind === 'activity.update' ? `${entry.tripId}/a/${entry.target.actId ?? ''}` : null;
}

export interface SyncEngine {
  snapshot(): SyncSnapshot;
  subscribe(listener: (snapshot: SyncSnapshot) => void): () => void;
  /** Load the entries of the account (and, with `flush`, send what is due). */
  start(sub: string): Promise<void>;
  /** Send what is due now. Resolves when the run (and the extra pass it may have asked for) is over. */
  flush(opts?: { force?: boolean }): Promise<void>;
  reload(): Promise<void>;
  discard(id: string): Promise<void>;
  /** A `failed` entry back to `pending`. */
  retry(id: string): Promise<void>;
  resolve(id: string, choice: 'mine' | 'theirs' | 'both'): Promise<void>;
  stop(): void;
}

function joinNotes(theirs: unknown, mine: unknown): string {
  const a = typeof theirs === 'string' ? theirs.trim() : '';
  const b = typeof mine === 'string' ? mine.trim() : '';
  return a && b ? `${a}\n\n${b}` : a || b;
}

export function createSyncEngine(deps: SyncDeps): SyncEngine {
  let sub = '';
  let entries: OutboxEntry[] = [];
  let running = false;
  let again = false;
  let auth = false;
  let offline = false;
  let lastSent = 0;
  let storage: 'ok' | 'failed' = 'ok';
  let cancelTimer: (() => void) | null = null;
  let current: Promise<void> | null = null;
  const listeners = new Set<(s: SyncSnapshot) => void>();

  const snapshot = (): SyncSnapshot => ({ entries: entries.slice(), running, auth, offline, lastSent, storage });
  const emit = (): void => { const s = snapshot(); for (const l of listeners) l(s); };

  const reload = async (): Promise<void> => {
    try {
      entries = await deps.outbox.list(sub);
      storage = 'ok';
    } catch {
      storage = 'failed';
    }
    emit();
  };

  const setTimer = (): void => {
    cancelTimer?.();
    cancelTimer = null;
    const now = deps.now();
    const waiting = entries.filter((e) => e.state === 'pending' && e.nextAttemptAt > now);
    if (waiting.length === 0 || auth) return;
    const next = Math.min(...waiting.map((e) => e.nextAttemptAt));
    cancelTimer = deps.schedule(Math.max(250, next - now), () => { void flush(); });
  };

  /** One pass over the entries. */
  async function pass(force: boolean): Promise<void> {
    const blocked = new Set<string>();
    const rebased = new Set<string>();
    const list = entries.slice();
    for (let i = 0; i < list.length; i++) {
      const entry = list[i]!;
      const key = rowKey(entry);
      if (entry.state !== 'pending') {
        if (key) blocked.add(key);
        continue;
      }
      if (key && blocked.has(key)) continue;
      if (!force && entry.nextAttemptAt > deps.now()) continue;
      if (!deps.isOnline()) { offline = true; return; }

      const result = await deps.send(entry);
      if (result.kind === 'sent') {
        await deps.outbox.remove(entry.id);
        lastSent++;
        offline = false;
        auth = false;
      } else if (result.kind === 'auth') {
        auth = true;
        return;
      } else if (result.kind === 'retry') {
        offline = true; // out of reach: no connection, or the server is busy or failing
        const attempts = entry.attempts + 1;
        const wait = result.afterMs ?? backoffMs(attempts, deps.random());
        await deps.outbox.update(entry.id, (e) => ({ ...e, attempts, nextAttemptAt: deps.now() + wait, error: { status: result.status, code: result.code, at: deps.now() } }));
        entries = await deps.outbox.list(sub);
        emit();
        return; // the server is out of reach: the rest would only fail the same way
      } else if (result.kind === 'failed') {
        await deps.outbox.update(entry.id, (e) => ({ ...e, state: 'failed', attempts: e.attempts + 1, error: { status: result.status, code: result.code, at: deps.now() } }));
        if (key) blocked.add(key);
      } else {
        const outcome = await settleConflict(entry, result);
        if (outcome === 'stop') return;
        if (outcome === 'blocked' && key) blocked.add(key);
        if (outcome === 'retry' && !rebased.has(entry.id)) {
          // Sent again on top of their version, once: the entry in the store has the new If-Match.
          rebased.add(entry.id);
          const fresh = (await deps.outbox.list(sub)).find((e) => e.id === entry.id);
          if (fresh) { list[i] = fresh; i--; }
        } else if (outcome === 'retry') {
          await deps.outbox.update(entry.id, (e) => ({ ...e, state: 'failed', error: { status: result.status, code: result.code, at: deps.now() } }));
          if (key) blocked.add(key);
        }
      }
      entries = await deps.outbox.list(sub);
      emit();
    }
  }

  async function settleConflict(entry: OutboxEntry, result: { status: number; code: string }): Promise<'done' | 'retry' | 'blocked' | 'stop'> {
    const theirs = await deps.fetchRow(entry);
    if (theirs === null) {
      // The server could not be asked: same as unreachable.
      const attempts = entry.attempts + 1;
      await deps.outbox.update(entry.id, (e) => ({ ...e, attempts, nextAttemptAt: deps.now() + backoffMs(attempts, deps.random()) }));
      offline = true;
      return 'stop';
    }
    if (theirs === 'gone') {
      await deps.outbox.update(entry.id, (e) => ({ ...e, state: 'failed', error: { status: 404, code: 'not_found', at: deps.now() } }));
      return 'blocked';
    }
    const mine = entry.payload;
    const fields = Object.keys(mine);
    // The server already has what the person wrote: the first send got through and only its answer was lost.
    if (fields.every((k) => theirs.fields[k] === mine[k])) {
      await deps.outbox.remove(entry.id);
      lastSent++;
      return 'done';
    }
    // Somebody else changed a different field: sending on top of their version overwrites nothing of theirs.
    const untouched = entry.base !== null && fields.every((k) => theirs.fields[k] === entry.base![k]);
    if (untouched && theirs.version !== null && theirs.version !== entry.ifMatch) {
      await deps.outbox.update(entry.id, (e) => ({ ...e, ifMatch: theirs.version, nextAttemptAt: deps.now() }));
      return 'retry';
    }
    await deps.outbox.update(entry.id, (e) => ({
      ...e,
      state: 'conflict',
      attempts: e.attempts + 1,
      error: { status: result.status, code: result.code, at: deps.now() },
      theirs,
    }));
    return 'blocked';
  }

  async function run(force: boolean): Promise<void> {
    running = true;
    lastSent = 0;
    emit();
    try {
      do {
        again = false;
        const ran = deps.exclusive ? await deps.exclusive(() => pass(force)) : (await pass(force), true);
        if (!ran) break; // another tab is sending: this one learns the result from the shared storage on its next reload
      } while (again);
    } catch {
      storage = 'failed';
    } finally {
      running = false;
      await reload();
      setTimer();
    }
    // A trigger that arrived while the run was winding down (after its last pass, before it was over) is not lost.
    if (again) return run(force);
  }

  async function flush(opts: { force?: boolean } = {}): Promise<void> {
    if (!sub) return;
    if (current) {
      again = true;
      return current;
    }
    current = run(opts.force === true).finally(() => { current = null; });
    return current;
  }

  return {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async start(who) {
      sub = who;
      await reload();
    },
    flush,
    reload,
    async discard(id) {
      await deps.outbox.remove(id);
      await reload();
      setTimer();
    },
    async retry(id) {
      await deps.outbox.update(id, (e) => (e.state === 'failed' ? { ...e, state: 'pending', error: null, nextAttemptAt: deps.now() } : null));
      await reload();
      await flush({ force: true });
    },
    async resolve(id, choice) {
      if (choice === 'theirs') {
        await deps.outbox.remove(id);
      } else {
        await deps.outbox.update(id, (e) => {
          if (e.state !== 'conflict' || !e.theirs) return null;
          const payload = choice === 'both' ? { ...e.payload, notes: joinNotes(e.theirs.fields['notes'], e.payload['notes']) } : e.payload;
          return { ...e, state: 'pending', payload, ifMatch: e.theirs.version, error: null, theirs: null, nextAttemptAt: deps.now() };
        });
      }
      await reload();
      await flush({ force: true });
    },
    stop() {
      cancelTimer?.();
      cancelTimer = null;
      listeners.clear();
    },
  };
}
