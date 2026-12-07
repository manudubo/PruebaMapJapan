import { describe, expect, it } from 'vitest';
import { buildOtpMessage, type OtpMessagePurpose } from './otp-message';
import { escapeHtml, pickEmailLang, pickRequestEmailLang, requestEmailLang, renderHtml, safeHref, type EmailParts } from './layout';

// MAIL-02 / OTP-UX-01: the OTP e-mail builder and the shared layout. Pure functions, no I/O.

const PURPOSES: OtpMessagePurpose[] = ['login', 'email_verify', 'recovery', 'password_change'];
const CODE = '482916';

describe('buildOtpMessage', () => {
  for (const lang of ['en', 'es'] as const) {
    for (const purpose of PURPOSES) {
      describe(`${lang} / ${purpose}`, () => {
        const m = buildOtpMessage(purpose, CODE, lang);

        it('subject names the product, is code-free and short (owner rule: nothing on lock screens)', () => {
          expect(m.subject).toContain('TPlan');
          expect(m.subject).not.toMatch(/\d/);
          expect(m.subject.length).toBeLessThanOrEqual(80);
          // eslint-disable-next-line no-control-regex
          expect(m.subject).not.toMatch(/[\u0000-\u001f]/);
        });

        it('preheader is code-free too (it shows in the same inbox preview)', () => {
          const pre = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(m.html)![1]!;
          expect(pre).not.toContain(CODE);
          expect(pre.replace(/&#\d+;/g, '')).not.toMatch(/\d{4,}/);
          expect(pre).toMatch(/10/);
        });

        it('text has the sentence "<label> <code>" on one line, the code once, and the expiry', () => {
          const line = lang === 'es' ? `Tu código de TPlan es ${CODE}` : `Your TPlan code is ${CODE}`;
          expect(m.text.split('\n').filter((l) => l === line)).toHaveLength(1);
          expect(m.text.match(new RegExp(CODE, 'g'))).toHaveLength(1);
          expect(m.text).toMatch(/10 (minutes|minutos)/);
        });

        it('html: the code sits alone in its box and no extra sentence repeats what the lead line says; plain text keeps the sentence', () => {
          const label = lang === 'es' ? 'Tu código de TPlan es' : 'Your TPlan code is';
          const body = m.html.replace(/<style>[^]*?<\/style>/, '').replace(/<div style="display:none[^]*?<\/div>/, '');
          expect(body.match(new RegExp(CODE, 'g'))).toHaveLength(1);
          // Owner rule: the box holds the six digits and no words, so a double tap or a drag copies exactly the code.
          const box = /<td class="jp-code"[^>]*>([^]*?)<\/td>/.exec(body);
          expect(box).not.toBeNull();
          expect(box![1]!.replace(/<[^>]+>/g, '').trim()).toBe(CODE);
          // "Your TPlan code is" was redundant next to the lead line and did not make Gmail offer "Copy code": not in the HTML.
          expect(body).not.toContain(label);
          const visible = body.replace(/<head>[^]*?<\/head>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
          expect(visible).not.toMatch(new RegExp(`${CODE.slice(0, 3)}[ -]${CODE.slice(3)}`));
          // The plain-text part keeps the sentence and the code on one line.
          expect(m.text).toContain(`${label} ${CODE}`);
        });

        it('no other number of 4+ digits anywhere visible, in either part', () => {
          const visibleHtml = m.html.replace(/<head>[^]*?<\/head>/, '').replace(/<div style="display:none[^]*?<\/div>/, '').replace(/<[^>]+>/g, ' ');
          for (const part of [m.text, visibleHtml]) {
            expect((part.match(/\d{4,}/g) ?? []).filter((n) => n !== CODE)).toEqual([]);
          }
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
    expect(buildOtpMessage('login', CODE).subject).toBe('Tu código de acceso de TPlan');
  });

  it('one consistent, code-free subject per purpose and language', () => {
    const expected = {
      en: {
        login: 'Your TPlan sign-in code',
        email_verify: 'Your TPlan verification code',
        recovery: 'Your TPlan recovery code',
        password_change: 'Your TPlan password change code',
      },
      es: {
        login: 'Tu código de acceso de TPlan',
        email_verify: 'Tu código de verificación de TPlan',
        recovery: 'Tu código de recuperación de TPlan',
        password_change: 'Tu código de cambio de contraseña de TPlan',
      },
    } as const;
    for (const lang of ['en', 'es'] as const) {
      for (const purpose of PURPOSES) expect(buildOtpMessage(purpose, CODE, lang).subject).toBe(expected[lang][purpose]);
    }
  });

  it('body language follows the requested language (html lang, lead and expiry)', () => {
    const en = buildOtpMessage('recovery', CODE, 'en');
    const es = buildOtpMessage('recovery', CODE, 'es');
    expect(en.html).toContain('<html lang="en"');
    expect(es.html).toContain('<html lang="es"');
    expect(en.text).toContain('Use this code to recover your TPlan account');
    expect(es.text).toContain('Usá este código para recuperar tu cuenta de TPlan');
    expect(en.text).not.toContain('Usá');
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

describe('pickRequestEmailLang / requestEmailLang (UI language over Accept-Language)', () => {
  it.each([
    ['en', 'es-AR,es;q=0.9', 'en'],
    ['es', 'en-US,en;q=0.9', 'es'],
    ['en-GB', undefined, 'en'],
    ['EN', 'es', 'en'],
    [undefined, 'en-US,en;q=0.9', 'en'],
    ['', 'en', 'en'],
    ['fr', 'en-US', 'en'],
    ['fr', 'de', 'es'],
    [undefined, undefined, 'es'],
    ['en\r\nX: y', undefined, 'es'],
  ] as const)('ui=%s accept=%s -> %s', (ui, accept, expected) => {
    expect(pickRequestEmailLang(ui, accept)).toBe(expected);
  });

  it('reads both headers from a request context', () => {
    const headers: Record<string, string> = { 'content-language': 'en', 'accept-language': 'es' };
    expect(requestEmailLang({ req: { header: (n: string) => headers[n] } })).toBe('en');
  });
});
