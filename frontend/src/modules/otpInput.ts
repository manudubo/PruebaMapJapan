/**
 * Shared behaviour for one-time-code (OTP) text inputs. Research and rationale:
 * docs/design/OTP-ERGONOMICS.md.
 *
 * Use `enhanceOtpInput(input, { onComplete })` on a plain `<input>` (one field for the whole
 * code). The segmented six-box component (codeInput.ts) reuses `normalizeOtp` and
 * `applyOtpAttributes` from here so both paths accept the same text.
 *
 * What `enhanceOtpInput` does:
 *  - sets the attributes keyboards and autofill look at: autocomplete=one-time-code,
 *    inputmode=numeric, pattern, enterkeyhint, autocapitalize=off, spellcheck=false;
 *  - sanitises what lands in the field (typing, paste, autofill): every non-digit is dropped
 *    ("123 456", "123-456", NBSP, zero-width characters, letters) and at most `length` digits are
 *    kept (extra digits are cut, not rejected; the server checks the code);
 *  - calls `onComplete(code)` once when the field holds exactly `length` digits. Not before (no
 *    submit per keystroke), and not twice for the same value: the guard re-arms when the value
 *    changes or `rearm()` is called (use it after a failed request so the same code can be retried);
 *  - announces "Code complete" in a polite live region (role=status) so screen reader users know a
 *    submit is about to happen. The caller keeps a visible submit button.
 */

import { authText } from '@/auth/authMessages';

/** Characters that are never part of a code: everything except ASCII digits. */
export function normalizeOtp(raw: string, length = 6): string {
  return raw.replace(/\D+/g, '').slice(0, length);
}

export type OtpEnterKeyHint = 'go' | 'done' | 'next';

export interface OtpAttributeOptions {
  length?: number;
  /** `go` when Enter submits, `done` when another step follows, `next` for a box that moves to the next one. Default `go`. */
  enterKeyHint?: OtpEnterKeyHint;
}

/**
 * Attributes shared by every OTP field. `maxlength` is deliberately NOT set here (the segmented
 * boxes would break whole-code autofill into box 1); `enhanceOtpInput` sets a roomy one.
 */
export function applyOtpAttributes(input: HTMLInputElement, options: OtpAttributeOptions = {}): void {
  const length = options.length ?? 6;
  input.type = 'text'; // not type=number: it drops leading zeros and shows spinners
  input.setAttribute('autocomplete', 'one-time-code');
  input.setAttribute('inputmode', 'numeric');
  input.setAttribute('pattern', `[0-9]{${length}}`);
  input.setAttribute('enterkeyhint', options.enterKeyHint ?? 'go');
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;
}

export interface OtpInputOptions extends OtpAttributeOptions {
  /** Fires once per distinct complete code. The caller guards its own request in flight. */
  onComplete: (code: string) => void;
  /** Live region to announce into. Default: a visually hidden role=status element after the input. */
  liveRegion?: HTMLElement;
  /** Text announced when the code is complete. Default "Code complete". */
  completeMessage?: string;
}

export interface OtpInputHandle {
  /** Current sanitised digits. */
  value(): string;
  /** Let the digits currently in the field complete again (e.g. retry after a network error). */
  rearm(): void;
  /** Remove listeners and the generated live region. */
  destroy(): void;
}

export function enhanceOtpInput(input: HTMLInputElement, options: OtpInputOptions): OtpInputHandle {
  const length = options.length ?? 6;
  applyOtpAttributes(input, options);
  // Room for grouping characters ("123 456", "123-456") so the browser does not cut the text
  // before we sanitise it; the sanitiser then keeps at most `length` digits.
  input.maxLength = length * 2;

  let region = options.liveRegion ?? null;
  let ownRegion = false;
  if (!region) {
    region = document.createElement('span');
    region.className = 'sr-only';
    region.setAttribute('role', 'status');
    ownRegion = true;
  }
  // The input may not be in the document yet (built, then appended): attach the generated region
  // as soon as it can be, i.e. now or on focus, which comes before any announcement.
  const ensureRegion = (): void => {
    if (ownRegion && region && !region.isConnected && input.parentElement) {
      input.insertAdjacentElement('afterend', region);
    }
  };
  ensureRegion();
  let lastCompleted: string | null = null;

  const settle = (): void => {
    ensureRegion();
    const digits = normalizeOtp(input.value, length);
    if (input.value !== digits) input.value = digits;
    if (digits.length !== length) {
      lastCompleted = null;
      if (region) region.textContent = '';
      return;
    }
    if (digits === lastCompleted) return; // autofill + input + change must not submit twice
    lastCompleted = digits;
    if (region) region.textContent = options.completeMessage ?? authText('codeComplete');
    options.onComplete(digits);
  };

  const onPaste = (e: ClipboardEvent): void => {
    const text = e.clipboardData?.getData('text');
    if (text === undefined) return; // no clipboard data: let the input event path handle it
    e.preventDefault();
    const digits = normalizeOtp(text, length);
    if (!digits) return;
    input.value = digits;
    settle();
  };

  input.addEventListener('focus', ensureRegion);
  input.addEventListener('input', settle);
  input.addEventListener('change', settle);
  input.addEventListener('paste', onPaste);

  return {
    value: () => normalizeOtp(input.value, length),
    rearm() {
      lastCompleted = null;
    },
    destroy() {
      input.removeEventListener('focus', ensureRegion);
      input.removeEventListener('input', settle);
      input.removeEventListener('change', settle);
      input.removeEventListener('paste', onPaste);
      if (ownRegion) region?.remove();
    },
  };
}
