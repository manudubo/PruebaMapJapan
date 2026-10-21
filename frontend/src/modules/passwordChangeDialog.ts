/**
 * In-app step-up dialog for a PROACTIVE password change (profile "Change password" and the
 * password-backup card). Replaces `keycloak.login({ action: 'UPDATE_PASSWORD' })`, which asks for
 * no second factor. Design: docs/design/PASSWORD-CHANGE-OTP.md.
 *
 * Flow: opening the dialog asks the backend to mail a 6-digit code to the account's verified
 * address ("We sent a 6-digit code to a***@b.com"); the user types it with a new password
 * (+ confirmation, same live rules as recover.html) and the backend, not this UI, decides: the
 * password is only set when the code is right.
 *
 * Behaviour that matters:
 * - Accessible modal: role=dialog + aria-modal, labelled by its title, focus moves into it and
 *   is trapped, Escape and Cancel close it (not while saving), focus returns to the opener.
 *   Errors and the password rules are in aria-live regions; status is words, not color alone.
 * - Resend has a persisted cooldown (src/modules/cooldown.ts) so a reload cannot beat the server.
 * - Wrong, expired and locked codes each say so; a locked/expired code re-enables "Resend".
 * - Secrets live in the DOM only until success or close; nothing goes in the URL.
 * - Everything is built with textContent (no innerHTML).
 */

import { authFormat, authLocale, authText, type AuthLocale, type AuthMessageKey } from '@/auth/authMessages';
import {
  AuthFlowNetworkError,
  classifyCodeProblem,
  confirmPasswordChange,
  requestPasswordChange,
  type AuthFlowResult,
} from '@/api/authFlows';
import { allMet, checkPassword, createUsernameHint, MAX_PASSWORD_LENGTH, PASSWORD_RULES_ATTRIBUTE, type PasswordRuleId } from '@/auth/passwordRules';
import { enhanceOtpInput } from '@/modules/otpInput';
import { createCooldown } from '@/modules/cooldown';
import { showToast } from '@/modules/toast';
import { ruleIcon } from '@/modules/ruleIcon';

export const PASSWORD_CHANGE_DIALOG_ID = 'password-change-dialog';
export const PASSWORD_CHANGE_COOLDOWN = 'pwchange.request';
/** Used when the server does not say how long to wait. */
export const DEFAULT_COOLDOWN_S = 60;

export interface PasswordChangeDialogOptions {
  /** The account's address, only for the "not your e-mail" rule (the server masks what it shows). */
  email?: string;
  /** 'set' = the account has no password yet (passkey-only): wording only, the flow is the same. */
  mode?: 'change' | 'set';
  /** Element that opened the dialog; focus returns here. */
  opener?: HTMLElement | null;
  /** Called once after the password was changed. */
  onDone?: () => void;
  /** Called whenever the dialog closes (done or cancelled). */
  onClose?: () => void;
}

export interface PasswordChangeDeps {
  request: () => Promise<AuthFlowResult>;
  confirm: (code: string, password: string) => Promise<AuthFlowResult>;
  locale?: AuthLocale;
  toast?: (message: string, type: 'success' | 'error') => void;
}

export interface PasswordChangeHandle {
  close(): void;
}

let openHandle: PasswordChangeHandle | null = null;

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; id?: string; text?: string } = {},
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (props.className) n.className = props.className;
  if (props.id) n.id = props.id;
  if (props.text !== undefined) n.textContent = props.text;
  return n;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], select, textarea, [tabindex]:not([tabindex="-1"])';

export function openPasswordChangeDialog(
  options: PasswordChangeDialogOptions = {},
  deps: Partial<PasswordChangeDeps> = {},
): PasswordChangeHandle {
  if (openHandle) return openHandle;

  const locale = deps.locale ?? authLocale();
  const t = (key: AuthMessageKey): string => authText(key, locale);
  const f = (key: AuthMessageKey, vars: Record<string, string | number>): string => authFormat(key, vars, locale);
  const request = deps.request ?? requestPasswordChange;
  const confirm = deps.confirm ?? confirmPasswordChange;
  const toast = deps.toast ?? showToast;
  const email = options.email ?? '';
  const opener = options.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const cooldown = createCooldown(PASSWORD_CHANGE_COOLDOWN);

  let sentTo: string | null = null;
  let busy = false;
  let closed = false;
  let timer: number | null = null;

  // --- shell ------------------------------------------------------------------
  const overlay = node('div', { className: 'overlay', id: PASSWORD_CHANGE_DIALOG_ID });
  const modal = node('div', { className: 'modal pwchange-modal' });
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.lang = locale;
  const title = node('h2', {
    id: `${PASSWORD_CHANGE_DIALOG_ID}-title`,
    text: t(options.mode === 'set' ? 'pwSetTitle' : 'pwChangeTitle'),
  });
  title.tabIndex = -1;
  modal.setAttribute('aria-labelledby', title.id);

  const sent = node('p', { className: 'recover-intro', id: `${PASSWORD_CHANGE_DIALOG_ID}-sent`, text: t('pwChangeSending') });
  sent.setAttribute('role', 'status');
  const error = node('p', { className: 'code-error', id: `${PASSWORD_CHANGE_DIALOG_ID}-error` });
  error.setAttribute('role', 'alert');

  const form = node('form', { className: 'recover-form' });
  form.noValidate = true;

  // --- code (one field; attributes + paste sanitising from the shared helper) ----
  const codeGroup = node('div', { className: 'form-group' });
  const codeLabel = node('label', { text: t('pwChangeCodeLabel') });
  const codeInput = node('input', { id: 'pwchange-code', className: 'pwchange-code' });
  codeLabel.htmlFor = codeInput.id;
  codeInput.name = 'one-time-code';
  codeInput.setAttribute('aria-describedby', `${sent.id} ${error.id}`);
  codeGroup.append(codeLabel, codeInput);

  // --- passwords --------------------------------------------------------------
  const pwGroup = node('div', { className: 'form-group' });
  const pwLabel = node('label', { text: t('newPassword') });
  const passwordInput = node('input', { id: 'pwchange-password' });
  pwLabel.htmlFor = passwordInput.id;
  passwordInput.type = 'password';
  passwordInput.name = 'new-password';
  passwordInput.autocomplete = 'new-password';
  passwordInput.setAttribute('passwordrules', PASSWORD_RULES_ATTRIBUTE);
  passwordInput.maxLength = MAX_PASSWORD_LENGTH * 2; // UTF-16 units; the rule counts code points
  pwGroup.append(pwLabel, passwordInput);

  const confirmGroup = node('div', { className: 'form-group' });
  const confirmLabel = node('label', { text: t('confirmPassword') });
  const confirmInput = node('input', { id: 'pwchange-confirm' });
  confirmLabel.htmlFor = confirmInput.id;
  confirmInput.type = 'password';
  confirmInput.name = 'confirm-password';
  confirmInput.autocomplete = 'new-password';
  confirmInput.setAttribute('passwordrules', PASSWORD_RULES_ATTRIBUTE);
  confirmInput.maxLength = MAX_PASSWORD_LENGTH * 2;
  confirmGroup.append(confirmLabel, confirmInput);

  const toggle = node('button', { className: 'btn btn-link recover-toggle', id: 'pwchange-toggle', text: t('show') });
  toggle.type = 'button';
  toggle.setAttribute('aria-label', t('showPassword'));
  toggle.setAttribute('aria-controls', `${passwordInput.id} ${confirmInput.id}`);
  toggle.addEventListener('click', () => {
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    confirmInput.type = show ? 'text' : 'password';
    toggle.textContent = show ? t('hide') : t('show');
    toggle.setAttribute('aria-label', show ? t('hidePassword') : t('showPassword'));
  });

  // --- live rules (same checklist as recover.html) -----------------------------
  const rulesBox = node('div', { className: 'pw-rules' });
  const rulesTitle = node('p', { className: 'pw-rules-title', id: 'pwchange-rules-title', text: t('rulesHeading') });
  const rulesList = node('ul', { id: 'pwchange-rules', className: 'pw-rules-list' });
  rulesList.setAttribute('aria-labelledby', rulesTitle.id);
  rulesList.setAttribute('aria-live', 'polite');
  const ruleText: Record<PasswordRuleId, AuthMessageKey> = {
    length: 'ruleLength',
    characters: 'ruleCharacters',
      notEmail: 'ruleNotEmail',
    match: 'ruleMatch',
  };
  const ruleItems = new Map<PasswordRuleId, { li: HTMLLIElement; state: HTMLSpanElement }>();
  for (const id of Object.keys(ruleText) as PasswordRuleId[]) {
    const li = node('li', { className: 'pw-rule' });
    li.dataset['rule'] = id;
    const icon = node('span', { className: 'pw-rule-icon' });
    icon.setAttribute('aria-hidden', 'true');
    const state = node('span', { className: 'sr-only' });
    li.append(icon, node('span', { text: t(ruleText[id]) }), state);
    rulesList.appendChild(li);
    ruleItems.set(id, { li, state });
  }
  rulesBox.append(rulesTitle, rulesList);

  const renderRules = (): boolean => {
    const results = checkPassword(passwordInput.value, confirmInput.value, email);
    for (const r of results) {
      const item = ruleItems.get(r.id)!;
      const next = r.met ? 'met' : 'unmet';
      if (item.li.dataset['state'] !== next) {
        item.li.dataset['state'] = next;
        item.li.classList.toggle('pw-rule--met', r.met);
        item.li.firstElementChild!.replaceChildren(ruleIcon(r.met));
        item.state.textContent = ` (${t(r.met ? 'ruleMet' : 'ruleUnmet')})`;
      }
    }
    return allMet(results);
  };
  passwordInput.addEventListener('input', renderRules);
  confirmInput.addEventListener('input', renderRules);

  // --- actions ----------------------------------------------------------------
  const submit = node('button', { className: 'btn btn-primary', id: 'pwchange-submit', text: t('pwChangeSubmit') });
  submit.type = 'submit';
  const resend = node('button', { className: 'btn btn-secondary', id: 'pwchange-resend' });
  resend.type = 'button';
  const cancel = node('button', { className: 'btn btn-link', id: 'pwchange-cancel', text: t('pwChangeCancel') });
  cancel.type = 'button';
  const actions = node('div', { className: 'auth-unavailable-actions recover-actions' });
  actions.append(resend, cancel);
  const status = node('p', { className: 'auth-unavailable-status', id: 'pwchange-status' });
  status.setAttribute('role', 'status');

  const hint = createUsernameHint(email);
  const usernameHint = hint ? [hint] : [];
  form.append(...usernameHint, codeGroup, pwGroup, confirmGroup, toggle, rulesBox, error, submit);
  modal.append(title, sent, form, actions, status);
  overlay.appendChild(modal);

  const otp = enhanceOtpInput(codeInput, {
    enterKeyHint: 'next', // the password fields follow, so Enter does not submit from here
    onComplete: () => passwordInput.focus(),
    completeMessage: t('codeComplete'),
  });

  // --- state rendering ----------------------------------------------------------
  const renderButtons = (): void => {
    const left = cooldown.remaining();
    resend.disabled = busy || left > 0;
    resend.textContent = left > 0 ? f('resendIn', { s: left }) : t('resendCode');
    submit.disabled = busy;
    submit.textContent = busy ? t('saving') : t('pwChangeSubmit');
    if (busy) submit.setAttribute('aria-busy', 'true');
    else submit.removeAttribute('aria-busy');
  };
  const setBusy = (on: boolean): void => {
    busy = on;
    for (const el of [codeInput, passwordInput, confirmInput]) el.disabled = on;
    renderButtons();
  };
  const fail = (message: string, focus?: HTMLElement): void => {
    error.textContent = message;
    focus?.focus();
  };
  const showSent = (pending: boolean): void => {
    sent.textContent = sentTo
      ? f(pending ? 'pwChangePending' : 'pwChangeSent', { email: sentTo })
      : t('pwChangeSentNoEmail');
  };

  /** Ask the server to mail a code (opening the dialog and "Resend code"). */
  async function sendCode(focusCode: boolean, initial = false): Promise<void> {
    // Opening always asks: while a code is pending the server answers otp_pending (no new mail)
    // and tells us the masked address, which a reopened dialog needs to show.
    if (busy || closed || (!initial && cooldown.remaining() > 0)) return;
    setBusy(true);
    error.textContent = '';
    let result: AuthFlowResult | null = null;
    try {
      result = await request();
    } catch (err) {
      if (!(err instanceof AuthFlowNetworkError)) throw err;
    }
    if (closed) return;
    setBusy(false);
    if (!result) {
      sent.textContent = t('pwChangeSendFailed');
      return fail(t('networkError'));
    }
    if (result.sentTo) sentTo = result.sentTo;
    const problem = result.ok ? null : classifyCodeProblem(result);
    if (result.ok) {
      cooldown.start(result.retryAfter ?? DEFAULT_COOLDOWN_S);
      showSent(false);
      status.textContent = t('codeSent');
      if (focusCode) codeInput.focus();
    } else if (result.error === 'otp_pending') {
      // A code is already on its way (mailed earlier, 10 minutes valid): say so, do not re-send.
      cooldown.start(Math.min(result.retryAfter ?? DEFAULT_COOLDOWN_S, DEFAULT_COOLDOWN_S));
      showSent(true);
      if (focusCode) codeInput.focus();
    } else if (problem === 'rateLimited') {
      cooldown.start(result.retryAfter ?? DEFAULT_COOLDOWN_S);
      sent.textContent = t('pwChangeSendFailed');
      fail(f('rateLimited', { s: cooldown.remaining() }));
    } else if (result.error === 'email_not_verified') {
      sent.textContent = t('pwChangeSendFailed');
      fail(t('pwChangeNotVerified'));
    } else if (problem === 'unavailable') {
      sent.textContent = t('pwChangeSendFailed');
      fail(t('pwChangeUnavailable'));
    } else {
      sent.textContent = t('pwChangeSendFailed');
      fail(t('genericError'));
    }
    renderButtons();
  }

  // --- submit ---------------------------------------------------------------------
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy || closed) return;
    error.textContent = '';
    const code = otp.value();
    if (code.length !== 6) {
      codeInput.setAttribute('aria-invalid', 'true');
      return fail(t('codeIncomplete'), codeInput);
    }
    codeInput.removeAttribute('aria-invalid');
    if (!renderRules()) {
      return fail(t('passwordUnmet'), passwordInput.value === '' ? passwordInput : confirmInput);
    }
    setBusy(true);
    confirm(code, passwordInput.value).then(
      (result) => {
        if (closed) return;
        if (result.ok) {
          passwordInput.value = '';
          confirmInput.value = '';
          cooldown.clear();
          finish(true);
          return;
        }
        setBusy(false);
        otp.rearm();
        const problem = classifyCodeProblem(result);
        if (result.error === 'password_change_unavailable') {
          fail(t('pwChangeAccount'), submit); // before the generic "password" bucket: its name contains it
        } else if (problem === 'wrong') {
          codeInput.value = '';
          codeInput.setAttribute('aria-invalid', 'true');
          fail(t('codeWrong'), codeInput);
        } else if (problem === 'expired' || problem === 'locked') {
          // The code is gone: a new one is the only way on, so let "Resend" through now.
          cooldown.clear();
          codeInput.value = '';
          codeInput.setAttribute('aria-invalid', 'true');
          renderButtons();
          fail(t(problem === 'expired' ? 'codeExpired' : 'codeLocked'), resend);
        } else if (problem === 'rateLimited') {
          fail(f('rateLimited', { s: Math.ceil(result.retryAfter ?? 30) }), submit);
        } else if (problem === 'password') {
          fail(t('passwordRejected'), passwordInput);
        } else if (problem === 'unavailable') {
          fail(t('pwChangeUnavailable'), submit);
        } else if (result.error === 'email_not_verified') {
          fail(t('pwChangeNotVerified'), submit);
        } else {
          fail(t('genericError'), submit);
        }
      },
      (err: unknown) => {
        if (closed) return;
        setBusy(false);
        otp.rearm();
        fail(err instanceof AuthFlowNetworkError ? t('networkError') : t('genericError'), submit);
      },
    );
  });

  resend.addEventListener('click', () => void sendCode(true));
  cancel.addEventListener('click', () => finish(false));

  // --- keyboard: Escape closes, Tab stays inside ------------------------------------
  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (!busy) {
        e.preventDefault();
        finish(false);
      }
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hidden);
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !modal.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !modal.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', onKeydown);

  // --- teardown -----------------------------------------------------------------------
  function finish(done: boolean): void {
    if (closed) return;
    closed = true;
    if (timer !== null) window.clearInterval(timer);
    document.removeEventListener('keydown', onKeydown);
    otp.destroy();
    passwordInput.value = '';
    confirmInput.value = '';
    overlay.remove();
    openHandle = null;
    if (opener?.isConnected) opener.focus();
    if (done) {
      toast(t('pwChangeDone'), 'success');
      options.onDone?.();
    }
    options.onClose?.();
  }

  // --- go ---------------------------------------------------------------------------------
  document.body.appendChild(overlay);
  showSent(false);
  sent.textContent = t('pwChangeSending');
  renderRules();
  renderButtons();
  timer = window.setInterval(renderButtons, 1000);
  title.focus(); // announce the dialog first; the code field takes focus once the code is sent
  void sendCode(true, true).catch(() => {
    if (!closed) {
      setBusy(false);
      fail(t('genericError'));
    }
  });

  openHandle = { close: () => finish(false) };
  return openHandle;
}
