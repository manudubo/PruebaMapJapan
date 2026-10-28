import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { zValidator } from '../validation/validator';
import { eq } from 'drizzle-orm';
import {
  getTripListByUser,
  getTripById,
  createTrip,
  updateTrip,
  deleteTrip,
  getDestinationsByTrip,
  createDestination,
  updateDestination,
  deleteDestination,
  upsertHotel,
  deleteHotel,
  getDaysByDestination,
  createDay,
  updateDay,
  deleteDay,
  getActivitiesByDay,
  createActivity,
  updateActivity,
  deleteActivity,
  reorderActivities,
  moveActivityToDay,
  InvalidActivityOrderError,
  getTransitsByTrip,
  getTransit,
  stopsBelongToTrip,
  createTransit,
  updateTransit,
  deleteTransit,
} from '../db';
import { importTrip } from '../db/queries/import';
import { hotels } from '../db/schema';
import { resolveActivity, resolveDay, resolveDestination, resolveTrip, resolveTripDay } from '../db/queries/ownership';
import { authMiddleware } from '../middleware/auth';
import { dbMiddleware } from '../middleware/db';
import { ensureUserProvisioned } from '../middleware/user';
import { requireVerifiedEmail } from '../middleware/verified-email';
import type { Env, ContextVariables, ApiResponse } from '../types';
import {
  CreateTripSchema,
  UpdateTripSchema,
  CreateDestinationSchema,
  UpdateDestinationSchema,
  CreateDaySchema,
  UpdateDaySchema,
  CreateActivitySchema,
  UpdateActivitySchema,
  ReorderActivitiesSchema,
  MoveActivitySchema,
  UpsertHotelSchema,
  CreateTransitSchema,
  UpdateTransitSchema,
} from '../validation/schemas';
import { parseId } from '../validation/ids';
import { ImportTripSchema } from '../validation/import';
import { POLICIES, rateLimit } from '../middleware/rate-limit';
import budgetRoute from './budget';

const tripsRoute = new Hono<{ Bindings: Env; Variables: ContextVariables }>();

// Apply auth + DB handle + user-provisioning to every route in this router.
// Trip creation is the only unbounded-growth write a new account can spam.
tripsRoute.on('POST', '/', rateLimit(POLICIES.tripCreatePerIp));
tripsRoute.on('POST', '/import', rateLimit(POLICIES.tripImportPerIp));
tripsRoute.use('*', authMiddleware, dbMiddleware, ensureUserProvisioned, requireVerifiedEmail);

// Budget and expenses (BUDGET-01): /:tripId/budget[/rates/:currency] and /:tripId/expenses[/:id].
// Mounted here so the auth chain above applies; owner only.
tripsRoute.route('/:tripId', budgetRoute);

// Ownership checks (trip → destination → day → activity) are single-JOIN
// queries in db/queries/ownership.ts (M-02). A resource that exists but
// belongs to someone else answers the same 404 as one that does not exist
// (SEC-22); 401 (no/invalid token) is decided earlier by authMiddleware.

// ===========================================================================
// TRIPS
// ===========================================================================

/**
 * GET /api/trips
 * Returns all trips belonging to the authenticated user, each with a card summary
 * (destination_count, day_count, activity_count and the ordered `route`) instead of the nested tree.
 */
tripsRoute.get('/', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');

  const userTrips = await getTripListByUser(db, userId);
  const response: ApiResponse<typeof userTrips> = { success: true, data: userTrips };
  return c.json(response);
});

/**
 * POST /api/trips
 * Creates a new trip for the authenticated user.
 */
tripsRoute.post('/', rateLimit(POLICIES.tripCreatePerUser), zValidator('json', CreateTripSchema), async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const body = c.req.valid('json');

  const trip = await createTrip(db, userId, body);
  const response: ApiResponse<typeof trip> = { success: true, data: trip };
  return c.json(response, 201);
});

/** A whole imported trip is a few tens of KB; this is well under the global 1 MB cap. */
const IMPORT_MAX_BODY_BYTES = 256 * 1024;

/**
 * POST /api/trips/import
 * Creates a complete trip (destinations, hotels, days, activities) from one validated body, in one
 * all-or-nothing write. The server does not know or care that a model drafted it: the body is held
 * to the same field rules as hand-typed data plus size and date-coherence limits
 * (validation/import.ts). The trip is always private and owned by the caller.
 */
tripsRoute.post(
  '/import',
  rateLimit(POLICIES.tripImportPerUser),
  bodyLimit({
    maxSize: IMPORT_MAX_BODY_BYTES,
    onError: (c) => c.json({ success: false, error: 'Payload too large' }, 413),
  }),
  zValidator('json', ImportTripSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const result = await importTrip(db, userId, c.req.valid('json'));
    const response: ApiResponse<typeof result.trip & { counts: typeof result.counts }> = {
      success: true,
      data: { ...result.trip, counts: result.counts },
    };
    return c.json(response, 201);
  },
);

/**
 * GET /api/trips/:tripId
 * Returns a single trip with full nested details (destinations → hotel, days → activities).
 */
tripsRoute.get('/:tripId', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));

  if (isNaN(tripId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
    return c.json(response, 400);
  }

  const trip = await getTripById(db, tripId, userId);
  if (!trip) {
    const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
    return c.json(response, 404);
  }
  const response: ApiResponse<typeof trip> = { success: true, data: trip };
  return c.json(response);
});

/**
 * PATCH /api/trips/:tripId
 * Updates a trip belonging to the authenticated user.
 */
tripsRoute.patch(
  '/:tripId',
  zValidator('json', UpdateTripSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const body = c.req.valid('json');

    if (isNaN(tripId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
      return c.json(response, 400);
    }

    const updated = await updateTrip(db, tripId, userId, body);
    if (!updated) {
      const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
      return c.json(response, 404);
    }
    const response: ApiResponse<typeof updated> = { success: true, data: updated };
    return c.json(response);
  },
);

/**
 * DELETE /api/trips/:tripId
 * Deletes a trip belonging to the authenticated user.
 */
tripsRoute.delete('/:tripId', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));

  if (isNaN(tripId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
    return c.json(response, 400);
  }

  // Verify the trip exists and belongs to this user before deleting.
  const trip = await getTripById(db, tripId, userId);
  if (!trip) {
    const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
    return c.json(response, 404);
  }

  await deleteTrip(db, tripId, userId);
  const response: ApiResponse<never> = { success: true, message: 'Trip deleted' };
  return c.json(response);
});

// ===========================================================================
// DESTINATIONS
// ===========================================================================

/**
 * GET /api/trips/:tripId/destinations
 * Returns all destinations for a trip.
 */
tripsRoute.get('/:tripId/destinations', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));

  if (isNaN(tripId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
    return c.json(response, 400);
  }

  // SEC-22: a foreign trip is reported exactly like a missing one.
  if ('error' in (await resolveTrip(db, tripId, userId))) {
    const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
    return c.json(response, 404);
  }

  const dests = await getDestinationsByTrip(db, tripId);
  const response: ApiResponse<typeof dests> = { success: true, data: dests };
  return c.json(response);
});

/**
 * POST /api/trips/:tripId/destinations
 * Adds a destination to a trip.
 */
tripsRoute.post(
  '/:tripId/destinations',
  zValidator('json', CreateDestinationSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const body = c.req.valid('json');

    if (isNaN(tripId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
      return c.json(response, 400);
    }

    if ('error' in (await resolveTrip(db, tripId, userId))) {
      const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
      return c.json(response, 404);
    }

    const dest = await createDestination(db, tripId, {
      ...body,
      zoom_level: body.zoom_level ?? undefined,
    });
    const response: ApiResponse<typeof dest> = { success: true, data: dest };
    return c.json(response, 201);
  },
);

/**
 * PATCH /api/trips/:tripId/destinations/:destId
 * Updates a destination.
 */
tripsRoute.patch(
  '/:tripId/destinations/:destId',
  zValidator('json', UpdateDestinationSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    const updated = await updateDestination(db, destId, body);
    if (!updated) {
      // Deleted (e.g. with its trip) between the ownership check and the write.
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }
    const response: ApiResponse<typeof updated> = { success: true, data: updated };
    return c.json(response);
  },
);

/**
 * DELETE /api/trips/:tripId/destinations/:destId
 * Removes a destination (cascades to hotel, days, activities).
 */
tripsRoute.delete(
  '/:tripId/destinations/:destId',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    await deleteDestination(db, destId);
    const response: ApiResponse<never> = { success: true, message: 'Destination deleted' };
    return c.json(response);
  },
);

// ===========================================================================
// DAYS
// ===========================================================================

/**
 * GET /api/trips/:tripId/destinations/:destId/days
 * Returns all days for a destination.
 */
tripsRoute.get(
  '/:tripId/destinations/:destId/days',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    const dayList = await getDaysByDestination(db, destId);
    const response: ApiResponse<typeof dayList> = { success: true, data: dayList };
    return c.json(response);
  },
);

/**
 * POST /api/trips/:tripId/destinations/:destId/days
 * Adds a day to a destination.
 */
tripsRoute.post(
  '/:tripId/destinations/:destId/days',
  zValidator('json', CreateDaySchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    const day = await createDay(db, destId, body);
    const response: ApiResponse<typeof day> = { success: true, data: day };
    return c.json(response, 201);
  },
);

/**
 * PATCH /api/trips/:tripId/destinations/:destId/days/:dayId
 * Updates a day.
 */
tripsRoute.patch(
  '/:tripId/destinations/:destId/days/:dayId',
  zValidator('json', UpdateDaySchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDay(db, tripId, destId, dayId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Day not found' };
      return c.json(response, 404);
    }

    const updated = await updateDay(db, dayId, body);
    if (!updated) {
      // Deleted (e.g. with its trip) between the ownership check and the write.
      const response: ApiResponse<never> = { success: false, error: 'Day not found' };
      return c.json(response, 404);
    }
    const response: ApiResponse<typeof updated> = { success: true, data: updated };
    return c.json(response);
  },
);

/**
 * DELETE /api/trips/:tripId/destinations/:destId/days/:dayId
 * Removes a day (cascades to activities).
 */
tripsRoute.delete(
  '/:tripId/destinations/:destId/days/:dayId',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDay(db, tripId, destId, dayId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Day not found' };
      return c.json(response, 404);
    }

    await deleteDay(db, dayId);
    const response: ApiResponse<never> = { success: true, message: 'Day deleted' };
    return c.json(response);
  },
);

// ===========================================================================
// ACTIVITIES
// ===========================================================================

/**
 * GET /api/trips/:tripId/destinations/:destId/days/:dayId/activities
 * Returns all activities for a day.
 */
tripsRoute.get(
  '/:tripId/destinations/:destId/days/:dayId/activities',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDay(db, tripId, destId, dayId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Day not found' };
      return c.json(response, 404);
    }

    const acts = await getActivitiesByDay(db, dayId);
    const response: ApiResponse<typeof acts> = { success: true, data: acts };
    return c.json(response);
  },
);

/**
 * POST /api/trips/:tripId/destinations/:destId/days/:dayId/activities
 * Adds an activity to a day.
 */
tripsRoute.post(
  '/:tripId/destinations/:destId/days/:dayId/activities',
  zValidator('json', CreateActivitySchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDay(db, tripId, destId, dayId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Day not found' };
      return c.json(response, 404);
    }

    const act = await createActivity(db, dayId, body);
    const response: ApiResponse<typeof act> = { success: true, data: act };
    return c.json(response, 201);
  },
);

/**
 * PATCH /api/trips/:tripId/destinations/:destId/days/:dayId/activities/:actId
 * Updates an activity.
 */
tripsRoute.patch(
  '/:tripId/destinations/:destId/days/:dayId/activities/:actId',
  zValidator('json', UpdateActivitySchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const actId = parseId(c.req.param('actId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId) || isNaN(actId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveActivity(db, tripId, destId, dayId, actId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Activity not found' };
      return c.json(response, 404);
    }

    const updated = await updateActivity(db, actId, body);
    if (!updated) {
      // Deleted (e.g. with its trip) between the ownership check and the write.
      const response: ApiResponse<never> = { success: false, error: 'Activity not found' };
      return c.json(response, 404);
    }
    const response: ApiResponse<typeof updated> = { success: true, data: updated };
    return c.json(response);
  },
);

/**
 * DELETE /api/trips/:tripId/destinations/:destId/days/:dayId/activities/:actId
 * Deletes an activity.
 */
tripsRoute.delete(
  '/:tripId/destinations/:destId/days/:dayId/activities/:actId',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const actId = parseId(c.req.param('actId'));

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId) || isNaN(actId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveActivity(db, tripId, destId, dayId, actId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Activity not found' };
      return c.json(response, 404);
    }

    await deleteActivity(db, actId);
    const response: ApiResponse<never> = { success: true, message: 'Activity deleted' };
    return c.json(response);
  },
);

/**
 * POST /api/trips/:tripId/destinations/:destId/days/:dayId/activities/reorder
 * Reorders activities within a day.
 */
tripsRoute.post(
  '/:tripId/destinations/:destId/days/:dayId/activities/reorder',
  zValidator('json', ReorderActivitiesSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    try {
      const result = await resolveDay(db, tripId, destId, dayId, userId);
      if ('error' in result) {
        const response: ApiResponse<never> = { success: false, error: 'Day not found' };
        return c.json(response, 404);
      }

      const reordered = await reorderActivities(db, dayId, body.ordered_ids);
      const response: ApiResponse<typeof reordered> = { success: true, data: reordered };
      return c.json(response);
    } catch (err) {
      if (err instanceof InvalidActivityOrderError) {
        const response: ApiResponse<never> = { success: false, error: err.message };
        return c.json(response, 400);
      }
      throw err; // M-09: logged by the global onError handler
    }
  },
);

/**
 * POST /api/trips/:tripId/destinations/:destId/days/:dayId/activities/:actId/move
 * Moves an activity to another day of the same trip ({ target_day_id, index? })
 * and renumbers both days in one statement. The source is checked through the
 * full ownership cascade; the target must be a day of the same (owned) trip.
 */
tripsRoute.post(
  '/:tripId/destinations/:destId/days/:dayId/activities/:actId/move',
  zValidator('json', MoveActivitySchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const dayId = parseId(c.req.param('dayId'));
    const actId = parseId(c.req.param('actId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId) || isNaN(dayId) || isNaN(actId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const source = await resolveActivity(db, tripId, destId, dayId, actId, userId);
    if ('error' in source) {
      const response: ApiResponse<never> = { success: false, error: 'Activity not found' };
      return c.json(response, 404);
    }

    if (body.target_day_id === dayId) {
      // Within a day the order is changed by /reorder; a move must change the day.
      return c.json(
        {
          success: false,
          error: 'Validation failed',
          code: 'validation_error',
          issues: [{ path: 'target_day_id', message: 'Must be a different day than the current one' }],
        },
        422,
      );
    }

    const target = await resolveTripDay(db, tripId, body.target_day_id, userId);
    if ('error' in target) {
      const response: ApiResponse<never> = { success: false, error: 'Target day not found' };
      return c.json(response, 404);
    }

    const moved = await moveActivityToDay(db, {
      tripId,
      actId,
      fromDayId: dayId,
      targetDayId: body.target_day_id,
      index: body.index,
    });
    if (!moved) {
      // Deleted or moved by a concurrent request between the check and the write.
      const response: ApiResponse<never> = { success: false, error: 'Activity not found' };
      return c.json(response, 404);
    }
    const response: ApiResponse<typeof moved> = { success: true, data: moved };
    return c.json(response);
  },
);

// ===========================================================================
// HOTEL
// ===========================================================================

/**
 * GET /api/trips/:tripId/destinations/:destId/hotel
 * Returns the hotel for a destination, if any.
 */
tripsRoute.get(
  '/:tripId/destinations/:destId/hotel',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    const hotelRows = await db
      .select()
      .from(hotels)
      .where(eq(hotels.destination_id, destId))
      .limit(1);

    if (!hotelRows[0]) {
      // Distinguishable from the SEC-22 "Destination not found" 404 so the
      // editor can show an empty form only here (review N1). Safe: this
      // branch is reached only for a destination the caller owns.
      const response: ApiResponse<never> = { success: false, error: 'Hotel not found', code: 'hotel_not_found' };
      return c.json(response, 404);
    }

    const response: ApiResponse<typeof hotelRows[0]> = { success: true, data: hotelRows[0] };
    return c.json(response);
  },
);

/**
 * PUT /api/trips/:tripId/destinations/:destId/hotel
 * Creates or replaces the hotel for a destination.
 */
tripsRoute.put(
  '/:tripId/destinations/:destId/hotel',
  zValidator('json', UpsertHotelSchema),
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));
    const body = c.req.valid('json');

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    const hotel = await upsertHotel(db, destId, body);
    const response: ApiResponse<typeof hotel> = { success: true, data: hotel };
    return c.json(response);
  },
);

/**
 * DELETE /api/trips/:tripId/destinations/:destId/hotel
 * Removes the hotel for a destination.
 */
tripsRoute.delete(
  '/:tripId/destinations/:destId/hotel',
  async (c) => {
    const db = c.get('db');
    const userId = c.get('dbUserId');
    const tripId = parseId(c.req.param('tripId'));
    const destId = parseId(c.req.param('destId'));

    if (isNaN(tripId) || isNaN(destId)) {
      const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
      return c.json(response, 400);
    }

    const result = await resolveDestination(db, tripId, destId, userId);
    if ('error' in result) {
      const response: ApiResponse<never> = { success: false, error: 'Destination not found' };
      return c.json(response, 404);
    }

    await deleteHotel(db, destId);
    const response: ApiResponse<never> = { success: true, message: 'Hotel deleted' };
    return c.json(response);
  },
);

// ===========================================================================
// TRANSIT LEGS (TRANSIT-01)
// ===========================================================================
// A leg connects two stops of one trip. Authorization is the trip cascade: the trip must be the
// caller's (resolveTrip), the leg is always looked up inside that trip, and both stops must belong
// to it. A foreign or missing trip, leg or stop answers the same 404/422 as a missing one (SEC-21/22).
// Booking references (reference_code) are user data: no handler here logs a request or row body.

const TRANSIT_NOT_FOUND = 'Transit not found';

/** 422 in the validation-error shape, so the editor can show it next to the field. */
function transitInvalid(path: string, message: string) {
  return {
    success: false as const,
    error: 'Validation failed',
    code: 'validation_error' as const,
    issues: [{ path, message }],
  };
}

/**
 * GET /api/trips/:tripId/transits
 * Legs of the trip in route order.
 */
tripsRoute.get('/:tripId/transits', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));

  if (isNaN(tripId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
    return c.json(response, 400);
  }
  if ('error' in (await resolveTrip(db, tripId, userId))) {
    const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
    return c.json(response, 404);
  }

  const legs = await getTransitsByTrip(db, tripId);
  const response: ApiResponse<typeof legs> = { success: true, data: legs };
  return c.json(response);
});

/**
 * POST /api/trips/:tripId/transits
 * Adds a leg between two stops of the trip.
 */
tripsRoute.post('/:tripId/transits', zValidator('json', CreateTransitSchema), async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));
  const body = c.req.valid('json');

  if (isNaN(tripId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid trip id' };
    return c.json(response, 400);
  }
  if ('error' in (await resolveTrip(db, tripId, userId))) {
    const response: ApiResponse<never> = { success: false, error: 'Trip not found' };
    return c.json(response, 404);
  }
  if (!(await stopsBelongToTrip(db, tripId, [body.from_destination_id, body.to_destination_id]))) {
    return c.json(transitInvalid('from_destination_id', 'both stops must belong to this trip'), 422);
  }

  const leg = await createTransit(db, tripId, body);
  const response: ApiResponse<typeof leg> = { success: true, data: leg };
  return c.json(response, 201);
});

/**
 * PATCH /api/trips/:tripId/transits/:transitId
 * Updates a leg. A PATCH that sends only one of the two times is checked against the stored other.
 */
tripsRoute.patch('/:tripId/transits/:transitId', zValidator('json', UpdateTransitSchema), async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));
  const transitId = parseId(c.req.param('transitId'));
  const body = c.req.valid('json');

  if (isNaN(tripId) || isNaN(transitId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
    return c.json(response, 400);
  }
  if ('error' in (await resolveTrip(db, tripId, userId))) {
    const response: ApiResponse<never> = { success: false, error: TRANSIT_NOT_FOUND };
    return c.json(response, 404);
  }
  const current = await getTransit(db, tripId, transitId);
  if (!current) {
    const response: ApiResponse<never> = { success: false, error: TRANSIT_NOT_FOUND };
    return c.json(response, 404);
  }

  const fromId = body.from_destination_id ?? current.from_destination_id;
  const toId = body.to_destination_id ?? current.to_destination_id;
  if (fromId === toId) {
    return c.json(transitInvalid('to_destination_id', 'a leg must connect two different stops'), 422);
  }
  const moved = [body.from_destination_id, body.to_destination_id].filter((id): id is number => id !== undefined);
  if (moved.length > 0 && !(await stopsBelongToTrip(db, tripId, moved))) {
    return c.json(transitInvalid('from_destination_id', 'both stops must belong to this trip'), 422);
  }

  // Stored times read back with a space; the schema normalises input to 'T'. Compare on one format.
  const stored = (v: string | null) => (v ? v.replace(' ', 'T') : v);
  const departAt = body.depart_at !== undefined ? body.depart_at : stored(current.depart_at);
  const arriveAt = body.arrive_at !== undefined ? body.arrive_at : stored(current.arrive_at);
  if (departAt && arriveAt && arriveAt < departAt) {
    return c.json(transitInvalid('arrive_at', 'arrive_at must be on or after depart_at'), 422);
  }

  const updated = await updateTransit(db, tripId, transitId, body);
  if (!updated) {
    // Deleted (e.g. with its trip or stop) between the check and the write.
    const response: ApiResponse<never> = { success: false, error: TRANSIT_NOT_FOUND };
    return c.json(response, 404);
  }
  const response: ApiResponse<typeof updated> = { success: true, data: updated };
  return c.json(response);
});

/**
 * DELETE /api/trips/:tripId/transits/:transitId
 */
tripsRoute.delete('/:tripId/transits/:transitId', async (c) => {
  const db = c.get('db');
  const userId = c.get('dbUserId');
  const tripId = parseId(c.req.param('tripId'));
  const transitId = parseId(c.req.param('transitId'));

  if (isNaN(tripId) || isNaN(transitId)) {
    const response: ApiResponse<never> = { success: false, error: 'Invalid id' };
    return c.json(response, 400);
  }
  if ('error' in (await resolveTrip(db, tripId, userId)) || !(await deleteTransit(db, tripId, transitId))) {
    const response: ApiResponse<never> = { success: false, error: TRANSIT_NOT_FOUND };
    return c.json(response, 404);
  }

  const response: ApiResponse<never> = { success: true, message: 'Transit deleted' };
  return c.json(response);
});

export default tripsRoute;
