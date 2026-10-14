import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../index';
import { withConcurrencyRetry } from '../retry';
import { activities } from '../schema';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Activity = typeof activities.$inferSelect;

export type CreateActivityData = {
  name: string;
  time?: string | null;
  lat?: string | null;
  lng?: string | null;
  notes?: string | null;
  is_optional?: boolean;
  is_generic?: boolean;
  maps_url?: string | null;
  order_index?: number;
};

export type UpdateActivityData = Partial<CreateActivityData>;

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Return all activities for a given day, ordered by order_index.
 */
export async function getActivitiesByDay(
  db: Db,
  dayId: number,
): Promise<Activity[]> {
  return db
    .select()
    .from(activities)
    .where(eq(activities.day_id, dayId))
    .orderBy(activities.order_index);
}

/**
 * Create a new activity inside a day.
 */
export async function createActivity(
  db: Db,
  dayId: number,
  data: CreateActivityData,
): Promise<Activity> {
  const [created] = await withConcurrencyRetry('createActivity', () =>
    db
      .insert(activities)
      .values({
        day_id: dayId,
        name: data.name,
        time: data.time ?? null,
        lat: data.lat ?? null,
        lng: data.lng ?? null,
        notes: data.notes ?? null,
        is_optional: data.is_optional ?? false,
        is_generic: data.is_generic ?? false,
        maps_url: data.maps_url ?? null,
        order_index: data.order_index ?? 0,
      })
      .returning(),
  );

  if (!created) throw new Error('createActivity: insert returned no rows');
  return created;
}

/**
 * Update mutable fields on an activity.
 * Returns undefined when the row is gone (e.g. its trip was deleted after
 * the ownership check) — a normal 404, not an exception (M-09).
 */
export async function updateActivity(
  db: Db,
  actId: number,
  data: UpdateActivityData,
): Promise<Activity | undefined> {
  const [updated] = await withConcurrencyRetry('updateActivity', () =>
    db.update(activities).set(data).where(eq(activities.id, actId)).returning(),
  );

  return updated;
}

/**
 * Delete an activity by id.
 */
export async function deleteActivity(db: Db, actId: number): Promise<void> {
  await withConcurrencyRetry('deleteActivity', async () => {
    await db.delete(activities).where(eq(activities.id, actId));
  });
}

/** Thrown when a reorder request does not list the day's activities exactly once. */
export class InvalidActivityOrderError extends Error {
  constructor() {
    super('ordered_ids must list every activity of the day exactly once');
    this.name = 'InvalidActivityOrderError';
  }
}

/**
 * True when `orderedIds` is a permutation of `existingIds`: same size, no
 * duplicates, no foreign ids.
 */
export function isCompleteOrdering(existingIds: number[], orderedIds: number[]): boolean {
  if (orderedIds.length !== existingIds.length) return false;
  const ordered = new Set(orderedIds);
  if (ordered.size !== orderedIds.length) return false;
  return existingIds.every((id) => ordered.has(id));
}

/**
 * Reorder activities within a day.
 *
 * `orderedIds` must contain every activity id that belongs to `dayId`
 * exactly once; otherwise InvalidActivityOrderError is thrown and nothing is
 * written (a partial set would leave duplicate/inconsistent order_index
 * values). Each id receives an order_index equal to its position in the array.
 */
export async function reorderActivities(
  db: Db,
  dayId: number,
  orderedIds: number[],
): Promise<Activity[]> {
  const existing: { id: number }[] = await db
    .select({ id: activities.id })
    .from(activities)
    .where(eq(activities.day_id, dayId));

  if (!isCompleteOrdering(existing.map((r) => r.id), orderedIds)) {
    throw new InvalidActivityOrderError();
  }
  if (orderedIds.length === 0) return [];

  // Build a SQL CASE expression so we can update all rows in a single query.
  // CASE WHEN id = $1 THEN 0 WHEN id = $2 THEN 1 … ELSE order_index END
  const caseWhen = sql.join(
    orderedIds.map((id, index) => sql`WHEN ${activities.id} = ${id} THEN ${index}`),
    sql` `,
  );

  const updated = await withConcurrencyRetry('reorderActivities', () =>
    db
      .update(activities)
      .set({
        order_index: sql`CASE ${caseWhen} ELSE ${activities.order_index} END`,
      })
      .where(and(eq(activities.day_id, dayId), inArray(activities.id, orderedIds)))
      .returning(),
  );

  // Return in the requested order.
  const byId = new Map((updated as Activity[]).map((a) => [a.id, a]));
  return orderedIds.map((id) => byId.get(id)).filter((a): a is Activity => a !== undefined);
}
