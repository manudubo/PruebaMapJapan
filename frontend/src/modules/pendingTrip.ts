/**
 * The values of a trip waiting to be created (optimistic create, V4-05). The dashboard stores them and navigates; the editor
 * (pages/trip-edit/pendingCreate.ts) reads them, creates the trip and clears them. Dependency-free on purpose: the dashboard
 * entry imports only this, not the editor's screen.
 *
 * Kept in sessionStorage (this tab only) until the trip exists, so a retry or a reload never loses what was typed. `sent` is
 * set just before the request: a reload while it was in flight then says "we cannot tell" instead of creating a second trip.
 */

export const PENDING_KEY = 'travelmap.pendingTrip';
/** A stash older than this is ignored: nobody is waiting for it any more. */
export const PENDING_MAX_AGE_MS = 10 * 60 * 1000;

export interface PendingTrip {
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
}

interface Stash extends PendingTrip { at: number; sent: boolean }

function parse(raw: string | null): Stash | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Stash>;
    if (typeof v.name !== 'string' || v.name === '' || typeof v.at !== 'number') return null;
    return {
      name: v.name,
      description: typeof v.description === 'string' ? v.description : null,
      start_date: typeof v.start_date === 'string' ? v.start_date : null,
      end_date: typeof v.end_date === 'string' ? v.end_date : null,
      at: v.at,
      sent: v.sent === true,
    };
  } catch {
    return null;
  }
}

/** Keep the typed values for the editor. Returns false when storage is blocked: the caller then creates the trip itself. */
export function stashPendingTrip(trip: PendingTrip, now: number = Date.now()): boolean {
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...trip, at: now, sent: false } satisfies Stash));
    return window.sessionStorage.getItem(PENDING_KEY) !== null;
  } catch {
    return false;
  }
}

export function readPendingTrip(now: number = Date.now()): (PendingTrip & { sent: boolean }) | null {
  let raw: string | null = null;
  try { raw = window.sessionStorage.getItem(PENDING_KEY); } catch { return null; }
  const s = parse(raw);
  if (!s || now - s.at > PENDING_MAX_AGE_MS) return null;
  return { name: s.name, description: s.description, start_date: s.start_date, end_date: s.end_date, sent: s.sent };
}

export function markPendingSent(): void {
  try {
    const s = parse(window.sessionStorage.getItem(PENDING_KEY));
    if (s) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...s, sent: true }));
  } catch { /* storage blocked: the worst case is no reload protection */ }
}

export function clearPendingTrip(): void {
  try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}
