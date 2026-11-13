// X-12: persistent storage is requested once, after a real interaction, and never breaks the page.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { initStoragePersist, requestPersistentStorage, resetStoragePersist } from '../src/modules/storagePersist';
import { resetServiceWorkerSchedule, scheduleServiceWorker, whenIdle, registerNow } from '../src/modules/swRegister';

function setStorage(value: unknown): void {
  Object.defineProperty(navigator, 'storage', { value, configurable: true });
}

beforeEach(() => {
  resetStoragePersist();
  resetServiceWorkerSchedule();
  localStorage.clear();
});
afterEach(() => {
  setStorage(undefined);
  vi.restoreAllMocks();
});

describe('requestPersistentStorage', () => {
  it('asks once and remembers that it asked', async () => {
    const persist = vi.fn(async () => true);
    setStorage({ persist, persisted: async () => false });
    expect(await requestPersistentStorage()).toBe('granted');
    expect(await requestPersistentStorage()).toBe('skipped');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('does not ask when the origin is already persistent', async () => {
    const persist = vi.fn(async () => true);
    setStorage({ persist, persisted: async () => true });
    expect(await requestPersistentStorage()).toBe('already');
    expect(persist).not.toHaveBeenCalled();
  });

  it('reports a refusal, an unsupported browser and a throwing browser without rejecting', async () => {
    setStorage({ persist: async () => false });
    expect(await requestPersistentStorage()).toBe('denied');
    localStorage.clear();
    setStorage(undefined);
    expect(await requestPersistentStorage()).toBe('unsupported');
    setStorage({ persist: async () => { throw new Error('denied by policy'); } });
    expect(await requestPersistentStorage()).toBe('unsupported');
  });

  it('works when localStorage throws', async () => {
    setStorage({ persist: async () => true });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(await requestPersistentStorage()).toBe('granted');
  });
});

describe('initStoragePersist', () => {
  it('does nothing until the first interaction, then asks exactly once', async () => {
    const persist = vi.fn(async () => true);
    setStorage({ persist });
    initStoragePersist();
    initStoragePersist();
    expect(persist).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new Event('keydown'));
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });

  it('is a no-op without the API', () => {
    setStorage(undefined);
    expect(() => initStoragePersist()).not.toThrow();
  });
});

describe('service worker registration scheduling', () => {
  function setServiceWorker(register: unknown): void {
    Object.defineProperty(navigator, 'serviceWorker', { value: register ? { register } : undefined, configurable: true });
  }
  afterEach(() => setServiceWorker(undefined));

  it('is inert outside production builds', () => {
    const register = vi.fn(async () => ({}));
    setServiceWorker(register);
    scheduleServiceWorker({ prod: false });
    expect(register).not.toHaveBeenCalled();
  });

  it('registers ./sw.js once, after an idle moment, and a second call is ignored', async () => {
    const register = vi.fn(async () => ({}));
    setServiceWorker(register);
    (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback = (cb) => cb();
    scheduleServiceWorker({ prod: true });
    scheduleServiceWorker({ prod: true });
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledWith('./sw.js');
    delete (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback;
  });

  it('whenIdle falls back to a timer without requestIdleCallback', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    whenIdle(fn);
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('a refused registration (WebView, private window) never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setServiceWorker(async () => { throw new DOMException('insecure', 'SecurityError'); });
    expect(await registerNow()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    setServiceWorker(undefined);
    expect(await registerNow()).toBeNull();
  });
});
