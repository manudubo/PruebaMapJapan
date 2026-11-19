/**
 * Optional "Keep the screen on" for the Today view (WP-11). Off until the person turns it on; feature-detected (Safari
 * before 16.4 and some WebViews have no Wake Lock, and then the switch is not offered at all).
 *
 * The browser releases a screen wake lock by itself whenever the page is hidden, and it can refuse or drop one (low
 * battery, battery saver). So: the lock is asked for only while the page is visible, asked for again when the page comes
 * back, released when the person switches it off or leaves, and a lock the system took away is reported (the switch turns
 * off and says so) instead of pretending the screen will stay on. Nothing is stored: a reload starts with it off.
 */
export type WakeStatus = 'off' | 'on' | 'lost' | 'denied';

interface WakeSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export interface WakeApi {
  request(type: 'screen'): Promise<WakeSentinelLike>;
}

export function wakeLockSupported(nav: { wakeLock?: unknown } | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  return !!nav && typeof nav.wakeLock === 'object' && nav.wakeLock !== null && typeof (nav.wakeLock as WakeApi).request === 'function';
}

export interface WakeKeeper {
  /** Switch on. Resolves with the status after the first request. */
  enable(): Promise<WakeStatus>;
  disable(): Promise<void>;
  status(): WakeStatus;
  /** Stop listening (the page is leaving). */
  dispose(): void;
}

/** The part of `document` the keeper uses (a fake in tests). */
export interface WakeDoc {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export function createWakeKeeper(
  onChange: (status: WakeStatus) => void,
  api: WakeApi | undefined = wakeLockSupported() ? (navigator as unknown as { wakeLock: WakeApi }).wakeLock : undefined,
  doc: WakeDoc = document,
): WakeKeeper {
  let wanted = false;
  let sentinel: WakeSentinelLike | null = null;
  let current: WakeStatus = 'off';
  const set = (next: WakeStatus): void => { if (next !== current) { current = next; onChange(next); } };

  const acquire = async (): Promise<void> => {
    if (!api || !wanted || doc.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
    try {
      const lock = await api.request('screen');
      sentinel = lock;
      lock.addEventListener('release', () => {
        // Released by the system while the page is visible (battery saver, another app): say so. On hide the browser
        // releases it too; coming back asks again (below), so that is not a loss.
        if (sentinel === lock && wanted && doc.visibilityState === 'visible') {
          sentinel = null;
          wanted = false;
          set('lost');
        }
      });
      if (!wanted) { await lock.release().catch(() => undefined); sentinel = null; return; }
      set('on');
    } catch {
      wanted = false;
      set('denied');
    }
  };

  const onVisibility = (): void => { if (doc.visibilityState === 'visible') void acquire(); };
  doc.addEventListener('visibilitychange', onVisibility);

  return {
    async enable() {
      if (!api) { set('denied'); return current; }
      wanted = true;
      await acquire();
      return current;
    },
    async disable() {
      wanted = false;
      const lock = sentinel;
      sentinel = null;
      await lock?.release().catch(() => undefined);
      set('off');
    },
    status: () => current,
    dispose() {
      doc.removeEventListener('visibilitychange', onVisibility);
      wanted = false;
      void sentinel?.release().catch(() => undefined);
      sentinel = null;
    },
  };
}
