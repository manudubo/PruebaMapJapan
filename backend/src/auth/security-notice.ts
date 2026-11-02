import type { Context } from 'hono';
import type { ContextVariables, Env } from '../types';
import { appBasePath } from '../config/deploy-defaults';
import { resolveEnvironment } from '../config/environment';
import { allowedOrigins } from '../middleware/cors';
import { clientIp, clientIpConfig } from '../middleware/client-ip';
import { pickEmailLang } from '../email/layout';
import {
  buildPasskeyRemovedMessage,
  buildPasswordChangedMessage,
  describeDevice,
  maskIp,
  type PasswordNoticeKind,
  type SessionsOutcome,
} from '../email/security-notice';
import { isSafeAddress } from '../email/smtp';
import { deliverEmail, resolveEmailConfig } from './otp-email';
import { log } from '../observability/logger';

/**
 * PWD-NOTIFY-01: tell the owner of an account that its password was just changed.
 *
 * Called ONLY after the new password is set (Keycloak answered 2xx) and the one-time code is spent:
 *   - POST /api/auth/password-change/confirm   kind 'change'
 *   - POST /api/auth/recovery/confirm          kind 'recovery'
 *
 * Contract:
 *  - NEVER blocks or fails the request: the mail is sent in the background (waitUntil on Workers,
 *    a floating promise on Node) after the response is decided, and every error, including a bad
 *    mail configuration, is caught and logged. The caller does not even await it.
 *  - Goes to the account's own address only (the token's for a change, the stored one for a
 *    recovery), through the same transport and sender as the one-time codes.
 *  - Cannot be used to spam an address. It is sent once per successful confirm, and a confirm needs a
 *    code that (a) was mailed to that very address by the OTP flow, which allows one pending code
 *    and at most 5 per hour per account (otp_issue(), SEC-07), and (b) is claimed atomically
 *    (`used_at IS NULL`), so N parallel confirms with the right code produce one change and one
 *    notice. A guess at the code never triggers it. Net: notices <= codes already mailed to the same
 *    address, so the OTP limits ARE the notice limits. Nothing is retried, so a failing transport
 *    cannot multiply it either.
 *  - Stores nothing new: the IP is derived from the request, masked and used only in the message.
 *
 * Audit trail (structured, never an address, code, password or token):
 *   password_change.notice_sent / .notice_failed       (kind 'change')
 *   recovery.notice_sent / .notice_failed              (kind 'recovery')
 */

type NoticeContext = Context<{ Bindings: Env; Variables: ContextVariables }>;

const background = new Set<Promise<void>>();

/** Test hook: resolves when every in-flight notice has been delivered or has failed. */
export async function __settleSecurityNoticesForTests(): Promise<void> {
  while (background.size > 0) await Promise.allSettled([...background]);
}

/**
 * The app's recover page ("recover.html" under the app's base path) on the first allowed browser
 * origin (ALLOWED_ORIGINS, else the Pages origin). Null when no origin is configured or the first
 * one is a development origin in production: the mail then names the page instead of linking it.
 */
export function recoverPageUrl(env: Pick<Env, 'ENVIRONMENT' | 'ALLOWED_ORIGINS' | 'APP_BASE_PATH'>): string | null {
  const origin = allowedOrigins(resolveEnvironment(env.ENVIRONMENT), env.ALLOWED_ORIGINS)[0];
  if (!origin) return null;
  return `${origin}${appBasePath(env)}recover.html`;
}

/**
 * Approximate network of the caller: the address the server saw (client-ip.ts: the TCP peer, or the
 * entry TRUSTED_PROXY_HOPS from the right of the forwarding header), masked. Only when the operator
 * declared a proxy chain: with none, behind a proxy, the "peer" is the proxy itself, which is not
 * the user's network and must not be presented as it.
 */
function approximateNetwork(c: NoticeContext): string | null {
  if (clientIpConfig(c.env).hops === 0) return null;
  return maskIp(clientIp(c));
}

export interface PasswordNoticeArgs {
  kind: PasswordNoticeKind;
  /** users.id, for the audit log. */
  userId: number;
  /** The account's own address. */
  email: string;
  /** changeKeycloakPasswordById's outcome; leave out for a recovery (it does not end sessions). */
  sessions?: { otherSessionsAllEnded: boolean } | undefined;
}

export function notifyPasswordChanged(c: NoticeContext, args: PasswordNoticeArgs): void {
  // Everything that depends on the request is read now: it is gone once the response is sent.
  const env = c.env;
  const requestId = c.get('requestId');
  const event = args.kind === 'change' ? 'password_change' : 'recovery';
  let network: string | null = null;
  let device: string | null = null;
  let lang: ReturnType<typeof pickEmailLang> = 'es';
  try {
    network = approximateNetwork(c);
    device = describeDevice(c.req.header('user-agent'));
    lang = pickEmailLang(c.req.header('accept-language'));
  } catch (err) {
    log.warn(`${event}.notice_context_failed`, { request_id: requestId, user_id: args.userId, error: err });
  }
  const sessions: SessionsOutcome = args.sessions === undefined ? 'not_applicable' : args.sessions.otherSessionsAllEnded ? 'ended' : 'unknown';
  const at = new Date();

  const task = (async () => {
    try {
      if (!isSafeAddress(args.email)) throw new Error('refusing to send notice: recipient is not a plain email address');
      const { subject, text, html } = buildPasswordChangedMessage({
        kind: args.kind,
        lang,
        at,
        network,
        device,
        sessions,
        recoverUrl: recoverPageUrl(env),
      });
      await deliverEmail(resolveEmailConfig(env), args.email, subject, text, html);
      log.info(`${event}.notice_sent`, { request_id: requestId, user_id: args.userId });
    } catch (err) {
      // The logger scrubs addresses from the message; the mail never carried a secret.
      log.error(`${event}.notice_failed`, { request_id: requestId, user_id: args.userId, error: err });
    }
  })();
  const tracked: Promise<void> = task.finally(() => {
    background.delete(tracked);
  });
  background.add(tracked);
  try {
    c.executionCtx.waitUntil(tracked);
  } catch {
    // Not on Workers (Node server, tests): the promise runs on its own.
  }
}

export interface PasskeyRemovedNoticeArgs {
  /** users.id, for the audit log. */
  userId: number;
  /** The account's own address. */
  email: string;
  /** Passkeys left after the removal. */
  remaining: number;
}

/**
 * ID-D05: tell the owner that a passkey was removed (DELETE /api/users/me/passkeys/:id). Same contract as
 * notifyPasswordChanged: background, never blocks or fails the request, errors only to the log, account's own
 * address, nothing stored. It is sent once per SUCCESSFUL delete, and a delete needs a sign-in no older than
 * 5 minutes and removes a credential, so the number of notices is bounded by the passkeys the account had and by
 * the route's rate limit. The body carries no credential id or label. Keycloak may send its own notice as well; a
 * duplicate is accepted, a missing one is not (docs/design/PASSKEY-LAST-DELETE.md).
 *
 * Audit trail: passkey_delete.notice_sent / .notice_failed.
 */
export function notifyPasskeyRemoved(c: NoticeContext, args: PasskeyRemovedNoticeArgs): void {
  const env = c.env;
  const requestId = c.get('requestId');
  let network: string | null = null;
  let device: string | null = null;
  let lang: ReturnType<typeof pickEmailLang> = 'es';
  try {
    network = approximateNetwork(c);
    device = describeDevice(c.req.header('user-agent'));
    lang = pickEmailLang(c.req.header('accept-language'));
  } catch (err) {
    log.warn('passkey_delete.notice_context_failed', { request_id: requestId, user_id: args.userId, error: err });
  }
  const at = new Date();
  const task = (async () => {
    try {
      if (!isSafeAddress(args.email)) throw new Error('refusing to send notice: recipient is not a plain email address');
      const { subject, text, html } = buildPasskeyRemovedMessage({ lang, at, network, device, recoverUrl: recoverPageUrl(env), remaining: args.remaining });
      await deliverEmail(resolveEmailConfig(env), args.email, subject, text, html);
      log.info('passkey_delete.notice_sent', { request_id: requestId, user_id: args.userId });
    } catch (err) {
      log.error('passkey_delete.notice_failed', { request_id: requestId, user_id: args.userId, error: err });
    }
  })();
  const tracked: Promise<void> = task.finally(() => {
    background.delete(tracked);
  });
  background.add(tracked);
  try {
    c.executionCtx.waitUntil(tracked);
  } catch {
    // Not on Workers (Node server, tests): the promise runs on its own.
  }
}
