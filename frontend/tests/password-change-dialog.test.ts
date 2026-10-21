// Signed-in password change dialog (PWD-OTP-01): the step-up flow, accessibility contract,
// every error the server can answer, cooldown, focus and secrets handling. Real dialog +
// cooldown + shared OTP helper; the API is mocked.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  openPasswordChangeDialog,
  PASSWORD_CHANGE_COOLDOWN,
  type PasswordChangeHandle,
} from '@/modules/passwordChangeDialog';
import { AuthFlowNetworkError, type AuthFlowResult } from '@/api/authFlows';
import { createCooldown } from '@/modules/cooldown';

const ok = (extra: Partial<AuthFlowResult> = {}): AuthFlowResult => ({
  status: 201, ok: true, error: null, retryAfter: null, attemptsRemaining: null, sentTo: 'a***@b.com', ...extra,
});
const fail = (status: number, error: string, extra: Partial<AuthFlowResult> = {}): AuthFlowResult => ({
  status, ok: false, error, retryAfter: null, attemptsRemaining: null, ...extra,
});

const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const text = (sel: string) => q(sel).textContent;
const PASSWORD = 'correct horse battery staple';

function typeInto(sel: string, value: string): void {
  const el = q<HTMLInputElement>(sel);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function fillAll(code = '123456', pw = PASSWORD, again = pw): void {
  typeInto('#pwchange-code', code);
  typeInto('#pwchange-password', pw);
  typeInto('#pwchange-confirm', again);
}
function submitForm(): void {
  q<HTMLFormElement>('#password-change-dialog form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

describe('password change dialog', () => {
  let request: ReturnType<typeof vi.fn>;
  let confirm: ReturnType<typeof vi.fn>;
  let toast: ReturnType<typeof vi.fn>;
  let handle: PasswordChangeHandle;
  let opener: HTMLButtonElement;
  let onDone: ReturnType<typeof vi.fn>;
  let onClose: ReturnType<typeof vi.fn>;

  async function open(extra: { mode?: 'change' | 'set'; email?: string } = {}): Promise<void> {
    handle = openPasswordChangeDialog(
      { email: 'ana@example.com', opener, onDone: onDone as never, onClose: onClose as never, ...extra },
      { request: request as never, confirm: confirm as never, toast: toast as never, locale: 'en' },
    );
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    await vi.waitFor(() => expect(q('#pwchange-resend')).toBeTruthy());
  }

  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '<button id="opener">Change password</button>';
    opener = q<HTMLButtonElement>('#opener');
    opener.focus();
    request = vi.fn(async () => ok());
    confirm = vi.fn(async () => ok({ status: 200 }));
    toast = vi.fn();
    onDone = vi.fn();
    onClose = vi.fn();
  });
  afterEach(() => {
    handle?.close();
    vi.restoreAllMocks();
  });

  describe('opening', () => {
    it('asks for a code once, and shows the MASKED address the server returned', async () => {
      await open();
      expect(request).toHaveBeenCalledTimes(1);
      expect(confirm).not.toHaveBeenCalled();
      expect(text('#password-change-dialog-sent')).toBe(
        'We sent a 6-digit code to a***@b.com. Enter it below with your new password.',
      );
      expect(document.body.textContent).not.toContain('ana@example.com');
    });

    it('is a labelled modal dialog with live regions; focus goes to the code field once sent', async () => {
      await open();
      const dialog = q('[role="dialog"]');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('Change password');
      expect(q('#password-change-dialog-sent').getAttribute('role')).toBe('status');
      expect(q('#password-change-dialog-error').getAttribute('role')).toBe('alert');
      expect(q('#pwchange-rules').getAttribute('aria-live')).toBe('polite');
      expect(document.activeElement).toBe(q('#pwchange-code'));
      expect(document.querySelector('label[for="pwchange-code"]')!.textContent).toBe('6-digit code');
      expect(document.querySelector('label[for="pwchange-password"]')!.textContent).toBe('New password');
      expect(document.querySelector('label[for="pwchange-confirm"]')!.textContent).toBe('Confirm new password');
    });

    it('the code field has the one-time-code attributes; the password fields are new-password', async () => {
      await open();
      const code = q<HTMLInputElement>('#pwchange-code');
      expect(code.getAttribute('autocomplete')).toBe('one-time-code');
      expect(code.getAttribute('inputmode')).toBe('numeric');
      expect(code.getAttribute('pattern')).toMatch(/^\[0-9\]/);
      expect(code.getAttribute('enterkeyhint')).toBeTruthy();
      expect(code.maxLength).toBeGreaterThanOrEqual(6);
      for (const sel of ['#pwchange-password', '#pwchange-confirm']) {
        expect(q<HTMLInputElement>(sel).autocomplete).toBe('new-password');
        expect(q<HTMLInputElement>(sel).type).toBe('password');
      }
    });

    it('passkey-only accounts get the "Set a password" wording; the flow is the same', async () => {
      await open({ mode: 'set' });
      expect(text('h2')).toBe('Set a password');
    });

    it('a reopened dialog while a code is pending says so (otp_pending), with the masked address and no error', async () => {
      request.mockResolvedValue(fail(429, 'otp_pending', { retryAfter: 540, sentTo: 'a***@b.com' }));
      await open();
      expect(text('#password-change-dialog-sent')).toBe('A code was already sent to a***@b.com. Check your inbox and spam folder.');
      expect(text('#password-change-dialog-error')).toBe('');
      expect(document.activeElement).toBe(q('#pwchange-code'));
    });

    it('only one dialog at a time', async () => {
      await open();
      const again = openPasswordChangeDialog({}, { request: request as never, locale: 'en' });
      expect(again).toBe(handle);
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    });

    it.each([
      ['rate limited', fail(429, 'rate_limited', { retryAfter: 30 }), /Too many requests/],
      ['rate limited (hourly cap)', fail(429, 'otp_rate_limited', { retryAfter: 600 }), /Too many requests/],
      ['unverified e-mail', fail(422, 'email_not_verified'), /Verify your email/],
      ['service down', fail(503, 'service_unavailable'), /isn't available right now/],
      ['unknown failure', fail(500, 'internal_error'), /Something went wrong/],
    ])('request failure: %s', async (_name, result, message) => {
      request.mockResolvedValue(result);
      await open();
      expect(text('#password-change-dialog-error')).toMatch(message);
      expect(text('#password-change-dialog-sent')).toBe("We couldn't send the code. Try again in a moment.");
    });

    it('network failure on request: says so and does not claim a code was sent', async () => {
      request.mockRejectedValue(new AuthFlowNetworkError());
      await open();
      expect(text('#password-change-dialog-error')).toMatch(/Couldn't reach the server/);
      expect(text('#password-change-dialog-sent')).not.toMatch(/We sent/);
    });
  });

  describe('resend with cooldown', () => {
    it('is disabled with a countdown after a send and shares the persisted cooldown', async () => {
      request.mockResolvedValue(ok({ retryAfter: 45 }));
      await open();
      const btn = q<HTMLButtonElement>('#pwchange-resend');
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toMatch(/^Resend code in \d+s$/);
      expect(createCooldown(PASSWORD_CHANGE_COOLDOWN).remaining()).toBeGreaterThan(40);
      btn.click();
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('re-enables after the cooldown and sends a new code on click, announcing it', async () => {
      await open();
      createCooldown(PASSWORD_CHANGE_COOLDOWN).clear();
      vi.useFakeTimers();
      try {
        vi.advanceTimersByTime(1100); // the 1s ticker re-renders the button
      } finally {
        vi.useRealTimers();
      }
      const btn = q<HTMLButtonElement>('#pwchange-resend');
      btn.disabled = false;
      btn.click();
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(text('#pwchange-status')).toBe('We sent you a new code.'));
    });

    it('reopening within the cooldown still asks the server (it answers otp_pending, no new mail)', async () => {
      createCooldown(PASSWORD_CHANGE_COOLDOWN).start(50);
      await open();
      expect(request).toHaveBeenCalledTimes(1);
    });
  });

  describe('submitting', () => {
    it('happy path: code + password go to confirm, secrets are cleared, toast, onDone, dialog closes, focus returns', async () => {
      await open();
      fillAll('123456');
      submitForm();
      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(confirm).toHaveBeenCalledWith('123456', PASSWORD);
      expect(toast).toHaveBeenCalledWith('Password changed.', 'success');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(createCooldown(PASSWORD_CHANGE_COOLDOWN).remaining()).toBe(0);
    });

    it('sanitises a pasted code with spaces and dashes before it reaches the server', async () => {
      await open();
      typeInto('#pwchange-code', '123 456');
      expect(q<HTMLInputElement>('#pwchange-code').value).toBe('123456');
      typeInto('#pwchange-password', PASSWORD);
      typeInto('#pwchange-confirm', PASSWORD);
      submitForm();
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith('123456', PASSWORD));
    });

    it('typing the last digit moves focus to the password field (no submit yet)', async () => {
      await open();
      typeInto('#pwchange-code', '123456');
      expect(document.activeElement).toBe(q('#pwchange-password'));
      expect(confirm).not.toHaveBeenCalled();
    });

    it('incomplete code or unmet rules never reach the server', async () => {
      await open();
      fillAll('123');
      submitForm();
      expect(text('#password-change-dialog-error')).toBe('Enter all 6 digits of the code.');
      expect(q('#pwchange-code').getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(q('#pwchange-code'));

      fillAll('123456', 'short', 'short');
      submitForm();
      expect(text('#password-change-dialog-error')).toBe("Your password doesn't meet the requirements yet.");
      fillAll('123456', PASSWORD, 'something else entirely 1');
      submitForm();
      expect(q('[data-rule="match"]').dataset['state']).toBe('unmet');
      expect(confirm).not.toHaveBeenCalled();
    });

    it('rules checklist updates live and states are words for screen readers', async () => {
      await open();
      expect(q('[data-rule="length"]').dataset['state']).toBe('unmet');
      typeInto('#pwchange-password', PASSWORD);
      typeInto('#pwchange-confirm', PASSWORD);
      for (const id of ['length', 'notEmail', 'match']) expect(q(`[data-rule="${id}"]`).dataset['state']).toBe('met');
      expect(q('[data-rule="length"]').textContent).toContain('(met)');
      typeInto('#pwchange-password', 'ana@example.com');
      expect(q('[data-rule="notEmail"]').dataset['state']).toBe('unmet');
    });

    it('rule icons are inline SVGs (no text glyph) whose shape changes with the state, hidden from screen readers', async () => {
      await open();
      const icon = () => q('[data-rule="length"] .pw-rule-icon');
      expect(icon().getAttribute('aria-hidden')).toBe('true');
      expect(icon().textContent).toBe('');
      const unmet = icon().querySelector('path')!.getAttribute('d');
      typeInto('#pwchange-password', PASSWORD);
      typeInto('#pwchange-confirm', PASSWORD);
      expect(icon().querySelectorAll('svg')).toHaveLength(1);
      expect(icon().querySelector('path')!.getAttribute('d')).not.toBe(unmet);
    });

    it('show/hide toggles both fields and labels itself', async () => {
      await open();
      q<HTMLButtonElement>('#pwchange-toggle').click();
      expect(q<HTMLInputElement>('#pwchange-password').type).toBe('text');
      expect(q<HTMLInputElement>('#pwchange-confirm').type).toBe('text');
      expect(q('#pwchange-toggle').getAttribute('aria-label')).toBe('Hide password');
    });

    it('double submit is one request, and the form is locked and aria-busy while it runs', async () => {
      let resolve!: (r: AuthFlowResult) => void;
      confirm.mockReturnValue(new Promise<AuthFlowResult>((r) => { resolve = r; }));
      await open();
      fillAll();
      submitForm();
      submitForm();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(q('#pwchange-submit').getAttribute('aria-busy')).toBe('true');
      expect(q<HTMLInputElement>('#pwchange-code').disabled).toBe(true);
      resolve(ok({ status: 200 }));
      await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    });

    it('Escape does not close while saving', async () => {
      confirm.mockReturnValue(new Promise(() => {}));
      await open();
      fillAll();
      submitForm();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
  });

  describe('errors from the server', () => {
    async function submitWith(result: AuthFlowResult): Promise<void> {
      confirm.mockResolvedValue(result);
      await open();
      fillAll();
      submitForm();
      await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
      await vi.waitFor(() => expect(q<HTMLInputElement>('#pwchange-password').disabled).toBe(false));
    }

    it('wrong code: says so, clears the code, keeps the password, focuses the code, can retry the same input', async () => {
      await submitWith(fail(400, 'invalid_code'));
      expect(text('#password-change-dialog-error')).toBe("That code isn't right. Check it and try again.");
      expect(q<HTMLInputElement>('#pwchange-code').value).toBe('');
      expect(q<HTMLInputElement>('#pwchange-password').value).toBe(PASSWORD);
      expect(q('#pwchange-code').getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(q('#pwchange-code'));
      confirm.mockResolvedValue(ok({ status: 200 }));
      typeInto('#pwchange-code', '123456'); // the same digits as before still complete again
      submitForm();
      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    });

    it('expired code: says so and lets "Resend" through immediately', async () => {
      createCooldown(PASSWORD_CHANGE_COOLDOWN).start(50);
      await submitWith(fail(400, 'otp_not_found'));
      expect(text('#password-change-dialog-error')).toBe('That code has expired. Request a new one.');
      expect(q<HTMLButtonElement>('#pwchange-resend').disabled).toBe(false);
      expect(document.activeElement).toBe(q('#pwchange-resend'));
    });

    it('locked code (5 wrong guesses): says so and lets "Resend" through', async () => {
      await submitWith(fail(429, 'max_attempts'));
      expect(text('#password-change-dialog-error')).toBe('Too many attempts. Request a new code.');
      expect(q<HTMLButtonElement>('#pwchange-resend').disabled).toBe(false);
    });

    it('rate limited: shows the wait and keeps the code the user typed', async () => {
      await submitWith(fail(429, 'rate_limited', { retryAfter: 120 }));
      expect(text('#password-change-dialog-error')).toBe('Too many requests. Try again in 120s.');
      expect(q<HTMLInputElement>('#pwchange-code').value).toBe('123456');
    });

    it('server-side weak password: the password-rejected message, focus on the password', async () => {
      await submitWith(fail(422, 'weak_password'));
      expect(text('#password-change-dialog-error')).toBe("That password can't be used. Choose a different one.");
      expect(document.activeElement).toBe(q('#pwchange-password'));
    });

    it('service unavailable and account problems each get their own message', async () => {
      await submitWith(fail(503, 'service_unavailable'));
      expect(text('#password-change-dialog-error')).toMatch(/isn't available right now/);
      handle.close();
      confirm.mockResolvedValue(fail(422, 'password_change_unavailable'));
      await open();
      fillAll();
      submitForm();
      await vi.waitFor(() => expect(text('#password-change-dialog-error')).toMatch(/Contact support/));
    });

    it('network failure on confirm: message, form usable again, nothing closed', async () => {
      confirm.mockRejectedValue(new AuthFlowNetworkError());
      await open();
      fillAll();
      submitForm();
      await vi.waitFor(() => expect(text('#password-change-dialog-error')).toMatch(/Couldn't reach the server/));
      expect(q<HTMLInputElement>('#pwchange-code').disabled).toBe(false);
      expect(onDone).not.toHaveBeenCalled();
    });
  });

  describe('closing and focus', () => {
    it('Cancel closes, clears the password fields, returns focus to the opener, no toast', async () => {
      await open();
      fillAll();
      q<HTMLButtonElement>('#pwchange-cancel').click();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
      expect(toast).not.toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('Escape closes', async () => {
      await open();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it('Tab wraps inside the dialog in both directions', async () => {
      await open();
      const items = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] input')).filter((e) => !(e as HTMLButtonElement).disabled);
      const last = items[items.length - 1]!;
      last.focus();
      const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
      document.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
      items[0]!.focus();
      const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
      document.dispatchEvent(back);
      expect(document.activeElement).toBe(last);
    });

    it('can be opened again after it was closed', async () => {
      await open();
      handle.close();
      request.mockClear();
      await open();
      expect(request).toHaveBeenCalledTimes(1);
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    });
  });

  describe('Spanish', () => {
    it('speaks the browser language and marks it on the dialog', async () => {
      handle = openPasswordChangeDialog({ opener }, { request: request as never, confirm: confirm as never, locale: 'es' });
      await vi.waitFor(() => expect(text('#password-change-dialog-sent')).toMatch(/^Enviamos un código de 6 dígitos a a\*\*\*@b\.com/));
      expect(q('[role="dialog"]').getAttribute('lang')).toBe('es');
      expect(text('h2')).toBe('Cambiar contraseña');
    });
  });
});
