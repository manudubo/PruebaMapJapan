import { Hono } from 'hono';
import { zValidator } from '../validation/validator';
import {
  getUserByKeycloakId,
  updateUser,
  upsertUser,
  getTripListByUser,
} from '../db';
import { authMiddleware } from '../middleware/auth';
import { dbMiddleware } from '../middleware/db';
import { isTokenRevoked, tokenRevokedResponse, userClaimsFromJwt } from '../middleware/user';
import { isEmailVerified, requireVerifiedEmail } from '../middleware/verified-email';
import { POLICIES, rateLimit } from '../middleware/rate-limit';
import { buildAccountExport, MAX_EXPORT_BYTES } from '../account/export';
import { log } from '../observability/logger';
import type { Env, ContextVariables, ApiResponse } from '../types';
import { UpdateUserSchema } from '../validation/schemas';

/** The security epoch (RI-01) is server state: the client gets the profile, never the epoch. */
function publicUser<T extends { tokens_valid_after?: unknown }>(user: T): Omit<T, 'tokens_valid_after'> {
  const { tokens_valid_after: _epoch, ...rest } = user;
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
  const db = c.get('db');
  // Race-safe auto-provision + Keycloak email/name refresh (BUG-03/BUG-08).
  const { user, created } = await upsertUser(db, userClaimsFromJwt(c.get('user')));
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);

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
  const { user } = await upsertUser(db, userClaimsFromJwt(c.get('user')));
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);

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
  const { user } = await upsertUser(db, userClaimsFromJwt(c.get('user')));
  if (isTokenRevoked(c.get('user').iat, user.tokens_valid_after)) return tokenRevokedResponse(c);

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

export default usersRoute;
