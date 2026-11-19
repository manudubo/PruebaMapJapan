/**
 * The real network side of the change queue (WP-11): each kind of entry as the request the editor already makes, with the
 * `Idempotency-Key` on creates and the `If-Match` version on updates, and the answer sorted into what the engine acts on.
 * The session's own token is added by api/client.ts for the single request; nothing here stores or sees it.
 */
import { ApiError, request } from '@/api/client';
import type { ApiActivity } from '@/types';
import { outbox } from './outbox';
import type { OutboxEntry } from './outbox';
import type { SendResult, SyncDeps, TheirRow } from './sync';

const LOCK_NAME = 'travelmap-outbox';

function path(entry: OutboxEntry): string {
  const trip = `/trips/${encodeURIComponent(entry.tripId)}`;
  const { destId, dayId, actId } = entry.target;
  const day = `${trip}/destinations/${encodeURIComponent(destId ?? '')}/days/${encodeURIComponent(dayId ?? '')}/activities`;
  switch (entry.kind) {
    case 'activity.create': return day;
    case 'activity.update': return `${day}/${encodeURIComponent(actId ?? '')}`;
    case 'expense.create': return `${trip}/expenses`;
  }
}

/** A failed request as the engine's vocabulary. A fetch that threw (no network, a timeout) is a retry with status 0. */
export function classifyError(err: unknown, entry: Pick<OutboxEntry, 'kind'>): SendResult {
  if (!(err instanceof ApiError)) return { kind: 'retry', status: 0, code: 'network' };
  const { status, code } = err;
  if (status === 401) return { kind: 'auth' };
  if (status === 409 && code === 'idempotency_in_progress') return { kind: 'retry', status, code, afterMs: 2000 };
  if ((status === 409 || status === 428 || status === 412) && entry.kind === 'activity.update') return { kind: 'conflict', status, code };
  if (status === 429 || status === 408 || status >= 500) {
    return { kind: 'retry', status, code, ...(err.retryAfterSec ? { afterMs: err.retryAfterSec * 1000 } : {}) };
  }
  return { kind: 'failed', status, code };
}

export async function sendEntry(entry: OutboxEntry): Promise<SendResult> {
  try {
    if (entry.kind === 'activity.update') {
      await request(path(entry), { method: 'PATCH', body: entry.payload, auth: true, ifMatch: entry.ifMatch ?? undefined });
    } else {
      await request(path(entry), { method: 'POST', body: entry.payload, auth: true, idempotencyKey: entry.id });
    }
    return { kind: 'sent' };
  } catch (err) {
    return classifyError(err, entry);
  }
}

/** The activity row as the server has it now (for the conflict rule and the card). */
export async function fetchActivityRow(entry: OutboxEntry): Promise<TheirRow> {
  const { destId, dayId, actId } = entry.target;
  const url = `/trips/${encodeURIComponent(entry.tripId)}/destinations/${encodeURIComponent(destId ?? '')}/days/${encodeURIComponent(dayId ?? '')}/activities`;
  try {
    const rows = await request<ApiActivity[]>(url, { auth: true });
    const row = rows.find((r) => String(r.id) === actId);
    if (!row) return 'gone';
    return { version: typeof row.version === 'number' ? row.version : null, fields: { ...row } as unknown as Record<string, unknown> };
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) return 'gone';
    return null;
  }
}

/** Run one job at a time across the tabs of this browser (Web Locks), or just run it where the API is missing. */
async function exclusive(job: () => Promise<void>): Promise<boolean> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks || typeof locks.request !== 'function') {
    await job();
    return true;
  }
  return locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await job();
    return true;
  });
}

export function defaultSyncDeps(): SyncDeps {
  return {
    outbox: outbox(),
    send: sendEntry,
    fetchRow: fetchActivityRow,
    now: () => Date.now(),
    isOnline: () => navigator.onLine !== false,
    random: () => Math.random(),
    exclusive,
    schedule: (ms, job) => {
      const id = setTimeout(job, ms);
      return () => { clearTimeout(id); };
    },
  };
}
