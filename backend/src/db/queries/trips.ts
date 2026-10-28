import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../index';
import { withConcurrencyRetry } from '../retry';
import { activities, days, destinations, trips } from '../schema';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Trip = typeof trips.$inferSelect;

export type CreateTripData = {
  name: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  cover_image_url?: string | null;
  is_public?: boolean;
  /** ISO alpha-2 codes, already validated and upper-cased by the route's schema. */
  countries?: string[];
};

export type UpdateTripData = Partial<CreateTripData>;

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Return all trips belonging to `userId`, newest first.
 */
export async function getTripsByUser(db: Db, userId: number): Promise<Trip[]> {
  return db
    .select()
    .from(trips)
    .where(eq(trips.user_id, userId))
    .orderBy(desc(trips.created_at));
}

/** One stop of a trip's route in the list summary (no days, hotels or activities). */
export type TripRouteStop = Pick<
  typeof destinations.$inferSelect,
  'city_name' | 'lat' | 'lng' | 'order_index' | 'start_date' | 'end_date'
>;

/** A trip row plus what a dashboard card needs, so the list never has to load every trip's tree. */
export type TripListItem = Trip & {
  destination_count: number;
  day_count: number;
  activity_count: number;
  /** Destinations in visiting order. */
  route: TripRouteStop[];
};

/**
 * `getTripsByUser` plus a per-trip summary (counts and ordered route), newest first.
 * Constant number of queries whatever the number of trips: the trips, their destinations
 * (one JOIN scoped to `userId`) and one grouped count of days/activities.
 */
export async function getTripListByUser(db: Db, userId: number): Promise<TripListItem[]> {
  const rows = await getTripsByUser(db, userId);
  if (rows.length === 0) return [];

  const stops = await db
    .select({
      trip_id: destinations.trip_id,
      city_name: destinations.city_name,
      lat: destinations.lat,
      lng: destinations.lng,
      order_index: destinations.order_index,
      start_date: destinations.start_date,
      end_date: destinations.end_date,
    })
    .from(destinations)
    .innerJoin(trips, eq(destinations.trip_id, trips.id))
    .where(eq(trips.user_id, userId))
    .orderBy(asc(destinations.trip_id), asc(destinations.order_index), asc(destinations.id));

  const totals = await db
    .select({
      trip_id: destinations.trip_id,
      day_count: sql<number>`count(distinct ${days.id})::int`,
      activity_count: sql<number>`count(${activities.id})::int`,
    })
    .from(destinations)
    .innerJoin(trips, eq(destinations.trip_id, trips.id))
    .leftJoin(days, eq(days.destination_id, destinations.id))
    .leftJoin(activities, eq(activities.day_id, days.id))
    .where(eq(trips.user_id, userId))
    .groupBy(destinations.trip_id);

  const routeByTrip = new Map<number, TripRouteStop[]>();
  for (const { trip_id, ...stop } of stops) {
    const route = routeByTrip.get(trip_id);
    if (route) route.push(stop);
    else routeByTrip.set(trip_id, [stop]);
  }
  const totalsByTrip = new Map(totals.map((t) => [t.trip_id, t]));

  return rows.map((trip) => {
    const route = routeByTrip.get(trip.id) ?? [];
    const total = totalsByTrip.get(trip.id);
    return {
      ...trip,
      destination_count: route.length,
      day_count: total?.day_count ?? 0,
      activity_count: total?.activity_count ?? 0,
      route,
    };
  });
}

/**
 * Return a single trip with its full nested structure:
 * destinations → hotels + days → activities.
 * Enforces ownership by requiring `userId`.
 * Returns undefined when the trip does not exist or is not owned by `userId`
 * (findFirst already does this — no separate existence pre-check needed).
 */
export async function getTripById(
  db: Db,
  tripId: number,
  userId: number,
) {
  const result = await db.query.trips.findFirst({
    where: and(eq(trips.id, tripId), eq(trips.user_id, userId)),
    with: {
      destinations: {
        orderBy: [asc(destinations.order_index)],
        with: {
          hotel: true,
          days: {
            orderBy: [asc(days.order_index)],
            with: {
              activities: {
                orderBy: [asc(activities.order_index)],
              },
            },
          },
        },
      },
    },
  });

  return result;
}

/**
 * Create a new trip for `userId` and return the created row.
 */
export async function createTrip(
  db: Db,
  userId: number,
  data: CreateTripData,
): Promise<Trip> {
  const [created] = await db
    .insert(trips)
    .values({
      user_id: userId,
      name: data.name,
      description: data.description ?? null,
      start_date: data.start_date ?? null,
      end_date: data.end_date ?? null,
      cover_image_url: data.cover_image_url ?? null,
      is_public: data.is_public ?? false,
      countries: data.countries ?? [],
    })
    .returning();

  if (!created) throw new Error('createTrip: insert returned no rows');
  return created;
}

/**
 * Update fields on a trip. Ownership is verified via `userId`.
 * Returns the updated row, or undefined when the trip does not exist or is
 * not owned by `userId` (a normal 404, not an exception — M-09).
 */
export async function updateTrip(
  db: Db,
  tripId: number,
  userId: number,
  data: UpdateTripData,
): Promise<Trip | undefined> {
  const [updated] = await withConcurrencyRetry('updateTrip', () =>
    db
      .update(trips)
      .set({ ...data, updated_at: new Date() })
      .where(and(eq(trips.id, tripId), eq(trips.user_id, userId)))
      .returning(),
  );

  return updated;
}

/** Current is_public of a trip the user owns; undefined when it is missing or not theirs. */
export async function getTripIsPublic(db: Db, tripId: number, userId: number): Promise<boolean | undefined> {
  const [row] = await db
    .select({ is_public: trips.is_public })
    .from(trips)
    .where(and(eq(trips.id, tripId), eq(trips.user_id, userId)))
    .limit(1);
  return row?.is_public;
}

/**
 * Revoke the share link of a trip (F8): make it private AND replace its `public_slug` in one
 * statement. Turning `is_public` off alone only pauses the link: the same slug works again the
 * moment the trip is re-shared, so anyone who kept the old link would see it again. After this call
 * the old slug matches no row, so the public route answers it exactly like an unknown slug (404);
 * sharing again publishes the new slug.
 *
 * Returns the updated row, or undefined when the trip does not exist or is not owned by `userId`.
 */
export async function revokeTripShare(
  db: Db,
  tripId: number,
  userId: number,
): Promise<Trip | undefined> {
  const [updated] = await withConcurrencyRetry('revokeTripShare', () =>
    db
      .update(trips)
      .set({ is_public: false, public_slug: crypto.randomUUID(), updated_at: new Date() })
      .where(and(eq(trips.id, tripId), eq(trips.user_id, userId)))
      .returning(),
  );

  return updated;
}

/**
 * Delete a trip (cascades to destinations → days → activities).
 * Ownership is verified via `userId`.
 */
export async function deleteTrip(
  db: Db,
  tripId: number,
  userId: number,
): Promise<void> {
  await withConcurrencyRetry('deleteTrip', async () => {
    await db.delete(trips).where(and(eq(trips.id, tripId), eq(trips.user_id, userId)));
  });
}

/**
 * Return a public trip by its UUID slug.
 * Only returns trips with is_public = true.
 *
 * Field exposure (SEC-21):
 *  - `user_id` is projected out: it identifies the owner's internal account
 *    and nothing in the public view uses it.
 *  - Hotel name/coordinates/check-in/out dates and day dates ARE returned on
 *    purpose: sharing the full itinerary is the feature (the owner opts in
 *    per trip via is_public, and the slug is an unguessable UUID).
 *  - Numeric row ids (trip/destination/day/activity/hotel and their FKs) are
 *    kept: the frontend adapter keys days by id when a date is missing, and
 *    ids grant nothing — every authenticated route re-checks ownership.
 */
export async function getTripBySlug(db: Db, slug: string) {
  return db.query.trips.findFirst({
    columns: { user_id: false },
    where: and(eq(trips.public_slug, slug), eq(trips.is_public, true)),
    with: {
      destinations: {
        orderBy: [asc(destinations.order_index)],
        with: {
          hotel: true,
          days: {
            orderBy: [asc(days.order_index)],
            with: {
              activities: {
                orderBy: [asc(activities.order_index)],
              },
            },
          },
        },
      },
    },
  });
}

// (Sub-table types are exported from their own query files.)
