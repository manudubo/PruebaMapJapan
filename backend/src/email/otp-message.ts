import { renderHtml, renderText, TOKENS, type EmailLang, type EmailParts } from './layout';

/**
 * MAIL-02 / OTP-UX-01: the one-time-code e-mail (subject, plain text, HTML).
 *
 * OTP ergonomics (the research is in docs/design/OTP-ERGONOMICS.md):
 *  - NO CODE in the subject or the preheader, for any purpose (owner rule, kept in V4-06): both show on
 *    lock screens and in notification previews. One code-free format per purpose and language
 *    ("Your TPlan verification code" / "Tu código de verificación de TPlan");
 *  - the code is written once, in the body, as the sentence "Your TPlan code is 123456" /
 *    "Tu código de TPlan es 123456" in BOTH parts (the plain-text part is first class), the six
 *    digits one contiguous token with no space or dash, large and selectable in the HTML part. That
 *    is the shape Gmail's "Copy code" and Apple Mail's code AutoFill are believed to look for; both are
 *    heuristic and undocumented (OTP-ERGONOMICS.md, "Detection");
 *  - no other number of six digits in the mail, no images.
 * No remote images, links or tracking: the message carries nothing to click.
 */

export type OtpMessagePurpose = 'login' | 'email_verify' | 'recovery' | 'password_change';

export interface OtpMessage {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  /** Code-free, one pattern for every purpose. */
  subject: string;
  title: string;
  lead: string;
}

const COPY: Record<EmailLang, Record<OtpMessagePurpose, Copy>> = {
  en: {
    login: {
      subject: `Your ${TOKENS.brand} sign-in code`,
      title: 'Your sign-in code',
      lead: `Use this code to sign in to ${TOKENS.brand}:`,
    },
    email_verify: {
      subject: `Your ${TOKENS.brand} verification code`,
      title: 'Confirm your e-mail address',
      lead: `Use this code to finish creating your ${TOKENS.brand} account:`,
    },
    recovery: {
      subject: `Your ${TOKENS.brand} recovery code`,
      title: 'Recover your account',
      lead: `Use this code to recover your ${TOKENS.brand} account:`,
    },
    password_change: {
      subject: `Your ${TOKENS.brand} password change code`,
      title: 'Confirm your password change',
      lead: `Use this code to confirm the new password for your ${TOKENS.brand} account:`,
    },
  },
  es: {
    login: {
      subject: `Tu código de acceso de ${TOKENS.brand}`,
      title: 'Tu código de acceso',
      lead: `Usá este código para entrar a ${TOKENS.brand}:`,
    },
    email_verify: {
      subject: `Tu código de verificación de ${TOKENS.brand}`,
      title: 'Confirmá tu dirección de e-mail',
      lead: `Usá este código para terminar de crear tu cuenta de ${TOKENS.brand}:`,
    },
    recovery: {
      subject: `Tu código de recuperación de ${TOKENS.brand}`,
      title: 'Recuperá tu cuenta',
      lead: `Usá este código para recuperar tu cuenta de ${TOKENS.brand}:`,
    },
    password_change: {
      subject: `Tu código de cambio de contraseña de ${TOKENS.brand}`,
      title: 'Confirmá el cambio de contraseña',
      lead: `Usá este código para confirmar la nueva contraseña de tu cuenta de ${TOKENS.brand}:`,
    },
  },
};

const SHARED: Record<EmailLang, { expires: (m: number) => string; secret: string; ignore: string; auto: string; preheader: (m: number) => string; codeLine: string }> = {
  en: {
    expires: (m) => `It expires in ${m} minutes and works once.`,
    secret: 'Never share it with anyone. We will never ask you for it.',
    ignore: 'If you did not ask for this code, you can ignore this e-mail: nothing happens unless the code is entered.',
    auto: 'Automated message, please do not reply.',
    preheader: (m) => `Open this message to see your code. It expires in ${m} minutes.`,
    codeLine: `Your ${TOKENS.brand} code is`,
  },
  es: {
    expires: (m) => `Vence en ${m} minutos y sirve una sola vez.`,
    secret: 'No lo compartas con nadie. Nunca te lo vamos a pedir.',
    ignore: 'Si no pediste este código, ignorá este e-mail: no pasa nada si nadie ingresa el código.',
    auto: 'Mensaje automático, por favor no respondas.',
    preheader: (m) => `Abrí este mensaje para ver tu código. Vence en ${m} minutos.`,
    codeLine: `Tu código de ${TOKENS.brand} es`,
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
  const subject = copy.subject;
  const parts: EmailParts = {
    lang,
    title: copy.title,
    preheader: s.preheader(expiresInMinutes),
    blocks: [
      { t: 'heading', text: copy.title },
      { t: 'p', text: copy.lead },
      { t: 'code', code, label: s.codeLine },
      { t: 'p', text: `${s.expires(expiresInMinutes)} ${s.secret}` },
    ],
    ignore: s.ignore,
    auto: s.auto,
  };
  return { subject, text: renderText(parts), html: renderHtml(parts) };
}
