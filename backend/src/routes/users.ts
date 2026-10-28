import { Hono } from 'hono';
import { zValidator } from '../validation/validator';
import {
  getUserByKeycloakId,
  updateUser,
  getTripListByUser,
} from '../db';
import { authMiddleware } from '../middleware/auth';
import { dbMiddleware } from '../middleware/db';
import { accountDeletingResponse, isTokenRevoked, provisionUser, tokenRevokedResponse } from '../middleware/user';
import { isEmailVerified, requireVerifiedEmail } from '../middleware/verified-email';
import { POLICIES, rateLimit } from '../middleware/rate-limit';
import { deleteAccount, deletionAvailable, REAUTH_MAX_AGE_S } from '../account/deletion';
import { buildAccountExport, MAX_EXPORT_BYTES } from '../account/export';
import { log } from '../observability/logger';
import type { Env, ContextVariables, ApiResponse } from '../types';
import { AccountDeleteSchema, UpdateUserSchema } from '../validation/schemas';

/** The security epoch (RI-01) and the deletion marker (ACC-01) are server state: the client gets the profile only. */
function publicUser<T extends { tokens_valid_after?: unknown; deletion_state?: unknown; deletion_requested_at?: unknown; deletion_attempts?: unknown }>(
  user: T,
): Omit<T, 'tokens_valid_after' | 'deletion_state' | 'deletion_requested_at' | 'deletion_attempts'> {
  const { tokens_valid_after: _epoch, deletion_state: _state, deletion_requested_at: _at, deletion_attempts: _tries, ...rest } = user;
  return rest;
}

const usersRoute = new Hono<{ Bindings: Env; Variables: ContextVariables }>();

// Every /users route is authenticated and DB-backed (M-01: GET /me used to
// call getDb(undefined) with no configuration guard).
usersRoute.use('*', authMiddleware, dbMiddleware);
// GET/PATCH /me stay open to unverified accounts (the SPA needs them to learn
// `email_verified` and to finish sign-up); everything else here is gated.
usersRoute.use('/me/trips', requireVerifiedEmail);

/**
 * An account is "new" for its first week. The app user row is provisioned on
 * the first authenticated request after sign-up, so created_at is the
 * sign-up time to within one session.
 */
export const NEW_ACCOUNT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function isNewAccount(createdAt: Date | string, now: number = Date.now()): boolean {
  const created = new Date(createdAt).getTime();
  return Number.isFinite(created) && now - created < NEW_ACCOUNT_WINDOW_MS;
}

// ===========================================================================
// ROUTES
// ===========================================================================

/**
 * GET /api/users/me
 * Returns the authenticated user's profile.
 * If the user does not exist in the DB yet (first login) it is auto-created;
 * otherwise email/name are refreshed from the token when they changed.
 */
usersRoute.get('/me', async (c) => {
  // Race-safe auto-provision + Keycloak email/name refresh (BUG-03/BUG-08).
  const { user, created } = await provisionUser(c);
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);
  if (user.deletion_state) return accountDeletingResponse(c);

  // Derived (no column, no write): lets the frontend offer the richer
  // new-user onboarding instead of the existing-user passkey nudge.
  const onboarding = { is_new: created || isNewAccount(user.created_at) };
  const email_verified = isEmailVerified(c.get('user').email_verified, user.email_verified_at);
  const response: ApiResponse = { success: true, data: { ...publicUser(user), email_verified, onboarding } };
  return c.json(response, created ? 201 : 200);
});

/**
 * PATCH /api/users/me
 * Updates mutable fields (name, avatar_url, preferences) on the authenticated
 * user's profile.
 */
usersRoute.patch(
  '/me',
  zValidator('json', UpdateUserSchema),
  async (c) => {
    const db = c.get('db');
    const jwtUser = c.get('user');
    const body = c.req.valid('json');

    // Ensure the user exists before updating.
    const existing = await getUserByKeycloakId(db, jwtUser.sub);
    if (!existing) {
      const response: ApiResponse = { success: false, error: 'User not found' };
      return c.json(response, 404);
    }
    if (isTokenRevoked(jwtUser.iat, existing.tokens_valid_after)) return tokenRevokedResponse(c);
    if (existing.deletion_state) return accountDeletingResponse(c);

    const updated = await updateUser(db, jwtUser.sub, body);
    const email_verified = isEmailVerified(jwtUser.email_verified, updated.email_verified_at);
    const response: ApiResponse = { success: true, data: { ...publicUser(updated), email_verified } };
    return c.json(response);
  },
);

/**
 * GET /api/users/me/trips
 * Shortcut — returns the same trip list as GET /api/trips.
 */
usersRoute.get('/me/trips', async (c) => {
  const db = c.get('db');
  // Auto-provision if needed (idempotent, race-safe on every call).
  const { user } = await provisionUser(c);
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);
  if (user.deletion_state) return accountDeletingResponse(c);

  const userTrips = await getTripListByUser(db, user.id);
  const response: ApiResponse = { success: true, data: userTrips };
  return c.json(response);
});

/**
 * GET /api/users/me/export  (ACC-01)
 * The caller's own data as one JSON file (docs/design/ACCOUNT-DELETION.md section 8). Needs a normal
 * session, not a fresh sign-in: it only hands the person what they already see. Never cached, never
 * mailed, and bounded (rate limited, 20 MB).
 */
usersRoute.get('/me/export', rateLimit(POLICIES.accountExportPerIp, POLICIES.accountExportPerUser), async (c) => {
  const db = c.get('db');
  c.header('Cache-Control', 'no-store');
  const { user } = await provisionUser(c);
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);
  if (user.deletion_state) return accountDeletingResponse(c);

  const now = new Date();
  const body = JSON.stringify(await buildAccountExport(db, user, now), null, 2);
  if (new TextEncoder().encode(body).length > MAX_EXPORT_BYTES) {
    log.warn('account_export.too_large', { user_id: user.id });
    const response: ApiResponse<never> = { success: false, error: 'export_too_large', code: 'export_too_large' };
    return c.json(response, 413);
  }
  c.header('Content-Type', 'application/json; charset=UTF-8');
  c.header('Content-Disposition', `attachment; filename="travelmap-export-${now.toISOString().slice(0, 10)}.json"`);
  return c.body(body);
});

/**
 * DELETE /api/users/me  (ACC-01)
 * Deletes the caller's account, immediately (docs/design/ACCOUNT-DELETION.md, owner decisions 1 and 6).
 * The target is always the token's own subject: there is no id in the request and no admin variant.
 *
 *   body { confirm }  the account's e-mail, typed (a guard against a mis-click)
 *   403 reauth_required   the token has no `auth_time` or the last interactive sign-in is older than
 *                         REAUTH_MAX_AGE_S: the page sends the person through prompt=login and retries.
 *                         Not 401 on purpose: the SPA treats every 401 as a dead session (revalidate, then
 *                         "session expired"), and this one is a request for a fresh sign-in on a valid session.
 *   422 confirmation_mismatch
 *   503 try_again_later   this server cannot delete safely (no service account or no ledger): nothing was changed
 *   200 { state: 'deleted' }   everything finished
 *   202 { state: 'deleting' }  accepted and fenced; Keycloak or the ledger was unavailable, the sweeper finishes it
 *
 * A request for an account whose deletion was already accepted continues it without asking again: the
 * proof was given the first time and the fence already refuses every older token.
 */
usersRoute.delete(
  '/me',
  rateLimit(POLICIES.accountDeletePerIp, POLICIES.accountDeletePerUser, POLICIES.accountDeleteGlobal),
  async (c) => {
    c.header('Cache-Control', 'no-store');
    const fail = (status: 403 | 422 | 503, error: string) => {
      const response: ApiResponse<never> = { success: false, error, code: error };
      return c.json(response, status);
    };
    // Refused before anything is touched: a deployment that cannot finish the job must not start it.
    if (!deletionAvailable(c.env)) {
      log.error('account_deletion.not_configured', { request_id: c.get('requestId') });
      return fail(503, 'try_again_later');
    }

    const db = c.get('db');
    const token = c.get('user');
    const { user } = await provisionUser(c);
    if (isTokenRevoked(token.iat, user.tokens_valid_after)) return tokenRevokedResponse(c);

    if (!user.deletion_state) {
      const nowS = Math.floor(Date.now() / 1000);
      const authTime = token.auth_time;
      // A missing or non-numeric auth_time proves nothing: fail closed. A time in the future is clock skew
      // of at most a few seconds on a token Keycloak just issued; anything beyond a minute is refused.
      if (typeof authTime !== 'number' || !Number.isFinite(authTime) || nowS - authTime > REAUTH_MAX_AGE_S || authTime - nowS > 60) {
        log.warn('account_deletion.reauth_required', { request_id: c.get('requestId'), has_auth_time: typeof authTime === 'number' });
        return fail(403, 'reauth_required');
      }
      const parsed = AccountDeleteSchema.safeParse(await c.req.json().catch(() => ({})));
      const typed = parsed.success ? (parsed.data.confirm ?? '').trim().toLowerCase() : '';
      const expected = user.email.trim() === '' ? 'delete' : user.email.trim().toLowerCase();
      if (typed === '' || typed !== expected) return fail(422, 'confirmation_mismatch');
    }

    log.info('account_deletion.requested', { request_id: c.get('requestId'), user_id: user.id, resumed: user.deletion_state !== null });
    const state = await deleteAccount(c.env, db, user.id);
    const response: ApiResponse<{ state: 'deleted' | 'deleting' }> = { success: true, data: { state } };
    return c.json(response, state === 'deleted' ? 200 : 202);
  },
);

export default usersRoute;
