// Cross-tab auth signals (src/auth/crossTab.ts): BroadcastChannel where it exists, a storage
// event otherwise; the payload is only 'login' | 'logout', never a token.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createAuthSignals,
  __createStorageSignalsForTests,
  AUTH_CHANNEL,
  AUTH_SIGNAL_STORAGE_KEY,
} from '@/auth/crossTab';

/** A minimal in-memory BroadcastChannel: delivers to OTHER instances of the same name. */
class FakeBroadcastChannel {
  static all: FakeBroadcastChannel[] = [];
  private listeners = new Set<(e: MessageEvent) => void>();
  constructor(readonly name: string) { FakeBroadcastChannel.all.push(this); }
  postMessage(data: unknown): void {
    for (const other of FakeBroadcastChannel.all) {
      if (other !== this && other.name === this.name) other.listeners.forEach((l) => l({ data } as MessageEvent));
    }
  }
  addEventListener(_t: string, l: (e: MessageEvent) => void): void { this.listeners.add(l); }
  removeEventListener(_t: string, l: (e: MessageEvent) => void): void { this.listeners.delete(l); }
  closed = false;
  close(): void {
    this.closed = true;
    this.listeners.clear();
    FakeBroadcastChannel.all = FakeBroadcastChannel.all.filter((c) => c !== this);
  }
}

beforeEach(() => {
  FakeBroadcastChannel.all = [];
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BroadcastChannel transport', () => {
  beforeEach(() => vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel));

  it('delivers a signal to the other tab and not to the sender', () => {
    const a = createAuthSignals();
    const b = createAuthSignals();
    const onA = vi.fn();
    const onB = vi.fn();
    a.subscribe(onA);
    b.subscribe(onB);
    a.post('logout');
    expect(onB).toHaveBeenCalledWith('logout');
    expect(onA).not.toHaveBeenCalled();
  });

  describe('back/forward cache: no open channel while the page is hidden for navigation', () => {
    // Capture this instance's own lifecycle handlers (earlier tests leave theirs on window).
    let signals: ReturnType<typeof createAuthSignals>;
    let pagehide: () => void;
    let pageshow: (persisted: boolean) => void;
    beforeEach(() => {
      const add = vi.spyOn(window, 'addEventListener');
      signals = createAuthSignals();
      const handler = (type: string): ((e: never) => void) =>
        add.mock.calls.find((c) => c[0] === type)![1] as (e: never) => void;
      const hide = handler('pagehide');
      const show = handler('pageshow');
      pagehide = () => hide(new Event('pagehide') as never);
      pageshow = (persisted) => show({ persisted } as never);
      add.mockRestore();
    });

    it('closes the channel on pagehide and reopens it when the cache restores the page', () => {
      const onA = vi.fn();
      signals.subscribe(onA);
      expect(FakeBroadcastChannel.all).toHaveLength(1);

      pagehide();
      expect(FakeBroadcastChannel.all).toHaveLength(0); // nothing open that could keep the page out of the cache

      pageshow(false); // a normal show (not from the cache) does not reopen
      expect(FakeBroadcastChannel.all).toHaveLength(0);

      pageshow(true);
      expect(FakeBroadcastChannel.all).toHaveLength(1);
      new FakeBroadcastChannel(AUTH_CHANNEL).postMessage({ signal: 'logout' });
      expect(onA).toHaveBeenCalledWith('logout'); // subscribers survive the round trip
    });

    it('posting while closed reopens the channel instead of throwing', () => {
      const spy = vi.spyOn(FakeBroadcastChannel.prototype, 'postMessage');
      pagehide();
      expect(() => signals.post('login')).not.toThrow();
      expect(spy).toHaveBeenCalledWith({ signal: 'login' });
    });
  });

  it('uses the app channel and carries only the signal word', () => {
    const spy = vi.spyOn(FakeBroadcastChannel.prototype, 'postMessage');
    createAuthSignals().post('login');
    expect(FakeBroadcastChannel.all[0]!.name).toBe(AUTH_CHANNEL);
    expect(spy).toHaveBeenCalledWith({ signal: 'login' });
  });

  it('ignores anything that is not a known signal (no token-bearing or forged payloads act)', () => {
    const a = createAuthSignals();
    const b = createAuthSignals();
    const onB = vi.fn();
    b.subscribe(onB);
    const raw = FakeBroadcastChannel.all[0]!;
    raw.postMessage({ signal: 'delete-everything' });
    raw.postMessage('logout');
    raw.postMessage(null);
    expect(onB).not.toHaveBeenCalled();
    void a;
  });

  it('unsubscribe stops delivery', () => {
    const a = createAuthSignals();
    const b = createAuthSignals();
    const onB = vi.fn();
    const off = b.subscribe(onB);
    off();
    a.post('login');
    expect(onB).not.toHaveBeenCalled();
  });

  it('a throwing channel constructor falls back to the storage transport', () => {
    vi.stubGlobal('BroadcastChannel', class { constructor() { throw new Error('blocked'); } });
    const s = createAuthSignals();
    s.post('login');
    expect(window.localStorage.getItem(AUTH_SIGNAL_STORAGE_KEY)).toMatch(/^login:/);
  });
});

describe('localStorage transport (no BroadcastChannel)', () => {
  beforeEach(() => vi.stubGlobal('BroadcastChannel', undefined));

  function storageEvent(newValue: string | null, key: string = AUTH_SIGNAL_STORAGE_KEY): StorageEvent {
    return new StorageEvent('storage', { key, newValue });
  }

  it('createAuthSignals falls back to it and writes a unique value every time', () => {
    const s = createAuthSignals();
    s.post('logout');
    const first = window.localStorage.getItem(AUTH_SIGNAL_STORAGE_KEY);
    s.post('logout');
    const second = window.localStorage.getItem(AUTH_SIGNAL_STORAGE_KEY);
    expect(first).toMatch(/^logout:/);
    expect(second).not.toBe(first); // an identical value would fire no storage event
    expect(first).not.toMatch(/token|bearer|ey[A-Za-z0-9]{10}/i);
  });

  it('turns a storage event from another tab into a signal', () => {
    const s = __createStorageSignalsForTests();
    const on = vi.fn();
    s.subscribe(on);
    window.dispatchEvent(storageEvent('logout:1:abc'));
    window.dispatchEvent(storageEvent('login:2:def'));
    expect(on.mock.calls.map((c) => c[0])).toEqual(['logout', 'login']);
  });

  it('ignores other keys, removals and unknown words', () => {
    const s = __createStorageSignalsForTests();
    const on = vi.fn();
    s.subscribe(on);
    window.dispatchEvent(storageEvent('logout:1:abc', 'something-else'));
    window.dispatchEvent(storageEvent(null));
    window.dispatchEvent(storageEvent('explode:1:abc'));
    expect(on).not.toHaveBeenCalled();
  });

  it('survives blocked storage when posting', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => __createStorageSignalsForTests().post('login')).not.toThrow();
  });

  it('unsubscribe removes the listener', () => {
    const s = __createStorageSignalsForTests();
    const on = vi.fn();
    s.subscribe(on)();
    window.dispatchEvent(storageEvent('login:1:a'));
    expect(on).not.toHaveBeenCalled();
  });
});
