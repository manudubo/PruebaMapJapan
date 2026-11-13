import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installFormNormalization } from '@/modules/formNormalization';

const THEMES = ['japan-trip', 'japan-trip-v2'] as const; // clone-and-version policy: the UI rules cover every theme version

describe.each(THEMES)('Keycloak form whitespace normalization: %s', (name) => {
  const themeScript = readFileSync(resolve(__dirname, `../../keycloak/themes/${name}/login/resources/js/jp-login.js`), 'utf8');
  afterEach(() => { document.body.innerHTML = ''; });

  it('trims registration identifiers and names before the form handler reads them', () => {
    document.body.innerHTML = `<form><input name="email" value="  rimain@hotmail.com &#160;">
      <input name="username" value="  rimain@hotmail.com  ">
      <input name="firstName" value="  María del  Carmen  "><button type="submit">Create</button></form>`;
    window.eval(themeScript);
    const form = document.querySelector('form')!;
    let submitted: Record<string, FormDataEntryValue> = {};
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitted = Object.fromEntries(new FormData(form));
    });
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(submitted).toEqual({ email: 'rimain@hotmail.com', username: 'rimain@hotmail.com', firstName: 'María del  Carmen' });
  });

  it('preserves passwords, revealed passwords, tokens, API keys, OTP and multiline text', () => {
    document.body.innerHTML = `<form>
      <input type="password" name="password" value="  keep me  ">
      <input type="text" id="password-new" value="  revealed  ">
      <input name="api-key" value="  secret  "><input name="token" value="  token  ">
      <input name="otp" autocomplete="one-time-code" value=" 123456 ">
      <textarea name="notes">  first\n  second  </textarea>
      <input type="hidden" name="state" value="  opaque  "></form>`;
    window.eval(themeScript);
    const fields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea'));
    const before = fields.map((input) => input.value);
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true }));
    expect(fields.map((input) => input.value)).toEqual(before);
  });
});

describe('application form normalization', () => {
  it('handles dynamically mounted forms before their submit handler and keeps meaningful spacing', () => {
    const root = document.implementation.createHTMLDocument();
    const dispose = installFormNormalization(root);
    root.body.innerHTML = `<form><input name="name" value="  Japan  winter  ">
      <input type="url" name="maps_url" value="&#160;https://example.test/place&#160;">
      <textarea name="notes">  first\n second  </textarea><input name="password" type="text" value=" pass "></form>`;
    const form = root.querySelector('form')!;
    let payload: Record<string, FormDataEntryValue> = {};
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      payload = Object.fromEntries(new FormData(form));
    });
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(payload).toEqual({ name: 'Japan  winter', maps_url: 'https://example.test/place', notes: '  first\n second  ', password: ' pass ' });
    dispose();
  });

  it.each(['click', 'keydown', 'focusout'])('normalizes before %s reaches the field/button handler', (type) => {
    const root = document.implementation.createHTMLDocument();
    const dispose = installFormNormalization(root);
    root.body.innerHTML = '<form><input type="email" name="email"><button type="submit">Save</button></form>';
    const input = root.querySelector('input')!;
    input.value = '\u00a0rimain@hotmail.com\u00a0';
    const target = type === 'click' ? root.querySelector('button')! : input;
    let observed = '';
    target.addEventListener(type, (event) => { event.preventDefault(); observed = input.value; });
    target.dispatchEvent(type === 'keydown'
      ? new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true })
      : new Event(type, { bubbles: true, cancelable: true }));
    expect(observed).toBe('rimain@hotmail.com');
    dispose();
  });

  it('does not normalize while typing, entering multiline text or operating another button', () => {
    const root = document.implementation.createHTMLDocument();
    const dispose = installFormNormalization(root);
    root.body.innerHTML = '<form><input name="name" value="  typing  "><textarea>line\n</textarea><button type="button">Show password</button></form>';
    const input = root.querySelector('input')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    root.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    root.querySelector('button')!.dispatchEvent(new Event('click', { bubbles: true }));
    expect(input.value).toBe('  typing  ');
    dispose();
  });

  it('preserves explicit opt-outs and credentials even when their input is revealed', () => {
    const root = document.implementation.createHTMLDocument();
    const dispose = installFormNormalization(root);
    root.body.innerHTML = `<form><input id="ai-key" type="text" value=" secret ">
      <input autocomplete="new-password" type="text" value=" revealed ">
      <input autocomplete="one-time-code" value=" 123456 ">
      <input name="expression" data-preserve-whitespace value=" leading matters ">
      <input type="hidden" value=" opaque "></form>`;
    const inputs = Array.from(root.querySelectorAll('input'));
    const original = inputs.map((input) => input.value);
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true }));
    expect(inputs.map((input) => input.value)).toEqual(original);
    dispose();
  });

  it('is installed in each application entrypoint that contains or mounts forms', () => {
    for (const file of ['main.ts', 'pages/dashboard.ts', 'pages/profile.ts', 'pages/trip-edit.ts', 'pages/recover.ts', 'pages/tripDetail.ts']) {
      expect(readFileSync(resolve(__dirname, '../src', file), 'utf8')).toContain("import '@/modules/formNormalizationInit'");
    }
  });
});
