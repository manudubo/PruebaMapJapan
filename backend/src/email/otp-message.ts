import { renderHtml, renderText, TOKENS, type EmailLang, type EmailParts } from './layout';

/**
 * MAIL-02 / OTP-UX-01: the one-time-code e-mail (subject, plain text, HTML).
 *
 * OTP ergonomics (low-risk parts only; the research is in docs/design/OTP-ERGONOMICS.md):
 *  - every subject leads with the code ("123456 is your TPlan code"): one consistent format, and
 *    the code shows on a lock screen and in notification previews without opening the message.
 *    V4-06 reversed the earlier owner decision that kept the code out of the recovery and
 *    password-change subjects: the preheader (shown in the same inbox preview) already carried the
 *    code for every purpose, so the subject added no exposure that was not there, while the two
 *    formats were inconsistent (docs/design/ux-redesign-v4/V4-06-idp-email.md). The code stays
 *    alone on its own line in the text and HTML parts;
 *  - the code is alone on its own line in the text part and in a large monospace block of its
 *    own in the HTML part, with no spaces inside so one double tap selects it;
 *  - the preheader repeats the code and the expiry.
 * No remote images, links or tracking: the message carries nothing to click.
 */

export type OtpMessagePurpose = 'login' | 'email_verify' | 'recovery' | 'password_change';

export interface OtpMessage {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  /** Every purpose leads with the code ("<code> es tu código ..."). */
  subject: (code: string) => string;
  title: string;
  lead: string;
}

const COPY: Record<EmailLang, Record<OtpMessagePurpose, Copy>> = {
  en: {
    login: {
      subject: (c) => `${c} is your ${TOKENS.brand} code`,
      title: 'Your sign-in code',
      lead: `Use this code to sign in to ${TOKENS.brand}:`,
    },
    email_verify: {
      subject: (c) => `${c} is your ${TOKENS.brand} code to confirm your e-mail`,
      title: 'Confirm your e-mail address',
      lead: `Use this code to finish creating your ${TOKENS.brand} account:`,
    },
    recovery: {
      subject: (c) => `${c} is your ${TOKENS.brand} account recovery code`,
      title: 'Recover your account',
      lead: `Use this code to recover your ${TOKENS.brand} account:`,
    },
    password_change: {
      subject: (c) => `${c} is your ${TOKENS.brand} password change code`,
      title: 'Confirm your password change',
      lead: `Use this code to confirm the new password for your ${TOKENS.brand} account:`,
    },
  },
  es: {
    login: {
      subject: (c) => `${c} es tu código de ${TOKENS.brand}`,
      title: 'Tu código de acceso',
      lead: `Usá este código para entrar a ${TOKENS.brand}:`,
    },
    email_verify: {
      subject: (c) => `${c} es tu código de ${TOKENS.brand} para confirmar tu e-mail`,
      title: 'Confirmá tu dirección de e-mail',
      lead: `Usá este código para terminar de crear tu cuenta de ${TOKENS.brand}:`,
    },
    recovery: {
      subject: (c) => `${c} es tu código de recuperación de ${TOKENS.brand}`,
      title: 'Recuperá tu cuenta',
      lead: `Usá este código para recuperar tu cuenta de ${TOKENS.brand}:`,
    },
    password_change: {
      subject: (c) => `${c} es tu código para cambiar la contraseña de ${TOKENS.brand}`,
      title: 'Confirmá el cambio de contraseña',
      lead: `Usá este código para confirmar la nueva contraseña de tu cuenta de ${TOKENS.brand}:`,
    },
  },
};

const SHARED: Record<EmailLang, { expires: (m: number) => string; secret: string; ignore: string; auto: string; preheader: (c: string, m: number) => string }> = {
  en: {
    expires: (m) => `It expires in ${m} minutes and works once.`,
    secret: 'Never share it with anyone. We will never ask you for it.',
    ignore: 'If you did not ask for this code, you can ignore this e-mail: nothing happens unless the code is entered.',
    auto: 'Automated message, please do not reply.',
    preheader: (c, m) => `Your code is ${c}. It expires in ${m} minutes.`,
  },
  es: {
    expires: (m) => `Vence en ${m} minutos y sirve una sola vez.`,
    secret: 'No lo compartas con nadie. Nunca te lo vamos a pedir.',
    ignore: 'Si no pediste este código, ignorá este e-mail: no pasa nada si nadie ingresa el código.',
    auto: 'Mensaje automático, por favor no respondas.',
    preheader: (c, m) => `Tu código es ${c}. Vence en ${m} minutos.`,
  },
};

export function buildOtpMessage(
  purpose: OtpMessagePurpose,
  code: string,
  lang: EmailLang = 'es',
  expiresInMinutes = 10,
): OtpMessage {
  const copy = COPY[lang][purpose];
  const s = SHARED[lang];
  const subject = copy.subject(code);
  const parts: EmailParts = {
    lang,
    title: copy.title,
    preheader: s.preheader(code, expiresInMinutes),
    blocks: [
      { t: 'heading', text: copy.title },
      { t: 'p', text: copy.lead },
      { t: 'code', code },
      { t: 'p', text: `${s.expires(expiresInMinutes)} ${s.secret}` },
    ],
    ignore: s.ignore,
    auto: s.auto,
  };
  return { subject, text: renderText(parts), html: renderHtml(parts) };
}
