/**
 * In-app browser / WebView detection by User-Agent (package J, research 03 X-08 and 04 WP-04). Pure and synchronous.
 *
 * Why: links opened from Instagram, Facebook, TikTok... load in the host app's WebView, where passkeys are unreliable,
 * storage is isolated from the system browser and the service worker may not persist. The app only INFORMS the visitor
 * ("open this link in your browser"); it never blocks or changes the sign-in flow. UA sniffing is fragile by nature, so a
 * false negative costs nothing (no banner) and a false positive costs a dismissible banner.
 *
 * Token provenance (checked 2026-11 against community sources only; no vendor documents these strings):
 *  - VALIDATED = confirmed by several independent detector libraries / write-ups (is-webview, inapp-spy, StackOverflow).
 *  - ASSUMED   = plausible from memory or a single source, NOT validated; re-check on a real device before relying on it.
 * Apps that open links with SFSafariViewController / Chrome Custom Tabs (WhatsApp and Gmail on iOS, most Android
 * apps) share the system browser's UA and cannot be detected at all; that is a known limit, not a bug.
 */

export type InAppApp =
  | 'instagram' | 'facebook' | 'messenger' | 'tiktok' | 'line' | 'whatsapp' | 'google-app'
  | 'gmail' | 'twitter' | 'linkedin' | 'snapchat' | 'android-webview' | 'ios-webview';

export interface InAppRule {
  app: InAppApp;
  test: RegExp;
  status: 'VALIDATED' | 'ASSUMED';
}

/** Ordered: a specific app wins over the generic WebView rules, Messenger over Facebook. */
export const IN_APP_RULES: readonly InAppRule[] = [
  { app: 'messenger', test: /FB_IAB\/MESSENGER|FBAN\/Messenger|\bOrca-Android\b/i, status: 'ASSUMED' },
  { app: 'instagram', test: /\bInstagram\b/, status: 'VALIDATED' },
  { app: 'facebook', test: /\bFBAN\/|\bFBAV\/|\bFB_IAB\/|\bFBIOS\b/, status: 'VALIDATED' },
  { app: 'tiktok', test: /\bmusical_ly\b|\bBytedanceWebview\b|\bTikTok\b/i, status: 'VALIDATED' },
  { app: 'line', test: /\bLine\/\d/, status: 'ASSUMED' },
  { app: 'whatsapp', test: /\bWhatsApp\/\d/, status: 'ASSUMED' },
  // GSA = Google Search App on iOS (research 03 6.1). "Gmail" is not known to appear in any UA; kept as a guess.
  { app: 'google-app', test: /\bGSA\/\d/, status: 'ASSUMED' },
  { app: 'gmail', test: /\bGmail\b/, status: 'ASSUMED' },
  { app: 'twitter', test: /\bTwitter\b/, status: 'ASSUMED' },
  { app: 'linkedin', test: /\bLinkedInApp\b/, status: 'ASSUMED' },
  { app: 'snapchat', test: /\bSnapchat\b/i, status: 'ASSUMED' },
];

/** Android WebView: Google documents "; wv)" in the UA of WebView (Android Chrome never has it). */
const ANDROID_WV = /\bAndroid\b[^)]*;\s*wv\)/;
const IOS_DEVICE = /\b(iPhone|iPad|iPod)\b/;
/** Third-party iOS browsers add their own token and also contain "Safari/". */
const IOS_BROWSER = /\b(Safari|CriOS|FxiOS|EdgiOS|OPiOS)\//;

export interface DetectOptions {
  /** iOS home-screen web apps run without "Safari/" in the UA; they are not a WebView of another app. */
  standalone?: boolean;
}

/** Which in-app browser the UA looks like, or null for a regular browser (or an installed PWA). */
export function detectInAppBrowser(ua: string, opts: DetectOptions = {}): InAppApp | null {
  if (!ua) return null;
  for (const rule of IN_APP_RULES) if (rule.test.test(ua)) return rule.app;
  if (ANDROID_WV.test(ua)) return 'android-webview';
  // iOS WKWebView of an app: AppleWebKit without Safari/ ... unless it is our own installed PWA.
  if (IOS_DEVICE.test(ua) && /AppleWebKit/.test(ua) && !IOS_BROWSER.test(ua) && !opts.standalone) return 'ios-webview';
  return null;
}

function isStandalone(): boolean {
  try {
    if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
    return typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

/** Reusable by other modules (passkey invitation, login notice): is this page inside another app's browser? */
export function isInAppBrowser(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return detectInAppBrowser(ua, { standalone: isStandalone() }) !== null;
}
