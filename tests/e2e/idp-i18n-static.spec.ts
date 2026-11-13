import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { THEME_DIR } from './fixtures/idp-theme/theme-dir.cjs';

/**
 * KC-I18N-01, static half (no Keycloak, no browser): the realm follows the browser language
 * (terraform: internationalization en + es, default en), so
 *   1. the login theme must not render a language dropdown (owner decision: auto-detection only);
 *   2. English and Spanish must stay in sync: every custom login message and every e-mail message
 *      exists in both languages, with the same {n} placeholders.
 * The live half (the language Keycloak picks, pages and e-mails) is idp-i18n.spec.ts.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test idp-i18n-static --project=chromium
 */

const ROOT = path.resolve(__dirname, '../..');
const THEME = THEME_DIR;
const LOGIN = path.join(THEME, 'login');
const EMAIL = path.join(THEME, 'email');

/** key -> value of a .properties file (no continuation lines are used in these files). */
function parseProperties(file: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [i, raw] of fs.readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const eq = line.indexOf('=');
    expect(eq, `${path.basename(file)}:${i + 1} is "key=value"`).toBeGreaterThan(0);
    const key = line.slice(0, eq).trim();
    expect(out.has(key), `${path.basename(file)}: duplicate key ${key}`).toBe(false);
    out.set(key, line.slice(eq + 1).trim());
  }
  return out;
}

const placeholders = (value: string): string[] => [...new Set(value.match(/\{\d+\}/g) ?? [])].sort();

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

test.describe('login theme: no language dropdown', () => {
  test('template.ftl renders no locale selector', () => {
    const template = fs.readFileSync(path.join(LOGIN, 'template.ftl'), 'utf8');
    // Strip FreeMarker comments: the one that explains the absence names the words.
    const code = template.replace(/<#--[\s\S]*?-->/g, '');
    for (const token of ['locale.supported', 'kc-locale', 'kc-current-locale-link', 'language-switch', 'kcLocale', 'l.url', 'l.label']) {
      expect(code, `template.ftl must not contain ${token}`).not.toContain(token);
    }
  });

  test('no other login template renders one either', () => {
    for (const file of fs.readdirSync(LOGIN).filter((f) => f.endsWith('.ftl'))) {
      const code = fs.readFileSync(path.join(LOGIN, file), 'utf8').replace(/<#--[\s\S]*?-->/g, '');
      expect(code, file).not.toMatch(/locale\.supported|kc-locale|language-switch/);
    }
  });

  test('theme.properties and the stylesheet carry no locale-switcher leftovers', () => {
    expect(fs.readFileSync(path.join(LOGIN, 'theme.properties'), 'utf8')).not.toMatch(/^kcLocale/m);
    const css = fs.readFileSync(path.join(LOGIN, 'resources/css/login.css'), 'utf8');
    expect(css).not.toMatch(/jp-locale|kc-locale/);
  });

  test('the page still declares its language and direction from the resolved locale', () => {
    const template = fs.readFileSync(path.join(LOGIN, 'template.ftl'), 'utf8');
    expect(template).toContain('lang="${lang}"');
    expect(template).toContain('locale.rtl');
  });

  test('both themes offer exactly the languages the realm enables (en, es)', () => {
    for (const theme of ['login', 'email']) {
      const props = fs.readFileSync(path.join(THEME, theme, 'theme.properties'), 'utf8');
      const locales = /^locales=(.*)$/m.exec(props)?.[1]?.split(',').map((s) => s.trim()).sort();
      expect(locales, `${theme}/theme.properties locales`).toEqual(['en', 'es']);
    }
    const tf = fs.readFileSync(path.join(ROOT, 'terraform/keycloak/main.tf'), 'utf8');
    expect(tf).toMatch(/internationalization\s*\{[^}]*supported_locales\s*=\s*\["en",\s*"es"\][^}]*default_locale\s*=\s*"en"/);
  });
});

test.describe('English and Spanish messages stay in sync', () => {
  const login = {
    en: parseProperties(path.join(LOGIN, 'messages/messages_en.properties')),
    es: parseProperties(path.join(LOGIN, 'messages/messages_es.properties')),
  };
  const email = {
    en: parseProperties(path.join(EMAIL, 'messages/messages_en.properties')),
    es: parseProperties(path.join(EMAIL, 'messages/messages_es.properties')),
  };

  test('every login message of the English file exists in Spanish', () => {
    const missing = [...login.en.keys()].filter((k) => !login.es.has(k));
    expect(missing, 'keys in messages_en.properties missing from messages_es.properties').toEqual([]);
  });

  test('every custom jp* login message of the Spanish file exists in English', () => {
    // (Spanish also overrides some of Keycloak's own keys, e.g. doCancel; those need no English twin.)
    const extra = [...login.es.keys()].filter((k) => k.startsWith('jp') && !login.en.has(k));
    expect(extra, 'jp* keys only in messages_es.properties').toEqual([]);
  });

  test('every jp* message the login templates ask for is defined in both languages', () => {
    const used = new Set<string>();
    for (const file of fs.readdirSync(LOGIN).filter((f) => f.endsWith('.ftl'))) {
      for (const m of fs.readFileSync(path.join(LOGIN, file), 'utf8').matchAll(/\bmsg(?:Str)?\(\s*"(jp[A-Za-z0-9]+)"/g)) used.add(m[1]!);
    }
    for (const key of used) {
      expect(login.en.has(key), `${key} in messages_en.properties`).toBe(true);
      expect(login.es.has(key), `${key} in messages_es.properties`).toBe(true);
    }
    expect(used.size).toBeGreaterThan(15);
  });

  test('login messages carry the same placeholders in both languages', () => {
    for (const [key, en] of login.en) {
      const es = login.es.get(key);
      if (es !== undefined) expect(placeholders(es), `${key} placeholders`).toEqual(placeholders(en));
    }
  });

  test('the e-mail message files have exactly the same keys', () => {
    expect([...email.es.keys()].sort()).toEqual([...email.en.keys()].sort());
  });

  test('e-mail messages carry the same placeholders in both languages', () => {
    for (const [key, en] of email.en) expect(placeholders(email.es.get(key) ?? ''), `${key} placeholders`).toEqual(placeholders(en));
  });

  test('every e-mail template message and subject is defined in both languages', () => {
    const used = new Set<string>();
    for (const file of walk(path.join(EMAIL, 'html')).concat(walk(path.join(EMAIL, 'text')))) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/\bmsg\(\s*"([^"]+)"/g)) used.add(m[1]!);
    }
    // Keys the e-mail theme inherits from Keycloak's own bundle (parent=keycloak) are not ours to translate.
    const ours = [...used].filter((k) => email.en.has(k) || email.es.has(k) || /^(email|event|passwordReset|executeActions|identityProviderLink|orgInvite|workflow)/.test(k));
    for (const key of ours) {
      expect(email.en.has(key), `${key} in email messages_en.properties`).toBe(true);
      expect(email.es.has(key), `${key} in email messages_es.properties`).toBe(true);
    }
    const subjects = [...email.en.keys()].filter((k) => k.endsWith('Subject'));
    expect(subjects.length).toBeGreaterThan(5);
    for (const key of subjects) expect(email.es.get(key)?.length, `${key} (Spanish subject)`).toBeGreaterThan(0);
  });

  test('no message is left empty in either language', () => {
    for (const [name, files] of [['login', login], ['email', email]] as const) {
      for (const lang of ['en', 'es'] as const) {
        const empty = [...files[lang]].filter(([, v]) => v === '').map(([k]) => k);
        expect(empty, `${name} ${lang} empty values`).toEqual([]);
      }
    }
  });
});
