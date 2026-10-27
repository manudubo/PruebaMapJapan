/**
 * The editor's transit legs (TRANSIT-01): local state, validation and persistence of the legs
 * between two stops.
 *
 * Same model as the rest of the editor: every change is applied to `store.trip.transits` at once and
 * saved by the store's serial SaveQueue (a leg's POST always runs after the POSTs of the stops it
 * joins, because those were queued first). Field edits are debounced per leg and coalesced into one
 * PATCH; a leg with a blocking validation problem is kept on screen with its message and not sent.
 *
 * PII: a leg's booking reference is user data. It is only ever put in the request body; it never
 * reaches a queue label, an announcement or a log line.
 */

import type * as Client from '@/api/client';
import { SkipOp } from './saveQueue';
import { isTempId, newKey, newTempId, nextOrderIndex, type EDest, type ETransit } from './model';
import { validateTransitFields, type TransitDraft, type TransitErrors } from '@/modules/transits';
import type { EditorStore } from './store';

export type TransitApi = Pick<typeof Client, 'createTransit' | 'updateTransit' | 'deleteTransit'>;

/** The fields a user edits; stops are fixed by where the leg sits in the route. */
export type TransitFields = Partial<Pick<ETransit, keyof TransitDraft>>;

export interface TransitCheck {
  errors: TransitErrors;
  warnings: TransitErrors;
}

const DEBOUNCE_MS = 600;
const DRAFT_KEYS: ReadonlyArray<keyof TransitDraft> = [
  'mode', 'carrier', 'number', 'from_place', 'to_place', 'depart_at', 'arrive_at', 'reference_code', 'notes',
];

/** '' means "not set": the API wants null. */
function orNull(v: string): string | null {
  return v.trim() === '' ? null : v;
}

export class TransitEditor {
  private listeners = new Set<() => void>();
  private timers = new Map<string, { timer: ReturnType<typeof setTimeout>; fields: Set<string> }>();
  /** Edits made to a leg whose create call has not answered yet. */
  private awaiting = new Map<string, Set<string>>();

  constructor(private readonly store: EditorStore, private readonly api: TransitApi) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private get legs(): ETransit[] {
    return this.store.trip.transits;
  }

  // ---- reading -----------------------------------------------------------------

  /** The legs that leave `destKey`, in route order. Legs whose other stop was removed are hidden. */
  from(destKey: string): ETransit[] {
    const keys = new Set(this.store.trip.destinations.map((d) => d._key));
    return this.legs
      .filter((t) => t.from_key === destKey && keys.has(t.to_key))
      .sort((a, b) => a.order_index - b.order_index);
  }

  /** City name of a stop by key ('' when it is gone). */
  destName(destKey: string): string {
    return this.store.dest(destKey)?.city_name ?? '';
  }

  find(key: string): ETransit | undefined {
    return this.legs.find((t) => t._key === key);
  }

  check(leg: ETransit): TransitCheck {
    return validateTransitFields(leg, this.store.trip);
  }

  // ---- unsynced work ---------------------------------------------------------------

  hasPending(): boolean {
    return this.timers.size > 0;
  }

  /** Send the buffered edits now (step change, page hide). */
  flush(): void {
    for (const key of [...this.timers.keys()]) this.fire(key);
  }

  // ---- changes ----------------------------------------------------------------------

  /** A new half-planned leg from `fromKey` to `toKey` (default: a train, no times). */
  add(fromKey: string, toKey: string): ETransit | null {
    const from = this.store.dest(fromKey);
    const to = this.store.dest(toKey);
    if (!from || !to || from === to) return null;
    const leg: ETransit = {
      id: newTempId(),
      _key: newKey('t'),
      from_key: fromKey,
      to_key: toKey,
      mode: 'train',
      carrier: '',
      number: '',
      from_place: '',
      to_place: '',
      depart_at: '',
      arrive_at: '',
      reference_code: '',
      notes: '',
      order_index: nextOrderIndex(this.legs),
    };
    this.legs.push(leg);
    this.emit();
    this.store.queue.enqueue({
      label: `Add transport from ${from.city_name} to ${to.city_name}`,
      run: async () => {
        const body = this.stopIds(leg);
        if (!body) throw new SkipOp('stop gone');
        const created = await this.api.createTransit(this.store.trip.id, {
          ...body,
          order_index: leg.order_index,
          ...this.bodyOf(leg, DRAFT_KEYS),
        } as Parameters<TransitApi['createTransit']>[1]);
        leg.id = String(created.id);
        this.emit();
        // Edits typed while the create was in flight were held back: send them now that there is an id.
        const waiting = this.awaiting.get(leg._key);
        this.awaiting.delete(leg._key);
        if (waiting) this.enqueuePatch(leg._key, [...waiting] as Array<keyof TransitDraft>);
      },
      onDrop: () => this.drop(leg._key),
    });
    return leg;
  }

  /**
   * Apply typed values to a leg. Returns what is wrong with the leg now so the row can show it; a leg
   * with an error is kept locally and not sent until the error is fixed.
   */
  patch(key: string, fields: TransitFields): TransitCheck | null {
    const leg = this.find(key);
    if (!leg) return null;
    Object.assign(leg, fields);
    const result = this.check(leg);
    const entry = this.timers.get(key);
    if (entry) clearTimeout(entry.timer);
    const names = new Set(entry?.fields ?? []);
    for (const f of Object.keys(fields)) names.add(f);
    this.timers.set(key, { timer: setTimeout(() => this.fire(key), DEBOUNCE_MS), fields: names });
    return result;
  }

  private fire(key: string): void {
    const entry = this.timers.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.timers.delete(key);
    const leg = this.find(key);
    if (!leg) return;
    if (isTempId(leg.id)) {
      // Not created yet: the create op re-sends these once it has an id.
      const waiting = this.awaiting.get(key) ?? new Set<string>();
      for (const f of entry.fields) waiting.add(f);
      this.awaiting.set(key, waiting);
      return;
    }
    this.enqueuePatch(key, [...entry.fields] as Array<keyof TransitDraft>);
  }

  private enqueuePatch(key: string, names: Array<keyof TransitDraft>): void {
    const leg = this.find(key);
    if (!leg) return;
    this.store.queue.enqueue({
      label: `Save transport from ${this.nameOf(leg.from_key)} to ${this.nameOf(leg.to_key)}`,
      run: async () => {
        const live = this.find(key);
        if (!live) throw new SkipOp('deleted');
        if (!this.stopIds(live)) throw new SkipOp('stop gone');
        if (Object.keys(this.check(live).errors).length > 0) throw new SkipOp('invalid, not sent');
        if (isTempId(live.id)) throw new SkipOp('not created');
        await this.api.updateTransit(this.store.trip.id, live.id, this.bodyOf(live, names) as Parameters<TransitApi['updateTransit']>[2]);
      },
    });
  }

  /** Remove a leg with the store's undo window (the DELETE is only sent when it closes). */
  remove(key: string): void {
    const i = this.legs.findIndex((t) => t._key === key);
    if (i < 0) return;
    const leg = this.legs[i]!;
    const entry = this.timers.get(key);
    if (entry) { clearTimeout(entry.timer); this.timers.delete(key); }
    this.awaiting.delete(key);
    this.legs.splice(i, 1);
    this.emit();
    this.store.deferDelete(`${leg.mode === 'other' ? 'transport' : leg.mode}`, () => {
      this.legs.splice(Math.min(i, this.legs.length), 0, leg);
      this.emit();
    }, () => {
      this.store.queue.enqueue({
        label: 'Remove transport',
        run: async () => {
          // Never created (removed before its create ran): nothing to delete.
          if (isTempId(leg.id)) throw new SkipOp('never saved');
          await this.api.deleteTransit(this.store.trip.id, leg.id);
        },
      });
    });
  }

  private drop(key: string): void {
    const i = this.legs.findIndex((t) => t._key === key);
    if (i >= 0) { this.legs.splice(i, 1); this.emit(); }
  }

  // ---- request bodies ------------------------------------------------------------------

  private nameOf(destKey: string): string {
    return this.store.dest(destKey)?.city_name ?? 'stop';
  }

  /** Server ids of both stops, or null when one is gone or not created yet. */
  private stopIds(leg: ETransit): { from_destination_id: number; to_destination_id: number } | null {
    const from: EDest | undefined = this.store.dest(leg.from_key);
    const to: EDest | undefined = this.store.dest(leg.to_key);
    if (!from || !to || isTempId(from.id) || isTempId(to.id)) return null;
    return { from_destination_id: Number(from.id), to_destination_id: Number(to.id) };
  }

  private bodyOf(leg: ETransit, names: ReadonlyArray<keyof TransitDraft>): Record<string, string | null> {
    const body: Record<string, string | null> = {};
    for (const name of names) {
      body[name] = name === 'mode' ? leg.mode : orNull(leg[name]);
    }
    return body;
  }
}
