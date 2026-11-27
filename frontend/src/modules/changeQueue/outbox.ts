/**
 * The outbox (WP-11): the changes made on the phone that the server does not have yet, kept in IndexedDB (database
 * `travelmap-offline`, store `outbox`, created by the v2 step of `UPGRADES` in modules/offlineTrip/store.ts) so they survive
 * closing the page, the system discarding the tab and a restart. Nothing is held in memory only.
 *
 * One entry per change:
 *   id           UUID; it is also the `Idempotency-Key` of a create, so a send repeated after a lost answer creates nothing new
 *   sub          the account (Keycloak subject). An entry is only ever sent with that account's session, and only listed for it
 *   tripId       the trip it belongs to; entries of one trip go out in the order they were made
 *   seq          position in the queue (milliseconds since 1970 times 1000 plus a counter): strictly increasing per phone
 *   kind         `activity.create` | `expense.create` | `activity.update`
 *   target       ids the request path needs (destination, day, activity)
 *   payload      the request body
 *   ifMatch      the version of the row the person saw (`If-Match` of an update), null for a create
 *   base         the values of the fields the person changed, as they were when they started (for the conflict rule)
 *   createdAt    when the person made it
 *   attempts     sends tried; nextAttemptAt is when the next one may start (backoff)
 *   state        `pending` (will be sent), `conflict` (somebody else changed the row: waits for the person), `failed` (the server
 *                refused it for good: waits for the person to read why). A change in flight has no stored state: if the tab is
 *                discarded mid-send the entry is simply `pending` again, and the key makes the second send harmless.
 *   error        the last refusal (status and code), for the words under the entry
 *   theirs       the server's row at the time of a conflict, for the card
 *
 * No token is ever written here. Storage missing, blocked or full rejects with a SavedStoreError the caller turns into
 * a sentence; nothing is dropped silently.
 */
import { appDbOpener, OUTBOX_STORE, runInStore, SavedStoreError, type DbOpener } from '@/modules/offlineTrip/store';

export type OutboxKind = 'activity.create' | 'expense.create' | 'activity.update';
export type OutboxState = 'pending' | 'conflict' | 'failed';

export interface OutboxTarget {
  destId?: string;
  dayId?: string;
  actId?: string;
}

export interface OutboxEntry {
  v: 1;
  id: string;
  sub: string;
  tripId: string;
  seq: number;
  kind: OutboxKind;
  target: OutboxTarget;
  payload: Record<string, unknown>;
  ifMatch: number | null;
  base: Record<string, unknown> | null;
  /** A short name for the words in lists (the place, or the place a note is on). */
  name: string;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  state: OutboxState;
  error: { status: number; code: string; at: number } | null;
  theirs: { version: number | null; fields: Record<string, unknown> } | null;
}

/** The storage seam: IndexedDB in the browser, a map in tests. */
export interface OutboxPort {
  getAll(): Promise<unknown[]>;
  /**
   * Write one entry. With `onlyIfExists` the write happens only if a record with this id is still there, checked in the same
   * transaction, and the result says whether it was written: an update must never bring back an entry that is gone.
   */
  put(entry: OutboxEntry, opts?: { onlyIfExists?: boolean }): Promise<boolean | void>;
  remove(ids: string[]): Promise<void>;
}

const KINDS: ReadonlySet<string> = new Set(['activity.create', 'expense.create', 'activity.update']);
const STATES: ReadonlySet<string> = new Set(['pending', 'conflict', 'failed']);

/** A record of another shape (hand edited, half written, a later version) reads as "not an entry", never as a crash. */
export function isOutboxEntry(value: unknown): value is OutboxEntry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Partial<OutboxEntry>;
  return (
    e.v === 1 &&
    typeof e.id === 'string' && e.id.length >= 8 &&
    typeof e.sub === 'string' && e.sub !== '' &&
    typeof e.tripId === 'string' &&
    typeof e.seq === 'number' && Number.isFinite(e.seq) &&
    typeof e.kind === 'string' && KINDS.has(e.kind) &&
    typeof e.target === 'object' && e.target !== null &&
    typeof e.payload === 'object' && e.payload !== null &&
    typeof e.state === 'string' && STATES.has(e.state) &&
    typeof e.attempts === 'number' &&
    typeof e.nextAttemptAt === 'number' &&
    typeof e.createdAt === 'number'
  );
}

export interface Outbox {
  /** The entries of one account, oldest first. Unreadable records are left out. */
  list(sub: string): Promise<OutboxEntry[]>;
  /** Every readable entry on this phone, whoever's (for a count that must not leak accounts: use `list`). */
  count(sub: string): Promise<number>;
  add(entry: Omit<OutboxEntry, 'seq' | 'v'>): Promise<OutboxEntry>;
  /** Read-modify-write of one entry, queued behind every other write. `change` returns the new entry, or null to leave it. */
  update(id: string, change: (current: OutboxEntry) => OutboxEntry | null): Promise<OutboxEntry | null>;
  remove(id: string): Promise<void>;
}

let lastSeq = 0;
function nextSeq(): number {
  lastSeq = Math.max(lastSeq + 1, Date.now() * 1000);
  return lastSeq;
}

export function createOutbox(port: OutboxPort): Outbox {
  const readAll = async (): Promise<OutboxEntry[]> => (await port.getAll()).filter(isOutboxEntry);
  // Writes run one after the other; a failed one does not block the next.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    async list(sub) {
      if (!sub) return [];
      return (await readAll()).filter((e) => e.sub === sub).sort((a, b) => a.seq - b.seq);
    },
    async count(sub) {
      return sub ? (await readAll()).filter((e) => e.sub === sub).length : 0;
    },
    add: (entry) =>
      enqueue(async () => {
        const full: OutboxEntry = { ...entry, v: 1, seq: nextSeq() };
        await port.put(full);
        return full;
      }),
    update: (id, change) =>
      enqueue(async () => {
        const current = (await readAll()).find((e) => e.id === id);
        const next = current ? change(current) : null;
        if (!next) return null;
        // The read and this write are two transactions. The browser can replace the database between them (the page's connection
        // is closed by the deletion and the next call opens a new, empty one): without `onlyIfExists` the write would put the
        // entry that was just read from the old database into the new one, and the loss would go unreported.
        return (await port.put(next, { onlyIfExists: true })) === false ? null : next;
      }),
    remove: (id) => enqueue(() => port.remove([id])),
  };
}

/** IndexedDB-backed port on the app's shared connection. */
export function createIdbOutboxPort(opener: DbOpener = appDbOpener()): OutboxPort {
  return {
    async getAll() {
      const rows = await runInStore<unknown[]>(opener, OUTBOX_STORE, 'readonly', (s) => s.getAll());
      return Array.isArray(rows) ? rows : [];
    },
    async put(entry, opts) {
      let wrote = true;
      await runInStore(opener, OUTBOX_STORE, 'readwrite', (s) => {
        if (!opts?.onlyIfExists) { s.put(entry); return; }
        wrote = false;
        const found = s.getKey(entry.id);
        found.onsuccess = () => { if (found.result !== undefined) { s.put(entry); wrote = true; } };
      });
      return wrote;
    },
    async remove(ids) {
      await runInStore(opener, OUTBOX_STORE, 'readwrite', (s) => { for (const id of ids) s.delete(id); });
    },
  };
}

let shared: Outbox | null = null;

/** The app-wide outbox (lazy: nothing touches IndexedDB until a caller asks). */
export function outbox(): Outbox {
  shared ??= createOutbox(createIdbOutboxPort());
  return shared;
}

/** Test hook. */
export function resetOutbox(): void {
  shared = null;
}

export { SavedStoreError };
