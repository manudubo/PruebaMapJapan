import { renderHtml, renderText, TOKENS, type EmailLang, type EmailParts } from './layout';

/**
 * MAIL-02 / OTP-UX-01: the one-time-code e-mail (subject, plain text, HTML).
 *
 * OTP ergonomics (the research is in docs/design/OTP-ERGONOMICS.md, section 11 has the evidence):
 *  - Gmail offers a "Copy code" card for some senders. A real example (Stripe) has: the code leading the subject
 *    ("116-223 is your Stripe Express code ..."), the code alone on its own line in the text part and alone in its own
 *    element in the HTML part, a short lead line, and a verified sender. So: every subject leads with the code
 *    ("123456 is your TPlan code"); the code sits alone in its box and on its own line, no words with it;
 *  - the preheader does not repeat the code (the subject already shows it); no other 6-digit number in the mail, no images;
 *  - exposure note: the subject shows on lock screens. The code lives 10 minutes, works once and only helps with an
 *    account the person is signing in to; that is the trade every major sender makes for the one-tap copy.
 * No remote images, links or tracking: the message carries nothing to click.
 */

export type OtpMessagePurpose = 'login' | 'email_verify' | 'recovery' | 'password_change';

export interface OtpMessage {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  /** Leads with the code ("123456 is your TPlan code"): the shape Gmail's "Copy code" card recognises, as in Stripe's mail. */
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

const SHARED: Record<EmailLang, { expires: (m: number) => string; secret: string; ignore: string; auto: string; preheader: (m: number) => string }> = {
  en: {
    expires: (m) => `It expires in ${m} minutes and works once.`,
    secret: 'Never share it with anyone. We will never ask you for it.',
    ignore: 'If you did not ask for this code, you can ignore this e-mail: nothing happens unless the code is entered.',
    auto: 'Automated message, please do not reply.',
    preheader: (m) => `It expires in ${m} minutes. If you did not ask for it, ignore this message.`,
  },
  es: {
    expires: (m) => `Vence en ${m} minutos y sirve una sola vez.`,
    secret: 'No lo compartas con nadie. Nunca te lo vamos a pedir.',
    ignore: 'Si no pediste este código, ignorá este e-mail: no pasa nada si nadie ingresa el código.',
    auto: 'Mensaje automático, por favor no respondas.',
    preheader: (m) => `Vence en ${m} minutos. Si no lo pediste, ignorá este mensaje.`,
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
    preheader: s.preheader(expiresInMinutes),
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
