import { allowedOrigins } from '../middleware/cors';
import { resolveEnvironment } from '../config/environment';
import type { Env } from '../types';

/**
 * EXPERIMENTAL (V4-06): the `OTP-Token` header of the IETF individual draft draft-goto-otp-token-01, on every OTP
 * mail:
 *
 *   OTP-Token: "123456"; origin="https://example.org"
 *
 * A structured-field string (RFC 8941) plus the `origin` parameter naming the site the code is for. No mail client
 * reads it today (the draft is an individual submission, not a standard); it costs a few bytes and is future-proofing.
 * It is only ever emitted with a real https origin: the first ALLOWED_ORIGINS entry (the same public-origin setting
 * the other mails use), canonicalised by URL parsing (lower-case host, default port dropped, no path). No https
 * origin configured (development, or an empty list): no header. OTP_TOKEN_HEADER=0|false|off switches it off.
 */
export function otpTokenOrigin(env: Pick<Env, 'ENVIRONMENT' | 'ALLOWED_ORIGINS'>): string | null {
  const first = allowedOrigins(resolveEnvironment(env.ENVIRONMENT), env.ALLOWED_ORIGINS)[0];
  if (!first) return null;
  try {
    const url = new URL(first);
    return url.protocol === 'https:' && url.hostname !== '' ? url.origin : null;
  } catch {
    return null;
  }
}

/** The header as a name/value pair, or undefined when it is off or no https origin is configured. */
export function otpTokenHeader(
  env: Pick<Env, 'ENVIRONMENT' | 'ALLOWED_ORIGINS' | 'OTP_TOKEN_HEADER'>,
  code: string,
): Record<string, string> | undefined {
  if (/^(0|false|off|no)$/i.test((env.OTP_TOKEN_HEADER ?? '').trim())) return undefined;
  if (!/^[0-9]{4,10}$/.test(code)) return undefined; // a structured-field string needs no escaping this way
  const origin = otpTokenOrigin(env);
  if (!origin) return undefined;
  return { 'OTP-Token': `"${code}"; origin="${origin}"` };
}
