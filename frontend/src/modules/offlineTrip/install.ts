/**
 * When and how to offer installing the app, after the trip was saved (WP-10). Pure decisions here; the DOM is panel.ts.
 *
 *  - already installed (display-mode standalone, or iOS `navigator.standalone`): never offered;
 *  - Android Chromium: the held `beforeinstallprompt` event becomes a button;
 *  - iOS Safari: no prompt exists, so a 3-step guide (Share, Add to Home Screen, open it);
 *  - anything else (desktop, Firefox, a browser that fired nothing): nothing, rather than a button that cannot work.
 * A person who said "not now" is not asked again for DISMISS_DAYS days on this phone.
 */

export type InstallOffer = 'none' | 'prompt' | 'ios-guide';

export const DISMISS_KEY = 'travelmap.installHint.dismissedAt';
export const DISMISS_DAYS = 30;

export interface InstallEnv {
  standalone: boolean;
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasPrompt: boolean;
  dismissedAt: number | null;
  now: number;
}

/** iPhone, iPad or iPod in Safari (not Chrome, Firefox, Edge or Opera on iOS: their Share sheet words differ). */
export function isIosSafari(env: Pick<InstallEnv, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
  const ios = /\b(iPhone|iPad|iPod)\b/.test(env.userAgent) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1);
  return ios && /\bSafari\//.test(env.userAgent) && !/(CriOS|FxiOS|EdgiOS|OPiOS|GSA)/.test(env.userAgent);
}

export function decideInstallOffer(env: InstallEnv): InstallOffer {
  if (env.standalone) return 'none';
  if (env.dismissedAt !== null && env.now - env.dismissedAt < DISMISS_DAYS * 86_400_000) return 'none';
  if (env.hasPrompt) return 'prompt';
  return isIosSafari(env) ? 'ios-guide' : 'none';
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export function readDismissedAt(): number | null {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function rememberDismissed(now: number = Date.now()): void {
  try {
    localStorage.setItem(DISMISS_KEY, String(now));
  } catch {
    // Blocked storage: the offer comes back on the next save, which is harmless.
  }
}

export function currentInstallEnv(hasPrompt: boolean): InstallEnv {
  return {
    standalone: isStandalone(),
    userAgent: navigator.userAgent,
    platform: navigator.platform ?? '',
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    hasPrompt,
    dismissedAt: readDismissedAt(),
    now: Date.now(),
  };
}
