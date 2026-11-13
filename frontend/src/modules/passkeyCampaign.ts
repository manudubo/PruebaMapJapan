/**
 * Passkey campaigns.
 *
 * - checkPasskeyCampaign(): the existing-user nudge (unchanged): once per device, WebAuthn
 *   capable users are sent straight to Keycloak's passkey registration.
 * - runNewUserOnboarding(): for a just-registered account (GET /users/me -> onboarding.is_new)
 *   that finished email verification. A dialog, never a surprise redirect:
 *     "Create a passkey" / "Not now" / "Don't ask again".
 *   Rules: only when the device can really create a passkey (PublicKeyCredential +
 *   isUserVerifyingPlatformAuthenticatorAvailable, both guarded); never for a user who already
 *   has a passkey; throttled ("Not now" = ask again in a week, at most MAX_SHOWS times,
 *   "Don't ask again" = never); the choice lives in the user's preferences
 *   (PATCH /users/me) with a localStorage copy, so it holds on another device and when the
 *   API is down. Where passkeys are unsupported the same dialog suggests a password as a
 *   backup instead.
 */

import { keycloak, loginRedirectUri, getToken, keycloakBaseUrl, hasSessionHint, KEYCLOAK_REALM } from '@/auth/keycloak';
import { PASSKEY_NUDGE_COOKIE_PREFIX, passkeyNudgeCookie } from '@/auth/clientState';
import { authLocale, authText, type AuthLocale, type AuthMessageKey } from '@/auth/authMessages';
import { showToast } from '@/modules/toast';
import { openSheet } from '@/modules/sheet';
import { isInAppBrowser } from '@/modules/inAppBrowser';

export async function checkPasskeyCampaign(userId: string): Promise<void> {
  // Inside an in-app browser (WebView) passkeys cannot be created reliably: do not invite, only skip.
  // The passkey flow and the login itself are untouched (the global in-app banner explains the rest).
  if (isInAppBrowser()) return;

  // WebAuthn capability check (D-12)
  if (typeof PublicKeyCredential === 'undefined') return;

  // Per-device cookie check — equals sign prevents prefix collision with longer userIds (D-13)
  if (document.cookie.includes(`${PASSKEY_NUDGE_COOKIE_PREFIX}${userId}=`)) return;

  // Skip if the account already has a passkey: avoid enrolling a duplicate (D-13b)
  const existing = await countCredentials('webauthn-passwordless');
  if (existing === null || existing > 0) return;

  // Write cookie BEFORE redirect to prevent loop if KC registration fails (D-14)
  // Path = the app, Secure on https only (a Secure cookie cannot be stored on http://localhost).
  document.cookie = passkeyNudgeCookie(userId);

  // Redirect to passkey registration AIA (D-15)
  void keycloak.login({
    action: 'webauthn-register-passwordless',
    redirectUri: loginRedirectUri(),
  });
}

// ---------------------------------------------------------------------------
// Throttle state
// ---------------------------------------------------------------------------

export interface CampaignPrefs {
  /** "Don't ask again". */
  never: boolean;
  /** Epoch ms before which the dialog is not shown again. */
  snoozeUntil: number;
  /** How many times the dialog was shown. */
  shown: number;
}

export const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_SHOWS = 3;
export const PREFS_FIELD = 'passkeyCampaign';
export const LOCAL_KEY_PREFIX = 'travelmap.passkeyCampaign.';

const EMPTY: CampaignPrefs = { never: false, snoozeUntil: 0, shown: 0 };

/** Tolerant parse of whatever a preferences blob or storage holds. */
export function parsePrefs(raw: unknown): CampaignPrefs {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ...EMPTY };
    }
  }
  if (typeof raw !== 'object' || raw === null) return { ...EMPTY };
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return { never: r['never'] === true, snoozeUntil: num(r['snoozeUntil']), shown: Math.floor(num(r['shown'])) };
}

/** The more restrictive of two copies (account preferences vs this browser). */
export function mergePrefs(a: CampaignPrefs, b: CampaignPrefs): CampaignPrefs {
  return {
    never: a.never || b.never,
    snoozeUntil: Math.max(a.snoozeUntil, b.snoozeUntil),
    shown: Math.max(a.shown, b.shown),
  };
}

export function isThrottled(prefs: CampaignPrefs, now: number): boolean {
  return prefs.never || prefs.shown >= MAX_SHOWS || prefs.snoozeUntil > now;
}

export interface PrefsStore {
  load(): CampaignPrefs;
  save(next: CampaignPrefs): Promise<void>;
}

/**
 * Preferences store: the account preferences (`accountPrefs` as loaded from GET /users/me,
 * written back with `patch`) merged with a localStorage copy. Every storage/network failure
 * is swallowed: the campaign then just falls back to the other copy.
 */
export function createPrefsStore(
  userKey: string,
  accountPrefs: Record<string, unknown> | null,
  patch: (preferences: Record<string, unknown>) => Promise<unknown>,
  /** Which campaign: its field in the preferences and its localStorage key suffix. */
  field: string = PREFS_FIELD,
): PrefsStore {
  const key = LOCAL_KEY_PREFIX + (field === PREFS_FIELD ? '' : `${field}.`) + userKey;
  let current = parsePrefs(accountPrefs?.[field]);
  return {
    load() {
      let local = { ...EMPTY };
      try {
        local = parsePrefs(window.localStorage.getItem(key));
      } catch {
        // blocked: account copy only
      }
      return mergePrefs(current, local);
    },
    async save(next) {
      current = mergePrefs(current, next);
      // Sign-out drops the session hint (shared by every tab) before it clears the per-account keys, so a tab that
      // is still open must not write its copy back afterwards: that would leave the account on a shared browser.
      if (hasSessionHint()) {
        try {
          window.localStorage.setItem(key, JSON.stringify(current));
        } catch {
          // blocked: account copy only
        }
      }
      try {
        await patch({ ...(accountPrefs ?? {}), [field]: current });
      } catch {
        // API down or 403: the local copy still throttles this browser.
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Capability + credential checks
// ---------------------------------------------------------------------------

/** True when this device can create a passkey (guarded: old browsers, privacy extensions). */
export async function detectPasskeySupport(): Promise<boolean> {
  try {
    const PKC = (window as { PublicKeyCredential?: typeof PublicKeyCredential }).PublicKeyCredential;
    if (typeof PKC === 'undefined') return false;
    if (typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return true; // security keys still work
    return (await PKC.isUserVerifyingPlatformAuthenticatorAvailable()) === true;
  } catch {
    return false;
  }
}

/**
 * How many credentials of a Keycloak type ('webauthn-passwordless', 'password') the user has,
 * from the account REST API (the same call profile.html makes). null when unknown.
 */
export async function countCredentials(type: string): Promise<number | null> {
  try {
    const token = await getToken();
    const res = await fetch(
      `${keycloakBaseUrl(import.meta.env['VITE_KEYCLOAK_URL'] as string | undefined)}/realms/${KEYCLOAK_REALM}/account/credentials?type=${encodeURIComponent(type)}`,
      { credentials: 'include', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const types = (await res.json()) as Array<{ type?: string; userCredentialMetadatas?: unknown[] }>;
    const match = types.find((c) => c.type === type);
    return match?.userCredentialMetadatas?.length ?? 0;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

export type OnboardingMode = 'passkey' | 'password';
export type OnboardingChoice = 'create' | 'later' | 'never';

export const DIALOG_ID = 'passkey-onboarding';

export interface OnboardingDialogOptions {
  mode: OnboardingMode;
  /** Runs on "Create a passkey" / "Set a password"; it normally navigates away. May reject. */
  start: () => Promise<void>;
  locale?: AuthLocale;
}

/**
 * Show the modal and resolve with the choice. Escape, the close button and "Not now" are "later". Focus goes to
 * the primary action, is trapped inside, and returns to where it was. The rest of the page is inert while it is
 * open. Built on the Sheet primitive (modules/sheet.ts): a bottom sheet on phones.
 */
export function showOnboardingDialog(options: OnboardingDialogOptions): Promise<OnboardingChoice> {
  const locale = options.locale ?? authLocale();
  const t = (key: AuthMessageKey): string => authText(key, locale);
  const pw = options.mode === 'password';

  return new Promise<OnboardingChoice>((resolve) => {
    const content = document.createElement('div');
    content.className = 'onboarding-dialog';

    const body = document.createElement('p');
    body.id = `${DIALOG_ID}-body`;
    body.className = 'onboarding-body';
    body.textContent = t(pw ? 'onboardPwBody' : 'onboardBody');

    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'btn btn-primary';
    create.id = `${DIALOG_ID}-create`;
    create.textContent = t(pw ? 'onboardPwAction' : 'onboardCreate');
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'btn btn-secondary';
    later.id = `${DIALOG_ID}-later`;
    later.textContent = t('onboardLater');
    const never = document.createElement('button');
    never.type = 'button';
    never.className = 'btn btn-link';
    never.id = `${DIALOG_ID}-never`;
    never.textContent = t('onboardNever');

    // The failure is also said inside the dialog (an alert next to the button), besides the toast.
    const failure = document.createElement('p');
    failure.className = 'field-error';
    failure.setAttribute('role', 'alert');
    failure.hidden = true;

    const actions = document.createElement('div');
    actions.className = 'onboarding-actions';
    actions.append(create, later, never);
    content.append(body, failure, actions);

    let busy = false;
    let closed = false;
    const close = (choice: OnboardingChoice): void => {
      if (closed) return;
      closed = true;
      sheet.close();
      resolve(choice);
    };

    const sheet = openSheet({
      title: t(pw ? 'onboardPwTitle' : 'onboardTitle'),
      body: content,
      role: 'dialog',
      describedBy: body.id,
      initialFocus: () => create,
      canClose: () => !busy,
      onClose: () => close('later'), // Escape, the close button or the backdrop
    });
    sheet.element.id = DIALOG_ID;
    sheet.element.classList.add('onboarding-overlay');
    sheet.element.querySelector<HTMLElement>('[role="dialog"]')!.lang = locale;

    create.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      create.disabled = true;
      create.setAttribute('aria-busy', 'true');
      failure.hidden = true;
      options.start().then(
        () => close('create'),
        () => {
          busy = false;
          create.disabled = false;
          create.removeAttribute('aria-busy');
          failure.textContent = t('onboardStartFailed');
          failure.hidden = false;
          showToast(t('onboardStartFailed'), 'error');
          create.focus();
        },
      );
    });
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted || !busy || closed) return;
      busy = false;
      create.disabled = false;
      create.removeAttribute('aria-busy');
    }, { once: true });
    later.addEventListener('click', () => { if (!busy) close('later'); });
    never.addEventListener('click', () => { if (!busy) close('never'); });
  });
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export interface OnboardingContext {
  /** GET /users/me -> onboarding.is_new */
  isNew: boolean;
  userKey: string;
  store: PrefsStore;
  now?: () => number;
  supported?: () => Promise<boolean>;
  countCredentials?: (type: string) => Promise<number | null>;
  show?: (options: OnboardingDialogOptions) => Promise<OnboardingChoice>;
  startPasskey?: () => Promise<void>;
  startPassword?: () => Promise<void>;
  /** Test seam: defaults to isInAppBrowser(). */
  inApp?: () => boolean;
}

export type OnboardingOutcome =
  | 'not-new'
  | 'in-app-browser'
  | 'throttled'
  | 'has-credential'
  | 'unknown-credentials'
  | OnboardingChoice;

export async function runNewUserOnboarding(ctx: OnboardingContext): Promise<OnboardingOutcome> {
  if (!ctx.isNew) return 'not-new';
  // Only the invitation is hidden in a WebView; nothing else about passkeys or login changes.
  if ((ctx.inApp ?? isInAppBrowser)()) return 'in-app-browser';
  const now = ctx.now ?? (() => Date.now());
  const prefs = ctx.store.load();
  if (isThrottled(prefs, now())) return 'throttled';

  const supported = await (ctx.supported ?? detectPasskeySupport)();
  const mode: OnboardingMode = supported ? 'passkey' : 'password';
  const count = await (ctx.countCredentials ?? countCredentials)(supported ? 'webauthn-passwordless' : 'password');
  if (count === null) return 'unknown-credentials';
  if (count > 0) return 'has-credential';

  // Recorded when shown (not when answered): a reload with the dialog open is a "Not now".
  await ctx.store.save({ never: false, snoozeUntil: now() + SNOOZE_MS, shown: prefs.shown + 1 });

  const action = supported ? 'webauthn-register-passwordless' : 'UPDATE_PASSWORD';
  const start =
    (supported ? ctx.startPasskey : ctx.startPassword) ??
    (() => keycloak.login({ action, redirectUri: loginRedirectUri() }));
  const choice = await (ctx.show ?? showOnboardingDialog)({ mode, start });
  if (choice === 'never') await ctx.store.save({ never: true, snoozeUntil: 0, shown: prefs.shown + 1 });
  return choice;
}
