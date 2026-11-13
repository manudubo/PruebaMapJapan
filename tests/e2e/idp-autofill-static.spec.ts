import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { LOGIN_DIR } from './fixtures/idp-theme/theme-dir.cjs';

/**
 * Autofill contract of the Keycloak login theme, as static checks (no browser, no Keycloak):
 * passkey autofill (WebAuthn conditional UI) and password-manager autofill. The audit table is in
 * docs/design/PASSKEY-SIGNAL.md; the app's own pages are pinned by frontend/tests/autofill-attributes.test.ts.
 *
 *   cd tests && SKIP_REAL_AUTH=1 PW_NO_WEBSERVER=1 npx playwright test e2e/idp-autofill-static.spec.ts --project=chromium
 */

const ROOT = path.resolve(__dirname, '../..');
const LOGIN = LOGIN_DIR;
const SNAPSHOTS = path.join(__dirname, 'fixtures/idp-theme');
const read = (file: string) => fs.readFileSync(path.join(LOGIN, file), 'utf-8');
const snapshot = (file: string) => fs.readFileSync(path.join(SNAPSHOTS, file), 'utf-8');
const FTL = fs.readdirSync(LOGIN).filter((f) => f.endsWith('.ftl'));

/** The <input ...> tag with this id (FreeMarker directives inside the tag are kept). */
function input(src: string, id: string): string {
  const m = src.match(new RegExp(`<input\\b(?:(?!/>)[\\s\\S])*?\\bid="${id}"[\\s\\S]*?/>`));
  expect(m, `<input id="${id}">`).toBeTruthy();
  return m![0];
}

test.describe('autofill contract: the theme templates', () => {
  test('no template switches autocomplete off', () => {
    for (const f of FTL) expect(read(f), f).not.toMatch(/autocomplete\s*=\s*"off"/i);
  });

  test('username fields: name=username, autocomplete username (+ webauthn when conditional UI is on), e-mail keyboard', () => {
    for (const f of ['login-username.ftl', 'login.ftl']) {
      const tag = input(read(f), 'username');
      expect(tag, f).toMatch(/\bname="username"/);
      expect(tag, f).toMatch(/\btype="text"/);
      expect(tag, f).toContain(`autocomplete="\${(enableWebAuthnConditionalUI?has_content)?then('username webauthn', 'username')}"`);
      expect(tag, f).toMatch(/autocapitalize="none"/);
    }
    expect(input(read('login-username.ftl'), 'username')).toMatch(/inputmode="email"/);
    const reset = input(read('login-reset-password.ftl'), 'username');
    expect(reset).toMatch(/autocomplete="username"/);
    expect(reset).toMatch(/name="username"/);
  });

  test('password fields: type=password, name=password, autocomplete=current-password', () => {
    for (const f of ['login-password.ftl', 'login.ftl']) {
      const tag = input(read(f), 'password');
      expect(tag, f).toMatch(/\btype="password"/);
      expect(tag, f).toMatch(/\bname="password"/);
      expect(tag, f).toMatch(/autocomplete="current-password"/);
    }
  });

  test('the password step repeats the account as a hidden, never submitted username so managers fill and save it', () => {
    const src = read('login-password.ftl');
    const tag = input(src, 'username-hint');
    expect(tag).toMatch(/autocomplete="username"/);
    expect(tag).toMatch(/\breadonly\b/);
    expect(tag).toMatch(/tabindex="-1"/);
    expect(tag).toMatch(/aria-hidden="true"/);
    expect(tag).toMatch(/value="\$\{auth\.attemptedUsername\}"/);
    expect(tag).not.toMatch(/\sname=/); // never part of the post
    // inside the same <form> as the password field, before it
    const form = src.slice(src.indexOf('<form id="kc-form-login"'), src.indexOf('</form>'));
    expect(form.indexOf('id="username-hint"')).toBeGreaterThan(0);
    expect(form.indexOf('id="username-hint"')).toBeLessThan(form.indexOf('id="password"'));
  });

  test('the passkey form posts only the fields Keycloak reads, as hidden inputs', () => {
    const src = read('passkeys.ftl');
    const hidden = [...src.matchAll(/<input type="hidden" id="(\w+)"/g)].map((m) => m[1]);
    expect(hidden).toEqual(['clientDataJSON', 'authenticatorData', 'signature', 'credentialId', 'userHandle', 'error']);
  });

  test('theme pages have no one-time-code field (the realm has no OTP step; codes live in the app and are pinned there)', () => {
    for (const f of FTL) expect(read(f), f).not.toMatch(/one-time-code|name="otp"/);
  });
});

test.describe('autofill contract: pages Keycloak renders with its own templates (captured snapshots)', () => {
  test('update password: both fields are new-password', () => {
    const html = snapshot('update-password-error.html');
    for (const id of ['password-new', 'password-confirm']) {
      expect(html).toMatch(new RegExp(`<input type="password" id="${id}"[^>]*autocomplete="new-password"`));
    }
  });
  test('registration fallback page: the e-mail field is autocomplete=email', () => {
    expect(snapshot('register.html')).toMatch(/<input type="text" id="email"[^>]*autocomplete="email"/);
  });
  test('sign-in snapshots carry the same tokens as the templates, and none switches autocomplete off', () => {
    expect(snapshot('username.html')).toMatch(/id="username"[^>]*autocomplete="username webauthn"/);
    expect(snapshot('password.html')).toMatch(/id="password"[^>]*autocomplete="current-password"/);
    expect(snapshot('password.html')).toMatch(/id="username-hint"[^>]*autocomplete="username"/);
    for (const f of fs.readdirSync(SNAPSHOTS).filter((x) => x.endsWith('.html'))) expect(snapshot(f), f).not.toMatch(/autocomplete="off"/i);
  });
});

test.describe('autofill contract: conditional UI in js/passkey-first.js', () => {
  const src = fs.readFileSync(path.join(LOGIN, 'resources/js/passkey-first.js'), 'utf-8');
  const ask = src.slice(src.indexOf('async function ask('), src.indexOf('async function startConditional'));

  test('conditional UI is feature-detected with isConditionalMediationAvailable() before the request', () => {
    const start = src.slice(src.indexOf('async function startConditional'), src.indexOf('// ---- buttons'));
    expect(start).toMatch(/typeof win\.PublicKeyCredential\.isConditionalMediationAvailable !== 'function'/);
    expect(start).toMatch(/await win\.PublicKeyCredential\.isConditionalMediationAvailable\(\)/);
    expect(start).toMatch(/catch/); // autofill is optional: never an error for the user
  });

  test('every request aborts the one in flight BEFORE it creates its own: a modal and a conditional request never overlap', () => {
    const abort = ask.indexOf('current?.abort()');
    const create = ask.indexOf('new win.AbortController()');
    const call = ask.indexOf('nav.credentials.get(');
    expect(abort).toBeGreaterThan(-1);
    expect(abort).toBeLessThan(create);
    expect(create).toBeLessThan(call);
    expect(ask).toMatch(/signal: mine\.signal/);
    expect(ask).toMatch(/if \(current !== mine\) return;/); // a superseded request's rejection is ignored
  });

  test("the conditional request is the browser's own list: mediation conditional, never narrowed by allowCredentials", () => {
    expect(ask).toMatch(/source === 'conditional' \? 'conditional'/);
    expect(ask).toMatch(/source !== 'conditional' && useLast/);
  });

  test('autofill restarts after a cancelled modal request and after "Use another account"', () => {
    const onError = src.slice(src.indexOf('function onError('), src.indexOf('async function ask('));
    expect(onError).toMatch(/startConditional\(\)/);
    const other = src.slice(src.indexOf("otherButton.addEventListener('click'"), src.indexOf('// Another account signs in'));
    expect(other).toMatch(/current\?\.abort\(\)/);
    expect(other).toMatch(/startConditional\(\)/);
  });
});
