import { renderHtml, renderText, TOKENS, type EmailBlock, type EmailLang, type EmailParts } from './layout';

/**
 * COLLAB-02: the two optional e-mails about collaborator invitations (docs/design/COLLABORATION.md section 13.5).
 *
 *   invited   to a verified account, when somebody invites it to a trip (or sends an expired invitation again)
 *   accepted  to the trip's owner, when the invitation is accepted
 *
 * Same layout and tokens as every other mail (layout.ts, config/email-theme.json: radius 0, no images, no remote
 * content). The only link goes to the app's dashboard; nothing in the message grants anything, and accepting happens
 * signed in. The subject carries no name (it may show on a lock screen). The person's and the trip's names are user
 * text: stripped of control characters, shortened to 60 characters and escaped by the layout. The last line says how
 * to stop these mails.
 */

export type CollabNoticeKind = 'invited' | 'accepted';

export interface CollabNoticeInput {
  kind: CollabNoticeKind;
  lang?: EmailLang;
  /** `invited`: who invited. `accepted`: who joined. A display name, never an address. */
  person: string;
  trip: string;
  role: 'viewer' | 'editor';
  /** Absolute http(s) URL of the dashboard; no button when absent. */
  dashboardUrl?: string | null;
}

export interface CollabNoticeMessage {
  subject: string;
  text: string;
  html: string;
}

/** A display name or trip name as it may appear in a mail: one line, no control characters, at most 60 characters. */
// C0 and C1 controls, line and paragraph separators, and the bidi override/isolate marks.
const CONTROL_CHARS = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]', 'g');

export function mailSafeName(raw: string, fallback: string): string {
  const clean = raw.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
  if (clean === '') return fallback;
  return clean.length > 60 ? `${clean.slice(0, 59)}…` : clean;
}

interface Copy {
  subject: Record<CollabNoticeKind, string>;
  title: Record<CollabNoticeKind, string>;
  lead: (kind: CollabNoticeKind, person: string, trip: string) => string;
  role: Record<'viewer' | 'editor', string>;
  how: Record<CollabNoticeKind, string>;
  button: Record<CollabNoticeKind, string>;
  linkLabel: string;
  noLink: string;
  stop: Record<CollabNoticeKind, string>;
  preheader: Record<CollabNoticeKind, string>;
  ignore: Record<CollabNoticeKind, string>;
  auto: string;
  anon: string;
  untitled: string;
}

const COPY: Record<EmailLang, Copy> = {
  en: {
    subject: {
      invited: `You have a trip invitation on ${TOKENS.brand}`,
      accepted: `An invitation to your trip was accepted on ${TOKENS.brand}`,
    },
    title: { invited: 'You were invited to a trip', accepted: 'Your invitation was accepted' },
    lead: (kind, person, trip) =>
      kind === 'invited' ? `${person} invited you to the trip “${trip}”.` : `${person} accepted your invitation to the trip “${trip}”.`,
    role: { viewer: 'They offered you the viewer role: you can look at the whole trip but not change it.', editor: 'They offered you the editor role: you can change its destinations, days, places and hotels.' },
    how: {
      invited: 'Nothing happens until you answer. Sign in and accept or decline the invitation in “Shared with me” on your dashboard. Anything you can see on a trip, you can copy.',
      accepted: 'They can now see the trip with the role you gave them. You can change or remove it from the people panel of the trip.',
    },
    button: { invited: 'Open my dashboard', accepted: 'Open my dashboard' },
    linkLabel: 'Or open this page:',
    noLink: 'Open the app and go to your dashboard.',
    stop: {
      invited: 'To stop these e-mails, or to stop being invited at all, open “Invitation settings” under “Shared with me” on your dashboard.',
      accepted: 'To stop these e-mails, open “Invitation settings” under “Shared with me” on your dashboard.',
    },
    preheader: { invited: 'You were invited to a trip. Sign in to answer.', accepted: 'Someone accepted your invitation to a trip.' },
    ignore: { invited: 'If you do not know this person, decline the invitation and block them from the dashboard. This e-mail does not sign you in or share anything by itself.', accepted: 'You are getting this because you invited someone to a trip.' },
    auto: 'Automated message, please do not reply.',
    anon: 'Someone',
    untitled: 'Untitled trip',
  },
  es: {
    subject: {
      invited: `Tenés una invitación a un viaje en ${TOKENS.brand}`,
      accepted: `Aceptaron una invitación a tu viaje en ${TOKENS.brand}`,
    },
    title: { invited: 'Te invitaron a un viaje', accepted: 'Aceptaron tu invitación' },
    lead: (kind, person, trip) =>
      kind === 'invited' ? `${person} te invitó al viaje “${trip}”.` : `${person} aceptó tu invitación al viaje “${trip}”.`,
    role: { viewer: 'Te ofreció el rol de lectura: podés mirar todo el viaje, pero no cambiarlo.', editor: 'Te ofreció el rol de edición: podés cambiar sus destinos, días, lugares y hoteles.' },
    how: {
      invited: 'No pasa nada hasta que respondas. Iniciá sesión y aceptá o rechazá la invitación en “Compartidos conmigo” de tu panel. Todo lo que puedas ver de un viaje, lo podés copiar.',
      accepted: 'Ahora puede ver el viaje con el rol que le diste. Podés cambiarlo o quitarlo desde el panel de personas del viaje.',
    },
    button: { invited: 'Abrir mi panel', accepted: 'Abrir mi panel' },
    linkLabel: 'O abrí esta página:',
    noLink: 'Abrí la app y andá a tu panel.',
    stop: {
      invited: 'Para dejar de recibir estos e-mails, o para que no te inviten más, abrí “Ajustes de invitaciones” en “Compartidos conmigo” de tu panel.',
      accepted: 'Para dejar de recibir estos e-mails, abrí “Ajustes de invitaciones” en “Compartidos conmigo” de tu panel.',
    },
    preheader: { invited: 'Te invitaron a un viaje. Iniciá sesión para responder.', accepted: 'Alguien aceptó tu invitación a un viaje.' },
    ignore: { invited: 'Si no conocés a esta persona, rechazá la invitación y bloqueala desde el panel. Este e-mail no inicia tu sesión ni comparte nada por sí solo.', accepted: 'Recibís esto porque invitaste a alguien a un viaje.' },
    auto: 'Mensaje automático, por favor no respondas.',
    anon: 'Alguien',
    untitled: 'Viaje sin título',
  },
};

export function buildCollabMessage(input: CollabNoticeInput): CollabNoticeMessage {
  const lang = input.lang ?? 'es';
  const c = COPY[lang];
  const kind = input.kind;
  const person = mailSafeName(input.person, c.anon);
  const trip = mailSafeName(input.trip, c.untitled);
  const blocks: EmailBlock[] = [
    { t: 'heading', text: c.title[kind] },
    { t: 'p', text: c.lead(kind, person, trip) },
  ];
  if (kind === 'invited') blocks.push({ t: 'p', text: c.role[input.role] });
  blocks.push({ t: 'p', text: c.how[kind] });
  const url = input.dashboardUrl ?? null;
  if (url) blocks.push({ t: 'button', label: c.button[kind], href: url }, { t: 'link', label: c.linkLabel, href: url });
  else blocks.push({ t: 'note', text: c.noLink });
  blocks.push({ t: 'note', text: c.stop[kind] });

  const parts: EmailParts = {
    lang,
    title: c.title[kind],
    preheader: c.preheader[kind],
    blocks,
    ignore: c.ignore[kind],
    auto: c.auto,
  };
  return { subject: c.subject[kind], text: renderText(parts), html: renderHtml(parts) };
}
