import { renderHtml, renderText, TOKENS, type EmailBlock, type EmailLang, type EmailParts } from './layout';
import { normaliseIp } from '../middleware/client-ip';

/**
 * PWD-NOTIFY-01: the "your password was changed" security notice (subject, plain text, HTML).
 *
 * Sent after a SUCCESSFUL password change (POST /api/auth/password-change/confirm) or recovery
 * (POST /api/auth/recovery/confirm), to the account's own address, built with the same layout as
 * the one-time-code e-mail. Contents: what happened, when (UTC, in a machine and a human form),
 * where from (only when cheaply and safely known), whether the other sessions were ended, and what
 * to do if it was not the owner (recover the account, with a link to the app's recover page).
 *
 * Contains no secret and nothing to enter: no code, no password, no token, and no link that signs
 * anyone in or changes anything. The subject carries no data (it may show on a lock screen).
 * Nothing here is stored: the IP and device description exist only in the message.
 */

export type PasswordNoticeKind = 'change' | 'recovery';

/** How the other sessions of the account fared (only a signed-in change can say). */
export type SessionsOutcome = 'ended' | 'unknown' | 'not_applicable';

export interface PasswordNoticeInput {
  kind: PasswordNoticeKind;
  lang?: EmailLang;
  /** The moment of the change. */
  at: Date;
  /** Masked network (see maskIp) or null/undefined when unknown or not trustworthy. */
  network?: string | null;
  /** Coarse browser/OS description (see describeDevice) or null/undefined. */
  device?: string | null;
  sessions?: SessionsOutcome;
  /** Absolute http(s) URL of the app's recover page; no button when absent. */
  recoverUrl?: string | null;
}

export interface PasswordNoticeMessage {
  subject: string;
  text: string;
  html: string;
}

// ---------------------------------------------------------------------------
// Facts: time, network, device
// ---------------------------------------------------------------------------

/** "2026-10-15T14:03:12Z": no milliseconds, always UTC. */
export function isoUtc(at: Date): string {
  return at.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** "15 de octubre de 2026, 14:03 UTC" / "15 October 2026, 14:03 UTC": fixed shape in both languages. */
export function humanUtc(at: Date, lang: EmailLang): string {
  const month = new Intl.DateTimeFormat(lang === 'es' ? 'es-AR' : 'en-GB', { timeZone: 'UTC', month: 'long' }).format(at);
  const hh = String(at.getUTCHours()).padStart(2, '0');
  const mm = String(at.getUTCMinutes()).padStart(2, '0');
  const day = at.getUTCDate();
  const year = at.getUTCFullYear();
  return lang === 'es' ? `${day} de ${month} de ${year}, ${hh}:${mm} UTC` : `${day} ${month} ${year}, ${hh}:${mm} UTC`;
}

const PRIVATE_V4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/**
 * A coarse, non-identifying form of a client address, or null when there is nothing worth showing:
 * IPv4 keeps the first two numbers ("203.0.x.x"), IPv6 the first two groups ("2001:db8:x:x:x:x:x:x").
 * Loopback, private, link-local and unparsable addresses give null: behind an unconfigured proxy
 * they are the proxy's address, which would only mislead.
 */
export function maskIp(raw: string | null | undefined): string | null {
  const ip = normaliseIp(raw);
  if (!ip) return null;
  if (!ip.includes(':')) {
    if (PRIVATE_V4.test(ip)) return null;
    const [a, b] = ip.split('.');
    return `${a}.${b}.x.x`;
  }
  if (ip === '::' || ip === '::1' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip)) return null;
  const head = ip.split('::')[0]!.split(':').filter(Boolean).slice(0, 2);
  return head.length === 0 ? null : [...head, ...Array<string>(8 - head.length).fill('x')].join(':');
}

/**
 * "Firefox on Linux" from a User-Agent, or null. Only fixed product names are ever returned, never
 * the header itself (it is client-controlled and can carry anything). iOS/Android are checked
 * before macOS/Linux because their user agents contain those words too.
 */
export function describeDevice(userAgent: string | null | undefined): string | null {
  const ua = (userAgent ?? '').slice(0, 400);
  if (ua === '') return null;
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua) && /Version\//.test(ua)
            ? 'Safari'
            : null;
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux|X11/.test(ua)
              ? 'Linux'
              : null;
  if (browser && os) return `${browser} (${os})`;
  return browser ?? os;
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

interface Copy {
  subject: Record<PasswordNoticeKind, string>;
  title: Record<PasswordNoticeKind, string>;
  lead: Record<PasswordNoticeKind, string>;
  when: (human: string, iso: string) => string;
  from: (network: string | null, device: string | null) => string;
  fromNote: string;
  fromNoteDeviceOnly: string;
  sessions: Record<Exclude<SessionsOutcome, 'not_applicable'>, string>;
  notYou: string;
  steps: string[];
  buttonLabel: string;
  linkLabel: string;
  noLinkStep: string;
  advice: string;
  preheader: Record<PasswordNoticeKind, string>;
  ignore: string;
  auto: string;
}

const COPY: Record<EmailLang, Copy> = {
  en: {
    subject: {
      change: `Your ${TOKENS.brand} password was changed`,
      recovery: `Your ${TOKENS.brand} password was reset`,
    },
    title: { change: 'Your password was changed', recovery: 'Your password was reset' },
    lead: {
      change: `The password of your ${TOKENS.brand} account was just changed, after the change was confirmed with a code sent to this address.`,
      recovery: `The password of your ${TOKENS.brand} account was just reset with the account recovery code sent to this address.`,
    },
    when: (human, iso) => `When: ${human} (${iso}).`,
    from: (network, device) =>
      `Approximate origin: ${[network ? `network ${network}` : null, device].filter(Boolean).join(', ')}.`,
    fromNote:
      'The network is the address our server received the request from, read through the proxy chain the operator configured, and shortened so it cannot identify a connection. The device is what the browser reported. Both are approximate and appear only in this e-mail: we do not store them.',
    fromNoteDeviceOnly: 'The device is what the browser reported. It is approximate and appears only in this e-mail: we do not store it.',
    sessions: {
      ended: 'All your other sessions were signed out; only the device that made the change stays signed in.',
      unknown:
        'We could not confirm that your other sessions were signed out. If you do not recognise this change, recover the account (below): that signs everything out.',
    },
    notYou: 'If this was not you, act now:',
    steps: [
      'Recover your account to set a password only you know. It asks for a code that we send to this address.',
      'Check that nobody else can read this mailbox: change its password and turn on its two-step verification.',
    ],
    buttonLabel: 'Recover my account',
    linkLabel: 'Or open this page:',
    noLinkStep: 'Open the app and use "Recover my account" on the sign-in page.',
    advice: 'We never ask for your password or for a code by e-mail, chat or phone.',
    preheader: {
      change: 'The password of your account was changed. Not you? Recover your account.',
      recovery: 'The password of your account was reset. Not you? Recover your account.',
    },
    ignore: 'If this was you, you do not need to do anything.',
    auto: 'Automated message, please do not reply.',
  },
  es: {
    subject: {
      change: `Cambió la contraseña de tu cuenta de ${TOKENS.brand}`,
      recovery: `Se restableció la contraseña de tu cuenta de ${TOKENS.brand}`,
    },
    title: { change: 'Se cambió tu contraseña', recovery: 'Se restableció tu contraseña' },
    lead: {
      change: `Acaba de cambiar la contraseña de tu cuenta de ${TOKENS.brand}, después de confirmar el cambio con un código enviado a esta dirección.`,
      recovery: `Acaba de restablecerse la contraseña de tu cuenta de ${TOKENS.brand} con el código de recuperación enviado a esta dirección.`,
    },
    when: (human, iso) => `Cuándo: ${human} (${iso}).`,
    from: (network, device) =>
      `Origen aproximado: ${[network ? `red ${network}` : null, device].filter(Boolean).join(', ')}.`,
    fromNote:
      'La red es la dirección desde la que nuestro servidor recibió el pedido, leída a través de la cadena de proxies que configuró el operador y acortada para que no identifique una conexión. El dispositivo es lo que informó el navegador. Ambos son aproximados y aparecen solo en este e-mail: no los guardamos.',
    fromNoteDeviceOnly: 'El dispositivo es lo que informó el navegador. Es aproximado y aparece solo en este e-mail: no lo guardamos.',
    sessions: {
      ended: 'Se cerraron todas tus otras sesiones; solo sigue abierta la del dispositivo que hizo el cambio.',
      unknown:
        'No pudimos confirmar que se cerraran tus otras sesiones. Si no reconocés este cambio, recuperá la cuenta (abajo): eso cierra todas.',
    },
    notYou: 'Si no fuiste vos, actuá ahora:',
    steps: [
      'Recuperá tu cuenta para fijar una contraseña que solo vos conozcas. Te pide un código que enviamos a esta dirección.',
      'Verificá que nadie más pueda leer esta casilla: cambiale la contraseña y activá su verificación en dos pasos.',
    ],
    buttonLabel: 'Recuperar mi cuenta',
    linkLabel: 'O abrí esta página:',
    noLinkStep: 'Abrí la app y usá "Recuperar mi cuenta" en la pantalla de ingreso.',
    advice: 'Nunca te pedimos la contraseña ni un código por e-mail, chat o teléfono.',
    preheader: {
      change: 'Se cambió la contraseña de tu cuenta. ¿No fuiste vos? Recuperá tu cuenta.',
      recovery: 'Se restableció la contraseña de tu cuenta. ¿No fuiste vos? Recuperá tu cuenta.',
    },
    ignore: 'Si fuiste vos, no tenés que hacer nada.',
    auto: 'Mensaje automático, por favor no respondas.',
  },
};

export function buildPasswordChangedMessage(input: PasswordNoticeInput): PasswordNoticeMessage {
  const lang = input.lang ?? 'es';
  const c = COPY[lang];
  const kind = input.kind;
  const blocks: EmailBlock[] = [
    { t: 'heading', text: c.title[kind] },
    { t: 'p', text: c.lead[kind] },
    { t: 'p', text: c.when(humanUtc(input.at, lang), isoUtc(input.at)) },
  ];
  const network = input.network ?? null;
  const device = input.device ?? null;
  if (network || device) {
    blocks.push({ t: 'p', text: c.from(network, device) }, { t: 'note', text: network ? c.fromNote : c.fromNoteDeviceOnly });
  }
  if (input.sessions === 'ended' || input.sessions === 'unknown') {
    blocks.push({ t: 'p', text: c.sessions[input.sessions] });
  }
  blocks.push({ t: 'p', text: c.notYou });
  const recoverUrl = input.recoverUrl ?? null;
  blocks.push({ t: 'p', text: `1. ${c.steps[0]}` });
  if (recoverUrl) {
    blocks.push({ t: 'button', label: c.buttonLabel, href: recoverUrl }, { t: 'link', label: c.linkLabel, href: recoverUrl });
  } else {
    blocks.push({ t: 'note', text: c.noLinkStep });
  }
  blocks.push({ t: 'p', text: `2. ${c.steps[1]}` }, { t: 'note', text: c.advice });

  const parts: EmailParts = {
    lang,
    title: c.title[kind],
    preheader: c.preheader[kind],
    blocks,
    ignore: c.ignore,
    auto: c.auto,
  };
  return { subject: c.subject[kind], text: renderText(parts), html: renderHtml(parts) };
}

// ---------------------------------------------------------------------------
// ID-D05: the "a passkey was removed" notice
//
// Keycloak mails a REMOVE_CREDENTIAL notice only when the credential is removed through the account flow it
// controls (the `delete_credential` action). The profile page now deletes through the backend (admin API), which
// Keycloak does not announce as a user event, so the backend sends this notice itself after a successful delete.
// If Keycloak also sends one, the owner gets two; a missing one is the failure that matters (a stolen session
// removing the passkeys), so a duplicate is accepted. Same layout, same rules as the password notice: no secret,
// no credential id or label, no link that changes anything.
// ---------------------------------------------------------------------------

export interface PasskeyRemovedInput {
  lang?: EmailLang;
  /** The moment of the removal. */
  at: Date;
  network?: string | null;
  device?: string | null;
  /** Absolute http(s) URL of the app's recover page; no button when absent. */
  recoverUrl?: string | null;
  /** Passkeys still on the account, for the one line that says what is left. */
  remaining?: number | null;
}

const PASSKEY_COPY: Record<EmailLang, {
  subject: string; title: string; lead: string; left: (n: number) => string; preheader: string;
  steps: string[]; noLinkStep: string; buttonLabel: string; linkLabel: string; notYou: string; advice: string; ignore: string; auto: string;
}> = {
  en: {
    subject: `A passkey was removed from your ${TOKENS.brand} account`,
    title: 'A passkey was removed',
    lead: `A passkey was just removed from your ${TOKENS.brand} account, from the profile page, after a fresh sign-in.`,
    left: (n) => (n === 0 ? 'No passkeys are left on the account.' : n === 1 ? '1 passkey is left on the account.' : `${n} passkeys are left on the account.`),
    preheader: 'A passkey was removed from your account. Not you? Recover your account.',
    notYou: 'If this was not you, act now:',
    steps: [
      'Recover your account to set a password only you know and to sign out every session. It asks for a code that we send to this address.',
      'Check that nobody else can read this mailbox: change its password and turn on its two-step verification.',
    ],
    noLinkStep: 'Open the app and use "Recover my account" on the sign-in page.',
    buttonLabel: 'Recover my account',
    linkLabel: 'Or open this page:',
    advice: 'We never ask for your password or for a code by e-mail, chat or phone.',
    ignore: 'If this was you, you do not need to do anything.',
    auto: 'Automated message, please do not reply.',
  },
  es: {
    subject: `Se quitó una passkey de tu cuenta de ${TOKENS.brand}`,
    title: 'Se quitó una passkey',
    lead: `Acaban de quitar una passkey de tu cuenta de ${TOKENS.brand}, desde la página de perfil, después de un inicio de sesión reciente.`,
    left: (n) => (n === 0 ? 'No quedan passkeys en la cuenta.' : n === 1 ? 'Queda 1 passkey en la cuenta.' : `Quedan ${n} passkeys en la cuenta.`),
    preheader: 'Se quitó una passkey de tu cuenta. ¿No fuiste vos? Recuperá tu cuenta.',
    notYou: 'Si no fuiste vos, actuá ahora:',
    steps: [
      'Recuperá tu cuenta para fijar una contraseña que solo vos conozcas y cerrar todas las sesiones. Te pide un código que enviamos a esta dirección.',
      'Verificá que nadie más pueda leer esta casilla: cambiale la contraseña y activá su verificación en dos pasos.',
    ],
    noLinkStep: 'Abrí la app y usá "Recuperar mi cuenta" en la pantalla de ingreso.',
    buttonLabel: 'Recuperar mi cuenta',
    linkLabel: 'O abrí esta página:',
    advice: 'Nunca te pedimos la contraseña ni un código por e-mail, chat o teléfono.',
    ignore: 'Si fuiste vos, no tenés que hacer nada.',
    auto: 'Mensaje automático, por favor no respondas.',
  },
};

export function buildPasskeyRemovedMessage(input: PasskeyRemovedInput): PasswordNoticeMessage {
  const lang = input.lang ?? 'es';
  const c = PASSKEY_COPY[lang];
  const blocks: EmailBlock[] = [
    { t: 'heading', text: c.title },
    { t: 'p', text: c.lead },
    { t: 'p', text: lang === 'es' ? `Cuándo: ${humanUtc(input.at, lang)} (${isoUtc(input.at)}).` : `When: ${humanUtc(input.at, lang)} (${isoUtc(input.at)}).` },
  ];
  const network = input.network ?? null;
  const device = input.device ?? null;
  if (network || device) {
    const parts = [network ? (lang === 'es' ? `red ${network}` : `network ${network}`) : null, device].filter(Boolean).join(', ');
    blocks.push({ t: 'p', text: lang === 'es' ? `Origen aproximado: ${parts}.` : `Approximate origin: ${parts}.` });
  }
  if (typeof input.remaining === 'number' && input.remaining >= 0) blocks.push({ t: 'p', text: c.left(input.remaining) });
  blocks.push({ t: 'p', text: c.notYou });
  const recoverUrl = input.recoverUrl ?? null;
  blocks.push({ t: 'p', text: `1. ${c.steps[0]}` });
  if (recoverUrl) blocks.push({ t: 'button', label: c.buttonLabel, href: recoverUrl }, { t: 'link', label: c.linkLabel, href: recoverUrl });
  else blocks.push({ t: 'note', text: c.noLinkStep });
  blocks.push({ t: 'p', text: `2. ${c.steps[1]}` }, { t: 'note', text: c.advice });
  const parts: EmailParts = { lang, title: c.title, preheader: c.preheader, blocks, ignore: c.ignore, auto: c.auto };
  return { subject: c.subject, text: renderText(parts), html: renderHtml(parts) };
}
