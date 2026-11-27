/**
 * The state of the documents of one trip on this phone (WP-19), DOM-free so a test drives it with a fake store.
 *
 * It owns what the page must say in words and never guesses:
 * - `lost`: the browser emptied the database while documents were known (the count the last visit left in localStorage is above
 *   zero, the database was created new and holds none): "This phone removed your documents. Add them again."
 * - `keep`: whether the browser promised to keep the storage. Asked ONCE, right after the first document is attached in this
 *   page (never on load); read-only afterwards.
 * - `removed`: the last document removed, with its bytes in memory, so Undo puts it back exactly.
 */
import { appDbOpener } from '@/modules/offlineTrip/store';
import { DocError, usageOf, type DocMeta, type DocsStore, type Usage } from './store';

/**
 * Same string as DOCS_COUNT_KEY_PREFIX in auth/clientState.ts (which sign-out clears). Not imported on purpose: clientState is in
 * every page's entry, and a module shared with a lazy one is split into a chunk of its own that every page then fetches.
 * tests/trip-docs-store.test.ts pins that the two are equal.
 */
export const COUNT_KEY_PREFIX = 'travelmap.docs.count.';

export type KeepState = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface DocsSnapshot {
  /** This trip's documents, oldest first. */
  docs: readonly DocMeta[];
  /** All of this account's documents on the phone. */
  account: Usage;
  trip: Usage;
  status: 'loading' | 'ready' | 'unavailable';
  /** How many documents the browser removed since the person last had them (0: none). */
  lost: number;
  keep: KeepState;
  removed: DocMeta | null;
}

export interface AddOutcome {
  name: string;
  ok: boolean;
  error?: DocError['kind'];
}

export interface ControllerDeps {
  store: DocsStore;
  sub: string;
  tripId: string;
  /** Ask the browser to keep the storage; resolves with what it said. */
  keep?: () => Promise<KeepState>;
  /** Read-only: does the browser already keep it (no prompt). */
  kept?: () => Promise<KeepState>;
  /** Last known count of the account's documents (localStorage), or 0. */
  readMarker?: (sub: string) => number;
  writeMarker?: (sub: string, n: number) => void;
  /** The last database open created a new, empty database. */
  createdFresh?: () => boolean;
  onDropped?: (listener: () => void) => void;
}

export interface DocsController {
  snapshot(): DocsSnapshot;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  add(files: ReadonlyArray<Blob & { name?: string }>): Promise<AddOutcome[]>;
  update(key: string, change: { label?: string; day?: string | null }): Promise<DocMeta | null>;
  /** Remove one; the bytes stay in memory until the next change so `undo` can put them back. */
  remove(key: string): Promise<void>;
  undo(): Promise<DocMeta | null>;
  blob(key: string): Promise<Blob | null>;
  /** The person read the "removed by the phone" message. */
  acknowledgeLost(): void;
  dispose(): void;
}

export function readCountMarker(sub: string, storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): number {
  if (!sub || !storage) return 0;
  try {
    const n = Number(storage.getItem(COUNT_KEY_PREFIX + sub));
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeCountMarker(sub: string, n: number, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage()): void {
  if (!sub || !storage) return;
  try {
    if (n > 0) storage.setItem(COUNT_KEY_PREFIX + sub, String(n));
    else storage.removeItem(COUNT_KEY_PREFIX + sub);
  } catch {
    // Storage blocked: the sign-out warning and the loss message are best effort.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Ask the browser to keep this origin's storage, then say what it answered. Called once per page, right after the first document
 * is attached (never on load). Not modules/storagePersist.ts: that one answers only "granted/denied/skipped" and throttles per
 * browser, while this screen must say in words whether the browser agreed, so it asks and then reads the state.
 */
export async function askBrowserToKeep(): Promise<KeepState> {
  try {
    const storage = navigator.storage;
    if (!storage || typeof storage.persist !== 'function') return 'unsupported';
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** What the browser says now, without asking (and so without a prompt). */
export async function readKept(): Promise<KeepState> {
  try {
    const storage = navigator.storage;
    if (!storage || typeof storage.persisted !== 'function') return 'unsupported';
    return (await storage.persisted()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export function createDocsController(deps: ControllerDeps): DocsController {
  const { store, sub, tripId } = deps;
  const keep = deps.keep ?? askBrowserToKeep;
  const kept = deps.kept ?? readKept;
  const readMarker = deps.readMarker ?? readCountMarker;
  const writeMarker = deps.writeMarker ?? writeCountMarker;
  const fresh = deps.createdFresh ?? ((): boolean => appDbOpener().createdFresh());
  const listeners = new Set<() => void>();
  let state: DocsSnapshot = {
    docs: [], account: { files: 0, bytes: 0 }, trip: { files: 0, bytes: 0 }, status: 'loading', lost: 0, keep: 'unknown', removed: null,
  };
  let removedBlob: Blob | null = null;
  let asked = false;
  const marker = readMarker(sub); // what the last visit left, read BEFORE anything writes it again
  let disposed = false;

  const emit = (): void => { for (const l of [...listeners]) l(); };
  const set = (patch: Partial<DocsSnapshot>): void => { state = { ...state, ...patch }; emit(); };

  async function refresh(): Promise<void> {
    const all = await store.listAccount(sub);
    const docs = all.filter((d) => d.tripId === tripId);
    writeMarker(sub, all.length);
    set({ docs, account: usageOf(all), trip: usageOf(docs), status: 'ready' });
  }

  async function load(): Promise<void> {
    try {
      const all = await store.listAccount(sub);
      // The browser can delete a site's storage (the person clearing data, Safari after weeks away, pressure on a low-end
      // phone). A database created new while documents were known is exactly that: say so, never pretend.
      const lost = marker > 0 && all.length === 0 && fresh() ? marker : 0;
      const docs = all.filter((d) => d.tripId === tripId);
      writeMarker(sub, all.length);
      set({ docs, account: usageOf(all), trip: usageOf(docs), status: 'ready', lost });
      if (all.length > 0) set({ keep: await kept() });
    } catch {
      set({ status: 'unavailable' });
    }
  }

  deps.onDropped?.(() => {
    if (disposed) return;
    const before = state.account.files;
    void store.listAccount(sub).then((all) => {
      if (before > 0 && all.length === 0 && fresh()) set({ lost: state.lost + before });
      return refresh();
    }).catch(() => set({ status: 'unavailable' }));
  });

  return {
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    async add(files) {
      const outcomes: AddOutcome[] = [];
      let added = 0;
      for (const file of files) {
        const name = file.name ?? '';
        try {
          await store.add({ sub, tripId, file });
          outcomes.push({ name, ok: true });
          added++;
        } catch (err) {
          outcomes.push({ name, ok: false, error: err instanceof DocError ? err.kind : 'failed' });
        }
      }
      if (added > 0) {
        removedBlob = null;
        try { await refresh(); } catch { set({ status: 'unavailable' }); }
        set({ lost: 0, removed: null });
        if (!asked) {
          asked = true; // right after the first document of this page, never on load
          set({ keep: await keep().catch((): KeepState => 'unsupported') });
        }
      }
      return outcomes;
    },
    async update(key, change) {
      const next = await store.update(key, change);
      await refresh();
      return next;
    },
    async remove(key) {
      const meta = state.docs.find((d) => d.key === key);
      let blob: Blob | null = null;
      try { blob = await store.blob(key); } catch { blob = null; }
      await store.remove(key);
      removedBlob = blob;
      await refresh();
      set({ removed: meta && blob ? meta : null });
    },
    async undo() {
      const meta = state.removed;
      const blob = removedBlob;
      if (!meta || !blob) return null;
      const restored = await store.restore(meta, blob); // a cap that was filled meanwhile refuses with its own message
      removedBlob = null;
      set({ removed: null });
      await refresh();
      return restored;
    },
    blob: (key) => store.blob(key),
    acknowledgeLost() {
      if (state.lost > 0) set({ lost: 0 });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
