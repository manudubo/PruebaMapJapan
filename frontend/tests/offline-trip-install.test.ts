// The install offer (WP-10): after a save, never on load; a button on Android Chromium, a 3-step guide in iOS Safari,
// nothing when the app is installed or the person said "not now".
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  decideInstallOffer,
  DISMISS_DAYS,
  DISMISS_KEY,
  isIosSafari,
  readDismissedAt,
  rememberDismissed,
  type InstallEnv,
} from '@/modules/offlineTrip/install';
import { captureInstallPrompt, heldInstallPrompt, releaseInstallPrompt } from '@/modules/offlineTrip/installCapture';

const IOS_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IOS_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.0.0 Mobile/15E148 Safari/604.1';
const IPADOS_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

const env = (over: Partial<InstallEnv> = {}): InstallEnv => ({
  standalone: false,
  userAgent: ANDROID_CHROME,
  platform: 'Linux armv81',
  maxTouchPoints: 5,
  hasPrompt: false,
  dismissedAt: null,
  now: 1_700_000_000_000,
  ...over,
});

describe('decideInstallOffer', () => {
  it('Android Chromium with the browser\'s event: a button', () => {
    expect(decideInstallOffer(env({ hasPrompt: true }))).toBe('prompt');
  });

  it('iOS Safari, which has no prompt: the 3-step guide', () => {
    expect(decideInstallOffer(env({ userAgent: IOS_SAFARI, platform: 'iPhone' }))).toBe('ios-guide');
    expect(decideInstallOffer(env({ userAgent: IPADOS_SAFARI, platform: 'MacIntel', maxTouchPoints: 5 }))).toBe('ios-guide');
  });

  it('already installed: nothing, on every platform', () => {
    expect(decideInstallOffer(env({ standalone: true, hasPrompt: true }))).toBe('none');
    expect(decideInstallOffer(env({ standalone: true, userAgent: IOS_SAFARI, platform: 'iPhone' }))).toBe('none');
  });

  it('a browser with no way to install (no event, not iOS Safari): nothing, not a button that cannot work', () => {
    expect(decideInstallOffer(env())).toBe('none');
    expect(decideInstallOffer(env({ userAgent: IOS_CHROME, platform: 'iPhone' }))).toBe('none');
    expect(decideInstallOffer(env({ userAgent: IPADOS_SAFARI, platform: 'MacIntel', maxTouchPoints: 0 }))).toBe('none'); // a Mac
  });

  it('"not now" holds for DISMISS_DAYS days, then the offer may come back', () => {
    const now = 1_700_000_000_000;
    expect(decideInstallOffer(env({ hasPrompt: true, dismissedAt: now - 86_400_000, now }))).toBe('none');
    expect(decideInstallOffer(env({ hasPrompt: true, dismissedAt: now - DISMISS_DAYS * 86_400_000 - 1, now }))).toBe('prompt');
  });

  it('isIosSafari tells Safari from the other browsers on iOS', () => {
    expect(isIosSafari({ userAgent: IOS_SAFARI, platform: 'iPhone', maxTouchPoints: 5 })).toBe(true);
    expect(isIosSafari({ userAgent: IOS_CHROME, platform: 'iPhone', maxTouchPoints: 5 })).toBe(false);
    expect(isIosSafari({ userAgent: ANDROID_CHROME, platform: 'Linux armv81', maxTouchPoints: 5 })).toBe(false);
  });
});

describe('dismissal storage', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('remembers when, per device, and survives blocked storage', () => {
    expect(readDismissedAt()).toBeNull();
    rememberDismissed(1234);
    expect(localStorage.getItem(DISMISS_KEY)).toBe('1234');
    expect(readDismissedAt()).toBe(1234);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    expect(readDismissedAt()).toBeNull();
    expect(() => rememberDismissed()).not.toThrow();
  });
});

describe('capturing the browser\'s install event', () => {
  it('keeps the event, holds back the browser\'s own bar, offers nothing by itself, and can be used once', () => {
    captureInstallPrompt();
    captureInstallPrompt(); // idempotent
    expect(heldInstallPrompt()).toBeNull();
    const event = new Event('beforeinstallprompt', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(heldInstallPrompt()).toBe(event);
    window.dispatchEvent(new Event('appinstalled'));
    expect(heldInstallPrompt()).toBeNull();
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
    expect(heldInstallPrompt()).not.toBeNull();
    releaseInstallPrompt();
    expect(heldInstallPrompt()).toBeNull();
  });
});
