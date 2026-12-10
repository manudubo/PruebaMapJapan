/**
 * MAIL-02: the shared look of the e-mails the backend sends (the OTP e-mail).
 * Keycloak's e-mails use the mirror in keycloak/themes/japan-trip/email/html/template.ftl;
 * both copy the tokens from config/email-theme.json, and email-theme.test.ts fails on drift.
 *
 * Decisions (see also docs in the test file):
 *  - table layout, 600 px maximum, every colour/size inline so clients that drop <style> still
 *    get the light design; the only <style> block holds the dark-mode and narrow-screen
 *    overrides (clients that ignore it keep the inline light look);
 *  - no <link>, no <script>, no web fonts, no remote images: the wordmark is text;
 *  - hidden preheader, `color-scheme` metas, a bulletproof button, the OTP on its own line in
 *    a large monospace block;
 *  - every caller value goes through escapeHtml(); a link must be http(s) (safeHref).
 */

export type EmailLang = 'es' | 'en';

/** Mirror of config/email-theme.json (checked by email-theme.test.ts). */
export const TOKENS = {
  brand: 'TPlan',
  maxWidth: 600,
  font: {
    sans: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
    mono: "'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
  size: { body: 16, small: 13, heading: 22, code: 36, wordmark: 18 },
  space: { outer: 24, outerMobile: 12, card: 32, cardMobile: 20, block: 16 },
  radius: 0,
  light: {
    bg: '#f6f3ee',
    card: '#fffdf9',
    text: '#14110f',
    muted: '#4f4a44',
    subtle: '#675f57',
    border: '#d9d3ca',
    link: '#234a8f',
    accent: '#234a8f',
    button: '#234a8f',
    buttonText: '#ffffff',
    codeBg: '#f6f3ee',
  },
  dark: {
    bg: '#121214',
    card: '#1a1a1e',
    text: '#f3f0ea',
    muted: '#b3ada4',
    subtle: '#a39d94',
    border: '#34343a',
    link: '#a9bdf0',
    accent: '#8fabe8',
    button: '#2f5bb0',
    buttonText: '#ffffff',
    codeBg: '#232328',
  },
} as const;

export type EmailBlock =
  | { t: 'heading'; text: string }
  | { t: 'p'; text: string }
  /**
   * A one-time code, alone in its box in the HTML part so selecting it never drags words along (owner rule after V4-06).
   * `label` ("Your TPlan code is") is written in the plain-text part as "<label> <code>" on one line; the HTML part shows
   * it on its own line above the box only with `showLabel`, which the OTP e-mail does not use (the lead line already says it).
   */
  | { t: 'code'; code: string; label?: string; showLabel?: boolean }
  | { t: 'button'; label: string; href: string }
  /** The link spelled out (for clients that block the button), small and monospaced. */
  | { t: 'link'; label: string; href: string }
  | { t: 'note'; text: string };

export interface EmailParts {
  lang: EmailLang;
  /** <title> and the heading of the plain-text part. */
  title: string;
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  blocks: EmailBlock[];
  /** "If this was not you, ignore this e-mail." */
  ignore: string;
  /** "Automated message, do not reply." */
  auto: string;
}

const AMP = /&/g;
const LT = /</g;
const GT = />/g;
const QUOT = /"/g;
const APOS = /'/g;

export function escapeHtml(value: string): string {
  return value.replace(AMP, '&amp;').replace(LT, '&lt;').replace(GT, '&gt;').replace(QUOT, '&quot;').replace(APOS, '&#39;');
}

/** Only http(s) links reach an href: no javascript:, data: or protocol-relative values. */
export function safeHref(href: string): string {
  if (!/^https?:\/\/[^\s<>"'`]+$/i.test(href)) throw new Error('email link must be an absolute http(s) URL');
  return href;
}

/** Pick the e-mail language from Accept-Language: Spanish unless English is clearly preferred. */
export function pickEmailLang(acceptLanguage: string | undefined | null): EmailLang {
  for (const part of (acceptLanguage ?? '').split(',')) {
    const tag = part.split(';')[0]!.trim().toLowerCase();
    if (tag === 'es' || tag.startsWith('es-')) return 'es';
    if (tag === 'en' || tag.startsWith('en-')) return 'en';
  }
  return 'es';
}

/**
 * The UI language the app sends explicitly (`Content-Language: en|es`, a CORS-safelisted header so no
 * preflight or CORS change is needed) wins over Accept-Language: the browser's language list says
 * what the browser is set to, the app's UI language is what the user is actually reading. Anything
 * unknown falls through to Accept-Language and then to Spanish.
 */
export function pickRequestEmailLang(
  uiLang: string | undefined | null,
  acceptLanguage: string | undefined | null,
): EmailLang {
  const tag = (uiLang ?? '').split(',')[0]!.trim().toLowerCase();
  if (tag === 'es' || tag.startsWith('es-')) return 'es';
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  return pickEmailLang(acceptLanguage);
}

/** The e-mail language of a request (Hono context): UI language header, then Accept-Language, then es. */
export function requestEmailLang(c: { req: { header(name: string): string | undefined } }): EmailLang {
  return pickRequestEmailLang(c.req.header('content-language'), c.req.header('accept-language'));
}

const L = TOKENS.light;
const D = TOKENS.dark;
const T = TOKENS;

/** Head <style>: dark mode + narrow screens only. Inline styles carry the light defaults. */
function headStyle(): string {
  return [
    ':root{color-scheme:light dark;supported-color-schemes:light dark}',
    `@media (max-width:${T.maxWidth + 20}px){`,
    `.jp-outer{padding:${T.space.outerMobile}px !important}`,
    `.jp-pad{padding:${T.space.cardMobile}px !important}`,
    `.jp-code{font-size:${Math.round(T.size.code * 0.85)}px !important;letter-spacing:4px !important}`,
    '}',
    '@media (prefers-color-scheme:dark){',
    `.jp-bg{background-color:${D.bg} !important}`,
    `.jp-card{background-color:${D.card} !important;border-color:${D.border} !important}`,
    `.jp-accent{border-top-color:${D.accent} !important}`,
    `.jp-text{color:${D.text} !important}`,
    `.jp-muted{color:${D.muted} !important}`,
    `.jp-subtle{color:${D.subtle} !important}`,
    `.jp-link{color:${D.link} !important}`,
    `.jp-btn{background-color:${D.button} !important;border-color:${D.button} !important}`,
    `.jp-btn-text{color:${D.buttonText} !important}`,
    `.jp-code{background-color:${D.codeBg} !important;border-color:${D.border} !important;color:${D.text} !important}`,
    `.jp-rule{border-color:${D.border} !important}`,
    '}',
  ].join('\n');
}

const sans = `font-family:${T.font.sans};`;
const mono = `font-family:${T.font.mono};`;

function block(b: EmailBlock): string {
  switch (b.t) {
    case 'heading':
      return `<tr><td class="jp-text" style="${sans}font-size:${T.size.heading}px;line-height:1.3;font-weight:600;color:${L.text};padding:0 0 ${T.space.block}px 0;">${escapeHtml(b.text)}</td></tr>`;
    case 'p':
      return `<tr><td class="jp-text" style="${sans}font-size:${T.size.body}px;line-height:1.55;color:${L.text};padding:0 0 ${T.space.block}px 0;">${escapeHtml(b.text)}</td></tr>`;
    case 'note':
      return `<tr><td class="jp-subtle" style="${sans}font-size:${T.size.small}px;line-height:1.5;color:${L.subtle};padding:0 0 ${T.space.block}px 0;">${escapeHtml(b.text)}</td></tr>`;
    case 'code': {
      // The box holds the six digits and nothing else, so a double tap or a drag selects exactly the code. The sentence
      // ("Your TPlan code is") sits on its own line right above the box; the plain-text part keeps it on one line with the code.
      const codeSpan = `<span style="-webkit-user-select:all;user-select:all;">${escapeHtml(b.code)}</span>`;
      const lead = b.label && b.showLabel
        ? `<tr><td class="jp-text" style="${sans}font-size:${T.size.body}px;line-height:1.55;color:${L.text};padding:0 0 8px 0;">${escapeHtml(b.label)}</td></tr>`
        : '';
      return (
        lead +
        `<tr><td style="padding:0 0 ${T.space.block}px 0;">` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td class="jp-code" align="center" style="${mono}font-size:${T.size.code}px;line-height:1.2;font-weight:700;letter-spacing:8px;color:${L.text};background-color:${L.codeBg};border:1px solid ${L.border};border-radius:${T.radius}px;padding:20px 12px;text-align:center;">${codeSpan}</td>` +
        `</tr></table></td></tr>`
      );
    }
    case 'button': {
      const href = escapeHtml(safeHref(b.href));
      return (
        `<tr><td style="padding:4px 0 ${T.space.block}px 0;">` +
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td class="jp-btn" bgcolor="${L.button}" style="background-color:${L.button};border:1px solid ${L.button};border-radius:${T.radius}px;mso-padding-alt:14px 28px;">` +
        `<a class="jp-btn-text" href="${href}" target="_blank" style="${sans}display:inline-block;font-size:${T.size.body}px;line-height:1.2;font-weight:600;color:${L.buttonText};text-decoration:none;padding:14px 28px;">${escapeHtml(b.label)}</a>` +
        `</td></tr></table></td></tr>`
      );
    }
    case 'link': {
      const href = escapeHtml(safeHref(b.href));
      return (
        `<tr><td class="jp-subtle" style="${sans}font-size:${T.size.small}px;line-height:1.5;color:${L.subtle};padding:0 0 ${T.space.block}px 0;">` +
        `${escapeHtml(b.label)}<br><a class="jp-link" href="${href}" target="_blank" style="${mono}color:${L.link};word-break:break-all;">${href}</a></td></tr>`
      );
    }
  }
}

export function renderHtml(p: EmailParts): string {
  const pre = escapeHtml(p.preheader);
  const filler = '&#8199;&#847;&zwnj;&nbsp;'.repeat(40);
  return [
    '<!DOCTYPE html>',
    `<html lang="${p.lang}" style="color-scheme:light dark;">`,
    '<head>',
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="X-UA-Compatible" content="IE=edge">',
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(p.title)}</title>`,
    `<style>${headStyle()}</style>`,
    '</head>',
    `<body class="jp-bg" style="margin:0;padding:0;background-color:${L.bg};-webkit-text-size-adjust:100%;">`,
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0;color:${L.bg};">${pre}${filler}</div>`,
    `<table role="presentation" class="jp-bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${L.bg}" style="background-color:${L.bg};"><tr>`,
    `<td class="jp-outer" align="center" style="padding:${T.space.outer}px 16px;">`,
    `<!--[if mso]><table role="presentation" width="${T.maxWidth}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${T.maxWidth}px;">`,
    `<tr><td class="jp-text" style="${sans}font-size:${T.size.wordmark}px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${L.text};padding:0 0 ${T.space.block}px 0;">${escapeHtml(T.brand)}</td></tr>`,
    `<tr><td class="jp-card jp-accent jp-pad" bgcolor="${L.card}" style="background-color:${L.card};border:1px solid ${L.border};border-top:4px solid ${L.accent};border-radius:${T.radius}px;padding:${T.space.card}px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`,
    p.blocks.map(block).join('\n'),
    '</table>',
    '</td></tr>',
    `<tr><td class="jp-subtle" style="${sans}font-size:${T.size.small}px;line-height:1.5;color:${L.subtle};padding:${T.space.block}px 0 0 0;">${escapeHtml(p.ignore)}<br>${escapeHtml(p.auto)}</td></tr>`,
    '</table>',
    '<!--[if mso]></td></tr></table><![endif]-->',
    '</td></tr></table>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** The plain-text alternative: same facts and links, the code alone on its line. */
export function renderText(p: EmailParts): string {
  const out: string[] = [`${T.brand}`, '', p.title, ''];
  for (const b of p.blocks) {
    switch (b.t) {
      case 'heading':
        break; // the title above already carries it
      case 'p':
      case 'note':
        out.push(b.text, '');
        break;
      case 'code':
        out.push(b.label ? `${b.label} ${b.code}` : b.code, '');
        break;
      case 'button':
        out.push(`${b.label}:`, safeHref(b.href), '');
        break;
      case 'link':
        break; // the button line already prints the URL
    }
  }
  out.push('--', p.ignore, p.auto, '');
  return out.join('\n');
}
