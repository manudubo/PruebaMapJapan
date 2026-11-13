// A tab open across a deploy loses its lazy chunks: vite:preloadError reloads the page once.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PRELOAD_RELOAD_KEY, installPreloadErrorReload } from '@/modules/swRegister';
import { precacheAssets } from '../build/swVersionPlugin';

const reload = vi.fn();
installPreloadErrorReload(reload);

function fire(): Event {
  const e = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  vi.restoreAllMocks();
  reload.mockClear();
  window.sessionStorage.clear();
});

describe('vite:preloadError', () => {
  it('reloads once and marks the attempt before doing it', () => {
    const e = fire();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
    expect(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY)).not.toBeNull();
  });

  it('a second failure right after the reload does not reload again (no loop)', () => {
    fire();
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again after the window has passed', () => {
    window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now() - 120_000));
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload while the page is being left (cancelled loads are not a stale build), and does again once it is shown', () => {
    window.dispatchEvent(new Event('beforeunload'));
    const e = fire();
    expect(reload).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false); // the import error still reaches its caller
    expect(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY)).toBeNull();
    window.dispatchEvent(new Event('pageshow'));
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('pagehide mutes it as well', () => {
    window.dispatchEvent(new Event('pagehide'));
    fire();
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pageshow'));
  });

  it('never reloads when the attempt cannot be remembered (blocked storage)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    fire();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('precache of the keycloak-js chunk', () => {
  it('lists the emitted keycloak chunk although no HTML or entry names it', () => {
    const out = mkdtempSync(join(tmpdir(), 'sw-kc-'));
    mkdirSync(join(out, 'assets'));
    writeFileSync(join(out, 'assets', 'keycloak-AbC123.js'), 'x');
    writeFileSync(join(out, 'assets', 'aiPlanner-zzz.js'), 'x');
    writeFileSync(join(out, 'index.html'), '<script type="module" src="/assets/main-1.js"></script>');
    expect(precacheAssets(out)).toEqual(['./assets/keycloak-AbC123.js']);
  });
});
