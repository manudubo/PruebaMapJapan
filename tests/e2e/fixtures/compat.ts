import type { Page } from '@playwright/test';

/**
 * Compatibility fixtures: make a Chromium page behave like a browser that lacks an API, or like an
 * in-app WebView, by injection. The `mobile` project (Chromium with an iPhone user agent) cannot
 * find a missing API by itself: it reports the UA of Safari but every Chromium API is present, so a
 * `navigator.share()` call that would throw on Firefox or a WebView passes there. These helpers
 * remove the API for real (init script, before any page code) so the app's feature detection and
 * fallbacks are exercised in every engine the suite runs on.
 */

/** Navigator members that phones lack in some engines or WebViews and that the app may probe. */
export const MISSING_NAVIGATOR_APIS = ['share', 'canShare', 'vibrate', 'wakeLock', 'clipboard', 'credentials'] as const;
/** Window-level constructors that are absent in Safari < 16.4 / Firefox / WebViews. */
export const MISSING_WINDOW_APIS = ['OTPCredential', 'PublicKeyCredential', 'Navigation', 'ViewTransition', 'BarcodeDetector'] as const;

/** Init script that deletes the given APIs. Each is removed from the prototype AND the instance. */
export function removeApisScript(navigatorApis: readonly string[], windowApis: readonly string[]): string {
  return `(() => {
    const nav = ${JSON.stringify(navigatorApis)};
    const win = ${JSON.stringify(windowApis)};
    for (const k of nav) {
      try { delete Navigator.prototype[k]; } catch (e) {}
      try { delete navigator[k]; } catch (e) {}
      try { Object.defineProperty(navigator, k, { value: undefined, configurable: true }); } catch (e) {}
    }
    for (const k of win) {
      try { delete window[k]; } catch (e) {}
      try { Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true }); } catch (e) {}
    }
    window.__removedApis = { nav, win };
  })();`;
}

/** Everything in the two lists above gone: the harshest "old engine" a visitor can have. */
export const NO_OPTIONAL_APIS = removeApisScript(['share', 'canShare', 'vibrate', 'wakeLock'], ['OTPCredential', 'Navigation', 'ViewTransition']);

/**
 * WebView with WebAuthn half-wired: `PublicKeyCredential` exists (so feature detection says
 * "supported") but every ceremony rejects with NotAllowedError, as inside Instagram/Facebook WebViews.
 */
export const PASSKEY_WEBVIEW = `(() => {
  const reject = () => Promise.reject(new DOMException('The operation is not allowed.', 'NotAllowedError'));
  try {
    if (!window.PublicKeyCredential) {
      window.PublicKeyCredential = function PublicKeyCredential() {};
    }
    window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(true);
    window.PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
  } catch (e) {}
  try {
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get: reject, create: reject, store: reject, preventSilentAccess: () => Promise.resolve() },
    });
  } catch (e) {}
})();`;

/** Representative user agents of the in-app browsers that open links from chats and social feeds. */
export const IN_APP_USER_AGENTS = {
  instagramIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.35.108 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 600404802)',
  instagramAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 Instagram 330.0.0.40.108 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 7; panther; panther; en_US; 600404802)',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.108;FBBV/600000000;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.108;]',
  googleApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/320.0.640217852 Mobile/15E148 Safari/604.1',
  whatsappAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 WhatsApp/2.24.14.84',
  lineAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 Line/14.9.0',
} as const;

/**
 * Collect uncaught errors and console errors. Resource failures are ignored: the suite mocks or blocks
 * third-party hosts on purpose, and a blocked font or tile is not an app error.
 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' <- ').replace(/\s+/g, ' ').slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/Failed to load resource|net::ERR_|NS_ERROR|status of 4\d\d|status of 5\d\d|favicon|blocked by CORS policy/i.test(text)) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}
