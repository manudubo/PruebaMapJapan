/**
 * Password requirements shown live on recover.html and in the change-password dialog. They mirror
 * backend/src/auth/password-policy.ts (12..128 code points, no NUL, not blank, not the e-mail, not
 * contained in it and not containing it, compared after NFKC + lower-casing); the server stays the
 * authority and may still answer 422 weak_password, which the page reports without guessing why.
 * tests/password-policy-contract.test.ts runs both implementations over the same inputs, and checks
 * the production Keycloak policy in terraform/keycloak/main.tf, so they cannot drift silently.
 */

export const MIN_PASSWORD_LENGTH = 12;
/** Beyond this nobody types a password; it also bounds what we send. */
export const MAX_PASSWORD_LENGTH = 128;

/**
 * Value of the `passwordrules` attribute on new-password fields (Safari / iCloud Keychain and
 * 1Password read it to generate a password the server will accept). Only the limits the policy
 * states; no character-class rules because the policy has none.
 */
export const PASSWORD_RULES_ATTRIBUTE = `minlength: ${MIN_PASSWORD_LENGTH}; maxlength: ${MAX_PASSWORD_LENGTH};`;

/**
 * Hidden-from-view copy of the account's e-mail for a form that sets a new password, so a
 * password manager files the new password under the right account (web.dev: sign-in form best
 * practices). Not named, so it is never submitted; out of the tab order and the accessibility tree.
 * Returns null when the e-mail is unknown.
 */
export function createUsernameHint(email: string): HTMLInputElement | null {
  if (!email) return null;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'sr-only';
  input.value = email;
  input.autocomplete = 'username';
  input.readOnly = true;
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  return input;
}

export type PasswordRuleId = 'length' | 'characters' | 'notEmail' | 'match';

export interface PasswordRuleResult {
  id: PasswordRuleId;
  met: boolean;
}

/** Code points, not UTF-16 units: an emoji is one character to the user. */
export function passwordLength(password: string): number {
  return Array.from(password).length;
}

/** Same normalisation as the server: full-width look-alikes must not slip past the e-mail rule. */
function fold(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}

export function checkPassword(password: string, confirmation: string, email: string): PasswordRuleResult[] {
  const mail = fold(email).trim(); // the server trims the e-mail, never the password
  const typed = fold(password);
  const related = mail !== '' && (typed === mail || mail.includes(typed) || typed.includes(mail));
  return [
    {
      id: 'length',
      met: passwordLength(password) >= MIN_PASSWORD_LENGTH && passwordLength(password) <= MAX_PASSWORD_LENGTH,
    },
    // Empty password: nothing typed yet, so the rules start unmet.
    { id: 'characters', met: password.trim() !== '' && !password.includes('\u0000') },
    // Not the e-mail, not a piece of it, and not containing it (e.g. "prefix-ana@example.com").
    { id: 'notEmail', met: password !== '' && !related },
    { id: 'match', met: password !== '' && password === confirmation },
  ];
}

export function allMet(results: readonly PasswordRuleResult[]): boolean {
  return results.every((r) => r.met);
}
