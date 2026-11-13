import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { THEMES_DIR, THEME_DIR, THEME_NAME } from './fixtures/idp-theme/theme-dir.cjs';

/**
 * Keycloak theme, output escaping (SEC-11, defence in depth for the kcSanitize bypass CVE-2026-107889).
 * Static: reads the .ftl files and the real Keycloak 26.6.1 HTML snapshots; no Keycloak needed.
 *
 *  1. No unescaped output (?no_esc / ?noesc / <#noautoesc> / auto_esc=false / a non-HTML output
 *     format) anywhere in the theme under test (IDP_THEME) except the WHITELIST below. A new one fails here.
 *  2. Every screen string that used to be printed raw is now an ordinary ${...}, which FreeMarker's
 *     HTML output format escapes (& < > " ' -> &amp; &lt; &gt; &quot; &#39;; checked against FreeMarker 2.3.32).
 *     Rendered with hostile payloads, no active HTML comes out and the text is shown literally.
 *  3. The messages with legitimate content in the snapshots round-trip through that escape unchanged.
 *
 *   cd tests && SKIP_REAL_AUTH=1 npx playwright test idp-theme-escape-static --project=chromium
 */

const ROOT = path.resolve(__dirname, '../..');
// The escaping rules are the v2 clone's behaviour; japan-trip (v1) is kept as in main (clone-and-version policy).
test.fixme(THEME_NAME !== 'japan-trip-v2', 'covers the v2 clone');
const THEMES = THEMES_DIR;
const SNAPSHOTS = path.join(__dirname, 'fixtures/idp-theme');

/**
 * The only unescaped outputs allowed, one entry per use: file (relative to keycloak/themes) and the exact
 * expression inside ${...}. Each one carries a "?no_esc WHITELIST" comment in the template saying why.
 */
const WHITELIST: { file: string; expr: string; why: string }[] = [
  {
    file: `${THEME_NAME}/login/template.ftl`,
    expr: 'url.ssoLoginInOtherTabsUrl?js_string',
    why: 'inside a <script> JS string: HTML escaping would break the & of the URL; ?js_string makes it safe there',
  },
  {
    file: `${THEME_NAME}/login/template.ftl`,
    expr: 'kcSanitize(message.summary)',
    why: 'message.summary is composed by Keycloak (bundles, realm localization) and may carry light formatting',
  },
];

function ftlFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) ftlFiles(p, out);
    else if (e.name.endsWith('.ftl')) out.push(p);
  }
  return out;
}

const stripComments = (s: string) => s.replace(/<#--[\s\S]*?-->/g, '');
const rel = (f: string) => path.relative(THEMES, f).split(path.sep).join('/');

/** The same escape FreeMarker's HTMLOutputFormat applies to ${...}. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  '&#x3C;script&#x3E;alert(1)&#x3C;/script&#x3E;',
  '&lt;b&gt;bold&lt;/b&gt;',
  '&amp;lt;i&amp;gt;',
  '"><svg onload=alert(1)>',
  "it's <a href=\"javascript:alert(1)\">x</a>",
];

const read = (f: string) => fs.readFileSync(path.join(THEMES, f), 'utf8');

test.describe('theme output escaping (static)', () => {
  test('no ?no_esc outside the whitelist, and each whitelisted use says why in the template', () => {
    const files = ftlFiles(THEME_DIR);
    expect(files.length).toBeGreaterThan(0);
    const seen = new Map<string, number>();
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      const src = stripComments(raw);
      // switches that turn escaping off for a region or a whole template
      expect(src, `${rel(file)}: <#noautoesc> / <#noescape>`).not.toMatch(/<#\s*(noautoesc|noescape)\b/);
      expect(src, `${rel(file)}: ?noesc`).not.toMatch(/\?\s*noesc\b/);
      for (const m of src.matchAll(/<#ftl\b([^>]*)>/g)) {
        // the plain-text e-mails (email/text) are plainText by design: they are not HTML. Everything else stays HTML.
        const format = /\/email\/text\//.test(`/${rel(file)}`) ? 'plainText' : 'HTML';
        expect(m[1], `${rel(file)}: <#ftl> must keep auto-escaping`).not.toMatch(/auto_?esc\s*=\s*(false|"false")/i);
        expect(m[1], `${rel(file)}: output_format`).toMatch(new RegExp(`output_format\\s*=\\s*["']${format}["']`));
      }
      // kcSanitize is only ever the argument of an allowed ?no_esc
      for (const m of src.matchAll(/\$\{([^}]*)\}/g)) {
        const expr = m[1]!.trim();
        const noEsc = /\?\s*no_esc\s*$/.test(expr);
        if (noEsc) {
          const inner = expr.replace(/\?\s*no_esc\s*$/, '').trim();
          const hit = WHITELIST.find((w) => w.file === rel(file) && w.expr === inner);
          expect(hit, `${rel(file)}: \${${expr}} is unescaped output and is not on the whitelist`).toBeTruthy();
          seen.set(`${rel(file)}|${inner}`, (seen.get(`${rel(file)}|${inner}`) ?? 0) + 1);
        } else {
          expect(expr, `${rel(file)}: kcSanitize without an allowed ?no_esc (its result would be escaped twice): \${${expr}}`).not.toMatch(/kcSanitize\(/);
        }
      }
      // ?no_esc anywhere else (e.g. inside <#assign>, <#if> or an attribute) is not allowed at all
      const total = [...src.matchAll(/\?\s*no_esc\b/g)].length;
      const inOutputs = [...src.matchAll(/\$\{([^}]*)\}/g)].filter((m) => /\?\s*no_esc\s*$/.test(m[1]!.trim())).length;
      expect(total, `${rel(file)}: ?no_esc outside a \${...} output`).toBe(inOutputs);
    }
    // the whitelist has no dead entries, each used exactly once, and each is explained in the template
    for (const w of WHITELIST) {
      expect(seen.get(`${w.file}|${w.expr}`), `whitelist entry never used (remove it): ${w.expr}`).toBe(1);
      expect(read(w.file), `${w.file}: a "?no_esc WHITELIST" comment`).toMatch(/\?no_esc WHITELIST \d\/\d/);
      expect(w.why.length).toBeGreaterThan(20);
    }
    expect(WHITELIST.length).toBe(2);
  });

  test('the JS-string use is ?js_string?no_esc, never a bare unescaped value', () => {
    const t = stripComments(read(`${THEME_NAME}/login/template.ftl`));
    expect(t).toContain('"${url.ssoLoginInOtherTabsUrl?js_string?no_esc}"');
    expect(t).not.toMatch(/kcSanitize\(url\./);
  });

  test('the screen strings that were raw are plain ${...} now (field errors, titles, buttons, support detail, required actions)', () => {
    const expectations: [string, RegExp][] = [
      [`${THEME_NAME}/login/login.ftl`, /\$\{messagesPerField\.getFirstError\('username','password'\)\}/],
      [`${THEME_NAME}/login/login-username.ftl`, /\$\{messagesPerField\.get\('username'\)\}/],
      [`${THEME_NAME}/login/login-password.ftl`, /\$\{messagesPerField\.get\('password'\)\}/],
      [`${THEME_NAME}/login/login-reset-password.ftl`, /\$\{messagesPerField\.get\('username'\)\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /\$\{msg\("webauthn-error-title"\)\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /\$\{msg\("doTryAgain"\)\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /<p id="jp-error-original">\$\{jpSummary\}<\/p>/],
      [`${THEME_NAME}/login/error.ftl`, /<p id="jp-error-original">\$\{jpSummary\}<\/p>/],
      [`${THEME_NAME}/login/info.ftl`, /\$\{msg\("\$\{messageHeader\}"\)\}/],
      [`${THEME_NAME}/login/info.ftl`, /\$\{msg\("requiredAction\.\$\{reqActionItem\}"\)\}/],
      // info.ftl: the summary is escaped explicitly, not by assumption
      [`${THEME_NAME}/login/info.ftl`, /<p class="instruction">\$\{message\.summary\?esc\}/],
    ];
    for (const [f, re] of expectations) expect(stripComments(read(f)), `${f}: ${re}`).toMatch(re);
  });

  test('theme message bundles carry no HTML, so nothing legitimate needed the unescaped path', () => {
    for (const lang of ['en', 'es']) {
      const props = read(`${THEME_NAME}/login/messages/messages_${lang}.properties`);
      for (const line of props.split('\n')) {
        if (/^\s*[#!]/.test(line)) continue;
        const value = line.slice(line.indexOf('=') + 1);
        expect(value, `${lang}: ${line}`).not.toMatch(/<\/?[a-zA-Z][^>]*>|&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/);
      }
    }
  });

  test('hostile payloads in every escaped field produce no active HTML and show as literal text', async ({ page }) => {
    // Render exactly the printed fields of the templates, with the payload as the value and FreeMarker's escape applied.
    const fields: [string, RegExp][] = [
      [`${THEME_NAME}/login/login.ftl`, /\$\{(messagesPerField\.getFirstError\('username','password'\))\}/],
      [`${THEME_NAME}/login/login-username.ftl`, /\$\{(messagesPerField\.get\('username'\))\}/],
      [`${THEME_NAME}/login/login-password.ftl`, /\$\{(messagesPerField\.get\('password'\))\}/],
      [`${THEME_NAME}/login/login-reset-password.ftl`, /\$\{(messagesPerField\.get\('username'\))\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /\$\{(msg\("webauthn-error-title"\))\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /\$\{(msg\("doTryAgain"\))\}/],
      [`${THEME_NAME}/login/webauthn-error.ftl`, /<p id="jp-error-original">\$\{(jpSummary)\}<\/p>/],
      [`${THEME_NAME}/login/error.ftl`, /<p id="jp-error-original">\$\{(jpSummary)\}<\/p>/],
      [`${THEME_NAME}/login/info.ftl`, /\$\{(msg\("\$\{messageHeader\}"\))\}/],
      [`${THEME_NAME}/login/info.ftl`, /\$\{(msg\("requiredAction\.\$\{reqActionItem\}"\))\}/],
      [`${THEME_NAME}/login/info.ftl`, /\$\{(message\.summary)\?esc\}/],
    ];
    await page.route('**/*', (r) => r.abort());
    for (const [file, re] of fields) {
      const src = stripComments(read(file));
      const m = re.exec(src);
      expect(m, `${file}: ${re}`).toBeTruthy();
      expect(m![0], `${file}: field must not be unescaped`).not.toMatch(/no_esc/);
      for (const payload of PAYLOADS) {
        // the template's own ${...} replaced by what FreeMarker emits for the payload
        const html = `<div id="probe">${m![0].replace(/\$\{.*\}/, esc(payload))}</div>`;
        await page.setContent(`<!doctype html><body>${html}</body>`, { waitUntil: 'domcontentloaded' });
        const result = await page.evaluate(() => {
          const p = document.getElementById('probe')!;
          return {
            active: p.querySelectorAll('*').length,
            attrs: [...p.querySelectorAll('*')].some((el) => el.getAttributeNames().some((a) => /^on/i.test(a))),
            text: p.textContent,
          };
        });
        const wrapper = m![0].startsWith('<p') ? 1 : 0; // the template's own <p>
        expect(result.active, `${file} with ${payload}: elements created by the payload`).toBe(wrapper);
        expect(result.attrs, `${file} with ${payload}: event handler attribute`).toBe(false);
        expect(result.text, `${file} with ${payload}: text shown literally`).toBe(payload);
      }
    }
  });

  test('the escape leaves entities as text: &lt; and &amp;lt; are not decoded a second time', async ({ page }) => {
    await page.route('**/*', (r) => r.abort());
    for (const [payload, shown] of [['&lt;', '&lt;'], ['&amp;lt;', '&amp;lt;'], ['&#x3C;script&#x3E;', '&#x3C;script&#x3E;']] as const) {
      await page.setContent(`<!doctype html><body><p id="p">${esc(payload)}</p></body>`, { waitUntil: 'domcontentloaded' });
      expect(await page.locator('#p').textContent()).toBe(shown);
      expect(await page.locator('#p *').count()).toBe(0);
    }
  });

  test('snapshots of real Keycloak: every message with legitimate content renders the same through the default escape', async ({ page }) => {
    await page.route('**/*', (r) => r.abort());
    const picks: [string, string][] = [
      ['error.html', '#jp-error-original'],
      ['error-client.html', '#jp-error-original'],
      ['error-expired.html', '#jp-error-original'],
      ['webauthn-error-enrol.html', '#jp-error-original'],
      ['webauthn-error-enrol.html', '#jp-passkey-error-text'],
      ['webauthn-error-aia.html', '#jp-passkey-error-text'],
      ['webauthn-error-login.html', '#jp-passkey-error-text'],
      ['password-error.html', '.jp-alert__text'],
      ['update-password-error.html', '.jp-alert__text'],
      ['username.html', 'h1'],
      ['info.html', 'h1'],
    ];
    let checked = 0;
    for (const [file, selector] of picks) {
      const html = fs.readFileSync(path.join(SNAPSHOTS, file), 'utf8');
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      const el = page.locator(selector).first();
      if ((await el.count()) === 0) continue;
      const text = (await el.textContent()) ?? '';
      expect(text.trim().length, `${file} ${selector}`).toBeGreaterThan(0);
      // the snapshot's text, escaped as FreeMarker would, parsed again, is the same text with no extra elements
      const back = await page.evaluate((t) => {
        const d = document.createElement('div');
        d.innerHTML = t;
        return { text: d.textContent, children: d.children.length };
      }, esc(text));
      expect(back.text, `${file} ${selector}`).toBe(text);
      expect(back.children, `${file} ${selector}: no element in a plain message`).toBe(0);
      // and the real snapshot carries no markup inside these message nodes either
      expect(await el.locator('*').count(), `${file} ${selector}: markup inside a message`).toBeLessThanOrEqual(selector === 'h1' ? 1 : 0);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(7);
  });
});
