/** Trim pasted boundary whitespace on ordinary single-line fields, before validation/submission.
 * Secrets (including revealed passwords) and multiline writing are deliberately left untouched.
 */
export function normalizeFormFields(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
    if (!['text', 'email', 'url', 'tel', 'search'].includes(input.type) || input.disabled || input.readOnly) return;
    const identity = `${input.id} ${input.name} ${input.autocomplete}`.toLowerCase();
    if (/password|secret|token|otp|one-time-code|api.?key|(?:^|[-_\s])key(?:$|[-_\s])/.test(identity)) return;
    if (input.hasAttribute('data-preserve-whitespace')) return;
    input.value = input.value.trim();
  });
}

/** Delegation also covers forms mounted later inside dialogs. Returns a cleanup for tests. */
export function installFormNormalization(root: Document = document): () => void {
  const normalize = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const form = target instanceof HTMLFormElement ? target : target.closest('form');
    if (!(form instanceof HTMLFormElement)) return;
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter') return;
    if (event.type === 'keydown' && target instanceof HTMLTextAreaElement) return;
    if (event.type === 'click') {
      const control = target.closest('button,input');
      if (!(control instanceof HTMLButtonElement || control instanceof HTMLInputElement) || control.type !== 'submit') return;
    }
    normalizeFormFields(form);
  };
  const events = ['focusout', 'click', 'keydown', 'submit'];
  events.forEach((type) => root.addEventListener(type, normalize, true));
  return () => events.forEach((type) => root.removeEventListener(type, normalize, true));
}
