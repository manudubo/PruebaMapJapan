import { describe, expect, it } from 'vitest';
import { buildOtpMessage, type OtpMessagePurpose } from './otp-message';
import { escapeHtml, pickEmailLang, renderHtml, safeHref, type EmailParts } from './layout';

// MAIL-02 / OTP-UX-01: the OTP e-mail builder and the shared layout. Pure functions, no I/O.

const PURPOSES: OtpMessagePurpose[] = ['login', 'email_verify', 'recovery', 'password_change'];
/** Owner decision: only these lead the subject with the code; account-takeover codes do not. */
const CODE_IN_SUBJECT: OtpMessagePurpose[] = ['login', 'email_verify'];
const CODE = '482916';

describe('buildOtpMessage', () => {
  for (const lang of ['en', 'es'] as const) {
    for (const purpose of PURPOSES) {
      describe(`${lang} / ${purpose}`, () => {
        const m = buildOtpMessage(purpose, CODE, lang);

        it('subject names the product; the code leads it only for login / sign-up (never recovery / password change)', () => {
          if (CODE_IN_SUBJECT.includes(purpose)) expect(m.subject.startsWith(`${CODE} `)).toBe(true);
          else expect(m.subject).not.toContain(CODE);
          expect(m.subject).toContain('Japan Trip');
          expect(m.subject.length).toBeLessThanOrEqual(80);
          // eslint-disable-next-line no-control-regex
          expect(m.subject).not.toMatch(/[\u0000-\u001f]/);
        });

        it('text has the code alone on its own line, once, and the expiry', () => {
          const lines = m.text.split('\n');
          expect(lines.filter((l) => l === CODE)).toHaveLength(1);
          expect(m.text.match(new RegExp(CODE, 'g'))).toHaveLength(1);
          expect(m.text).toMatch(/10 (minutes|minutos)/);
        });

        it('html has the code alone in its own monospace cell and in the preheader only otherwise', () => {
          expect(m.html).toMatch(new RegExp(`<td class="jp-code"[^>]*monospace[^>]*>${CODE}</td>`));
          const withoutPreheader = m.html.replace(/<div style="display:none[^]*?<\/div>/, '');
          expect(withoutPreheader.match(new RegExp(CODE, 'g'))).toHaveLength(1);
          expect(m.html).toMatch(/<div style="display:none;[^>]*>[^<]*482916/);
        });

        it('html has no external references and no script', () => {
          expect(m.html).not.toMatch(/<link\b|<script\b|@import|url\(|<img\b|https?:\/\//i);
        });

        it('has the ignore footer in both parts', () => {
          const ignore = lang === 'es' ? /ignorá este e-mail/ : /you can ignore this e-mail/;
          expect(m.text).toMatch(ignore);
          expect(m.html).toMatch(ignore);
        });

        it('declares the language and light/dark support', () => {
          expect(m.html).toContain(`<html lang="${lang}"`);
          expect(m.html).toContain('<meta name="color-scheme" content="light dark">');
          expect(m.html).toContain('@media (prefers-color-scheme:dark)');
        });
      });
    }
  }

  it('defaults to Spanish, like the realm', () => {
    expect(buildOtpMessage('login', CODE).subject).toBe(`${CODE} es tu código de Japan Trip`);
  });

  it('English login subject is "<code> is your Japan Trip code"', () => {
    expect(buildOtpMessage('login', CODE, 'en').subject).toBe(`${CODE} is your Japan Trip code`);
  });

  it('password change and recovery subjects carry no digits at all (lock-screen exposure)', () => {
    for (const lang of ['en', 'es'] as const) {
      for (const purpose of ['recovery', 'password_change'] as const) {
        expect(buildOtpMessage(purpose, CODE, lang).subject).not.toMatch(/\d/);
      }
    }
    expect(buildOtpMessage('password_change', CODE, 'en').subject).toBe('Your Japan Trip password change code');
    expect(buildOtpMessage('password_change', CODE, 'es').subject).toBe('Tu código para cambiar la contraseña de Japan Trip');
  });

  it('the expiry shown follows the argument', () => {
    expect(buildOtpMessage('login', CODE, 'en', 15).text).toContain('15 minutes');
  });
});

describe('layout escaping and links', () => {
  const xss = `<img src=x onerror=alert(1)>"'&</td><script>alert(1)</script>`;
  const parts: EmailParts = {
    lang: 'en',
    title: xss,
    preheader: xss,
    blocks: [
      { t: 'heading', text: xss },
      { t: 'p', text: xss },
      { t: 'code', code: xss },
      { t: 'note', text: xss },
      { t: 'button', label: xss, href: 'https://app.example.com/a?x=1&y=2' },
      { t: 'link', label: xss, href: 'https://app.example.com/a?x=1&y=2' },
    ],
    ignore: xss,
    auto: xss,
  };

  it('every caller string is escaped everywhere it is rendered', () => {
    const html = renderHtml(parts);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;&lt;/td&gt;');
    // & in an href is written as &amp;; quotes never get in (safeHref)
    expect(html).toContain('href="https://app.example.com/a?x=1&amp;y=2"');
  });

  it('safeHref accepts http(s) only', () => {
    expect(safeHref('https://a.example/x?y=1')).toBe('https://a.example/x?y=1');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example', 'https://a.example/" onclick="x', 'https://a b', 'mailto:a@b.co']) {
      expect(() => safeHref(bad), bad).toThrow();
    }
  });

  it('escapeHtml escapes the five characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe('pickEmailLang', () => {
  it.each([
    [undefined, 'es'],
    ['', 'es'],
    ['es-AR,es;q=0.9,en;q=0.8', 'es'],
    ['en-US,en;q=0.9', 'en'],
    ['fr-FR,en;q=0.5', 'en'],
    ['fr-FR,de', 'es'],
    ['EN', 'en'],
  ] as const)('%s -> %s', (header, expected) => {
    expect(pickEmailLang(header)).toBe(expected);
  });
});
