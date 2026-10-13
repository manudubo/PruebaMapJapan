import type { Context, MiddlewareHandler } from 'hono';
import { log } from '../observability/logger';

/** An upstream id is only recorded when it is short and boring. */
const UPSTREAM_ID_RE = /^[A-Za-z0-9._:-]{8,64}$/;

export function requestIdOf(c: Context): string | undefined {
  return (c.get as (k: string) => unknown)('requestId') as string | undefined;
}

/** One failing field of a 422, as it is logged: where and why, never the value. */
export interface LoggedIssue {
  path: string;
  message: string;
}

const MAX_LOGGED_ISSUES = 10;
const MAX_ISSUE_CHARS = 200;

/** zod issue codes whose default message quotes what the client sent. */
const ECHOING_CODES = new Set([
  'invalid_enum_value',
  'invalid_literal',
  'unrecognized_keys',
  'invalid_union_discriminator',
]);

/**
 * Issues in log form: `{path, message}` only, at most 10, each string at most
 * 200 chars. zod's default message for a few codes quotes the offending input
 * ("received 'x'", "Unrecognized key(s): 'x'"), so those are logged as the code
 * name instead. Request values never reach the log line.
 */
export function toLoggedIssues(
  issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string; code?: string }>,
): LoggedIssue[] {
  const clip = (s: string): string => (s.length > MAX_ISSUE_CHARS ? s.slice(0, MAX_ISSUE_CHARS) : s);
  return issues.slice(0, MAX_LOGGED_ISSUES).map((i) => ({
    path: clip(i.path.join('.')),
    message: clip(i.code && ECHOING_CODES.has(i.code) ? i.code : i.message),
  }));
}

/** Called by the validator on a 422 so the access log can say WHY (the body is never logged). */
export function setValidationIssues(c: Context, issues: LoggedIssue[]): void {
  (c.set as (k: string, v: unknown) => void)('validationIssues', issues);
}

function validationIssuesOf(c: Context): LoggedIssue[] | undefined {
  return (c.get as (k: string) => unknown)('validationIssues') as LoggedIssue[] | undefined;
}

/**
 * Route pattern for logs: `/api/public/trips/:slug` instead of the concrete
 * URL. Never logs the query string (it can carry search terms) or ids such as
 * a public share slug, which is a bearer capability for that trip.
 */
export function routeLabel(c: Context): string {
  const pattern = c.req.routePath;
  return pattern && pattern !== '*' && pattern !== '/*' ? pattern : 'unmatched';
}

/**
 * Assigns every request a server-generated id (returned as X-Request-Id and
 * attached to every log line of the request) and writes one structured access
 * log line. A client-supplied X-Request-Id is never adopted as our id (it
 * could be used to forge correlation); a well-formed one is recorded as
 * `upstream_request_id` for tracing through a proxy.
 */
export const requestContext: MiddlewareHandler = async (c, next) => {
  const id = crypto.randomUUID();
  (c.set as (k: string, v: unknown) => void)('requestId', id);
  const started = Date.now();
  const upstream = c.req.header('x-request-id');
  try {
    await next();
  } finally {
    c.header('X-Request-Id', id);
    const status = c.res?.status ?? 500;
    const fields: Record<string, unknown> = {
      request_id: id,
      method: c.req.method,
      route: routeLabel(c),
      status,
      duration_ms: Date.now() - started,
    };
    if (upstream && UPSTREAM_ID_RE.test(upstream)) fields['upstream_request_id'] = upstream;
    const issues = status === 422 ? validationIssuesOf(c) : undefined;
    if (issues && issues.length > 0) fields['validation_issues'] = issues;
    if (status >= 500) log.warn('http.request', fields);
    else log.info('http.request', fields);
  }
};
