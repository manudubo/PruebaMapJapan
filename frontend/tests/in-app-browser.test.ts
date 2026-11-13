// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { IN_APP_RULES, detectInAppBrowser, isInAppBrowser } from '@/modules/inAppBrowser';
import { IN_APP_BANNER_ID, IN_APP_DISMISS_KEY, initInAppBanner } from '@/modules/inAppBanner';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36';
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

const TABLE: ReadonlyArray<readonly [string, string, string | null]> = [
  ['instagram ios', `${IOS} Mobile/15E148 Instagram 330.0.0.35.108 (iPhone14,5; iOS 17_5; en_US)`, 'instagram'],
  ['instagram android', `${ANDROID} Instagram 330.0.0.40.108 Android (34/14; 420dpi)`, 'instagram'],
  ['facebook ios', `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.108;FBBV/600000000]`, 'facebook'],
  ['facebook android', `${ANDROID} [FB_IAB/FB4A;FBAV/470.0.0.40.108;]`, 'facebook'],
  ['messenger android', `${ANDROID} [FB_IAB/MESSENGER;FBAV/400.0.0.0.0;]`, 'messenger'],
  ['tiktok android', `${ANDROID} musical_ly_2023 BytedanceWebview/d8a21c6`, 'tiktok'],
  ['tiktok ios', `${IOS} Mobile/15E148 TikTok 33.0.0 trill_330000`, 'tiktok'],
  ['line android', `${ANDROID} Line/14.9.0`, 'line'],
  ['line ios', `${IOS} Mobile/15E148 Safari Line/14.9.0`, 'line'],
  ['whatsapp android', `${ANDROID} WhatsApp/2.24.14.84`, 'whatsapp'],
  ['google app ios', `${IOS} GSA/320.0.640217852 Mobile/15E148 Safari/604.1`, 'google-app'],
  ['twitter', `${IOS} Mobile/15E148 Twitter for iPhone`, 'twitter'],
  ['linkedin', `${IOS} Mobile/15E148 LinkedInApp`, 'linkedin'],
  ['snapchat', `${IOS} Mobile/15E148 Snapchat/12.0`, 'snapchat'],
  ['generic android webview', ANDROID, 'android-webview'],
  ['generic ios webview (no Safari/)', `${IOS} Mobile/15E148`, 'ios-webview'],
  // Regular browsers: never flagged.
  ['safari ios', `${IOS} Version/17.5 Mobile/15E148 Safari/604.1`, null],
  ['chrome ios', `${IOS} CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1`, null],
  ['firefox ios', `${IOS} FxiOS/127.0 Mobile/15E148 Safari/605.1.15`, null],
  ['chrome android', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36', null],
  ['samsung internet', 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36', null],
  ['firefox android', 'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0', null],
  ['desktop chrome', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', null],
  ['empty', '', null],
];

describe('detectInAppBrowser', () => {
  it.each(TABLE)('%s', (_name, ua, expected) => {
    expect(detectInAppBrowser(ua)).toBe(expected);
  });

  it('an installed iOS PWA (no Safari/ token) is not an in-app browser', () => {
    expect(detectInAppBrowser(`${IOS} Mobile/15E148`, { standalone: true })).toBeNull();
  });

  it('every rule is marked VALIDATED or ASSUMED', () => {
    for (const r of IN_APP_RULES) expect(['VALIDATED', 'ASSUMED']).toContain(r.status);
  });

  it('isInAppBrowser reads the UA given, and jsdom itself is not in-app', () => {
    expect(isInAppBrowser(TABLE[0]![1])).toBe(true);
    expect(isInAppBrowser()).toBe(false);
  });
});

describe('initInAppBanner', () => {
  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  it('mounts one role=status notice with Copy and Dismiss, and no share button without navigator.share', () => {
    initInAppBanner({ detect: () => true });
    initInAppBanner({ detect: () => true });
    const host = document.querySelectorAll(`#${IN_APP_BANNER_ID}`);
    expect(host).toHaveLength(1);
    expect(host[0]!.getAttribute('role')).toBe('status');
    expect([...host[0]!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Copy link', 'Dismiss']);
    expect(host[0]!.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('mounts nothing in a regular browser', () => {
    initInAppBanner({ detect: () => false });
    expect(document.getElementById(IN_APP_BANNER_ID)).toBeNull();
  });

  it('dismissing removes it and remembers; a broken localStorage does not throw', () => {
    initInAppBanner({ detect: () => true });
    document.querySelector<HTMLButtonElement>(`#${IN_APP_BANNER_ID} button:last-of-type`)!.click();
    expect(document.getElementById(IN_APP_BANNER_ID)).toBeNull();
    expect(localStorage.getItem(IN_APP_DISMISS_KEY)).toBe('1');
    initInAppBanner({ detect: () => true });
    expect(document.getElementById(IN_APP_BANNER_ID)).toBeNull();
  });

  it('survives a localStorage that throws', () => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error('blocked'); };
    try {
      initInAppBanner({ detect: () => true });
      expect(document.getElementById(IN_APP_BANNER_ID)).not.toBeNull();
    } finally {
      Storage.prototype.getItem = orig;
    }
  });
});
