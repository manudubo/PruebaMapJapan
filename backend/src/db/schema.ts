import {
  pgTable,
  serial,
  text,
  varchar,
  boolean,
  integer,
  numeric,
  jsonb,
  timestamp,
  date,
  uniqueIndex,
  unique,
  index,
  check,
  foreignKey,
  uuid,
  char,
  bigint,
  primaryKey,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// DATA-03: last line of defence for coordinates. NULL passes (no pin);
// NaN fails (Postgres orders NaN above every number).
function latLngRange(name: string, lat: AnyPgColumn, lng: AnyPgColumn) {
  return check(name, sql`${lat} BETWEEN -90 AND 90 AND ${lng} BETWEEN -180 AND 180`);
}

// ---------------------------------------------------------------------------
// users
// ---------------------------------------------------------------------------
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    keycloak_id: varchar('keycloak_id', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    avatar_url: text('avatar_url'),
    preferences: jsonb('preferences').$type<Record<string, unknown>>().default({}),
    // Set once the user proves they own `email` (sign-up OTP / recovery).
    // NULL = not proven here; the Keycloak token may still say verified.
    email_verified_at: timestamp('email_verified_at', { withTimezone: true }),
    // Security epoch (RI-01): tokens issued before this instant are refused. NULL = none. Set on recovery.
    tokens_valid_after: timestamp('tokens_valid_after', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    keycloakIdIdx: uniqueIndex('users_keycloak_id_idx').on(table.keycloak_id),
    // DATA-02: one account per email (case-insensitive), enforced by the DB
    // and not only upstream by Keycloak. '' (token without an email claim)
    // is exempt so several such users can coexist.
    emailUniqueIdx: uniqueIndex('users_email_unique_idx')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.email} <> ''`),
  }),
);

export const usersRelations = relations(users, ({ many }) => ({
  trips: many(trips),
}));

// ---------------------------------------------------------------------------
// trips
// ---------------------------------------------------------------------------
export const trips = pgTable(
  'trips',
  {
    id: serial('id').primaryKey(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    start_date: date('start_date'),
    end_date: date('end_date'),
    cover_image_url: text('cover_image_url'),
    is_public: boolean('is_public').notNull().default(false),
    // ISO 3166-1 alpha-2 codes chosen by the owner (0014); empty = derive from the destinations.
    countries: text('countries').array().notNull().default(sql`'{}'::text[]`),
    public_slug: uuid('public_slug').$defaultFn(() => crypto.randomUUID()),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    publicSlugIdx: uniqueIndex('trips_public_slug_idx').on(table.public_slug),
  }),
);

export const tripsRelations = relations(trips, ({ one, many }) => ({
  user: one(users, {
    fields: [trips.user_id],
    references: [users.id],
  }),
  destinations: many(destinations),
  transits: many(transits),
  collaborators: many(tripCollaborators),
}));

// ---------------------------------------------------------------------------
// trip_collaborators (0017) — people other than the owner who work on a trip
// ---------------------------------------------------------------------------
// The owner stays `trips.user_id` and has no row here. `role` is text + CHECK so a new role is a
// migration plus one entry in db/queries/access.ts; `status` 'pending' = invited, 'accepted' = member
// (a decline deletes the row).
export const tripCollaborators = pgTable(
  'trip_collaborators',
  {
    id: serial('id').primaryKey(),
    trip_id: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<'viewer' | 'editor'>().notNull(),
    invited_by: integer('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').$type<'pending' | 'accepted'>().notNull().default('pending'),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    accepted_at: timestamp('accepted_at', { withTimezone: true }),
  },
  (table) => ({
    roleCheck: check('trip_collaborators_role_check', sql`${table.role} IN ('viewer', 'editor')`),
    statusCheck: check('trip_collaborators_status_check', sql`${table.status} IN ('pending', 'accepted')`),
    tripUserUnique: unique('trip_collaborators_trip_user_unique').on(table.trip_id, table.user_id),
    userStatusIdx: index('trip_collaborators_user_status_idx').on(table.user_id, table.status),
    invitedByIdx: index('trip_collaborators_invited_by_idx').on(table.invited_by, table.created_at),
  }),
);

export const tripCollaboratorsRelations = relations(tripCollaborators, ({ one }) => ({
  trip: one(trips, { fields: [tripCollaborators.trip_id], references: [trips.id] }),
  user: one(users, { fields: [tripCollaborators.user_id], references: [users.id] }),
}));

// ---------------------------------------------------------------------------
// destinations
// ---------------------------------------------------------------------------
export const destinations = pgTable(
  'destinations',
  {
    id: serial('id').primaryKey(),
    trip_id: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    city_name: varchar('city_name', { length: 255 }).notNull(),
    country: varchar('country', { length: 100 }).notNull(),
    start_date: date('start_date'),
    end_date: date('end_date'),
    lat: numeric('lat', { precision: 10, scale: 7 }),
    lng: numeric('lng', { precision: 10, scale: 7 }),
    zoom_level: integer('zoom_level').default(12),
    order_index: integer('order_index').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    latLngRange: latLngRange('destinations_lat_lng_range', table.lat, table.lng),
    // Target of transits' composite foreign keys (0015).
    tripIdIdIdx: uniqueIndex('destinations_trip_id_id_idx').on(table.trip_id, table.id),
  }),
);

export const destinationsRelations = relations(destinations, ({ one, many }) => ({
  trip: one(trips, {
    fields: [destinations.trip_id],
    references: [trips.id],
  }),
  hotel: one(hotels, {
    fields: [destinations.id],
    references: [hotels.destination_id],
  }),
  days: many(days),
}));

// ---------------------------------------------------------------------------
// hotels
// ---------------------------------------------------------------------------
export const hotels = pgTable(
  'hotels',
  {
    id: serial('id').primaryKey(),
    destination_id: integer('destination_id')
      .notNull()
      .references(() => destinations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    lat: numeric('lat', { precision: 10, scale: 7 }),
    lng: numeric('lng', { precision: 10, scale: 7 }),
    check_in_date: date('check_in_date'),
    check_out_date: date('check_out_date'),
    url: text('url'),
  },
  (table) => ({
    latLngRange: latLngRange('hotels_lat_lng_range', table.lat, table.lng),
    // One hotel per destination, enforced by the DB so concurrent PUTs cannot
    // leave duplicates (the relation is declared one-to-one).
    destinationIdx: uniqueIndex('hotels_destination_id_idx').on(table.destination_id),
  }),
);

export const hotelsRelations = relations(hotels, ({ one }) => ({
  destination: one(destinations, {
    fields: [hotels.destination_id],
    references: [destinations.id],
  }),
}));

// ---------------------------------------------------------------------------
// days
// ---------------------------------------------------------------------------
export const days = pgTable('days', {
  id: serial('id').primaryKey(),
  destination_id: integer('destination_id')
    .notNull()
    .references(() => destinations.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  label: varchar('label', { length: 255 }),
  color_hex: varchar('color_hex', { length: 7 }),
  order_index: integer('order_index').notNull().default(0),
});

export const daysRelations = relations(days, ({ one, many }) => ({
  destination: one(destinations, {
    fields: [days.destination_id],
    references: [destinations.id],
  }),
  activities: many(activities),
}));

// ---------------------------------------------------------------------------
// activities
// ---------------------------------------------------------------------------
export const activities = pgTable(
  'activities',
  {
    id: serial('id').primaryKey(),
    day_id: integer('day_id')
      .notNull()
      .references(() => days.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    lat: numeric('lat', { precision: 10, scale: 7 }),
    lng: numeric('lng', { precision: 10, scale: 7 }),
    notes: text('notes'),
    is_optional: boolean('is_optional').notNull().default(false),
    is_generic: boolean('is_generic').notNull().default(false),
    maps_url: text('maps_url'),
    order_index: integer('order_index').notNull().default(0),
    time: text('time'),
  },
  (table) => ({
    latLngRange: latLngRange('activities_lat_lng_range', table.lat, table.lng),
  }),
);

export const activitiesRelations = relations(activities, ({ one }) => ({
  day: one(days, {
    fields: [activities.day_id],
    references: [days.id],
  }),
}));

// ---------------------------------------------------------------------------
// transits (0015): a leg between two stops of one trip
// ---------------------------------------------------------------------------
export const TRANSIT_MODES = ['flight', 'train', 'bus', 'car', 'ferry', 'other'] as const;
export type TransitMode = (typeof TRANSIT_MODES)[number];

export const transits = pgTable(
  'transits',
  {
    id: serial('id').primaryKey(),
    trip_id: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    from_destination_id: integer('from_destination_id').notNull(),
    to_destination_id: integer('to_destination_id').notNull(),
    mode: text('mode').$type<TransitMode>().notNull(),
    carrier: varchar('carrier', { length: 100 }),
    number: varchar('number', { length: 40 }),
    from_place: varchar('from_place', { length: 255 }),
    to_place: varchar('to_place', { length: 255 }),
    // Wall-clock time at the place (no time zone), 'YYYY-MM-DD HH:MM:SS' when read.
    depart_at: timestamp('depart_at', { mode: 'string' }),
    arrive_at: timestamp('arrive_at', { mode: 'string' }),
    // User data (booking reference): never logged, not in the public payload.
    reference_code: varchar('reference_code', { length: 64 }),
    notes: text('notes'),
    order_index: integer('order_index').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // The stops must belong to the leg's own trip (the target is destinations_trip_id_id_idx).
    fromStop: foreignKey({
      name: 'transits_from_stop_fk',
      columns: [table.trip_id, table.from_destination_id],
      foreignColumns: [destinations.trip_id, destinations.id],
    }).onDelete('cascade'),
    toStop: foreignKey({
      name: 'transits_to_stop_fk',
      columns: [table.trip_id, table.to_destination_id],
      foreignColumns: [destinations.trip_id, destinations.id],
    }).onDelete('cascade'),
    tripIdx: index('transits_trip_id_idx').on(table.trip_id, table.order_index, table.id),
    modeCheck: check('transits_mode_check', sql`${table.mode} IN ('flight', 'train', 'bus', 'car', 'ferry', 'other')`),
    distinctStops: check('transits_distinct_stops_check', sql`${table.from_destination_id} <> ${table.to_destination_id}`),
    timesOrder: check(
      'transits_times_order_check',
      sql`${table.depart_at} IS NULL OR ${table.arrive_at} IS NULL OR ${table.arrive_at} >= ${table.depart_at}`,
    ),
    notesLength: check('transits_notes_length_check', sql`${table.notes} IS NULL OR char_length(${table.notes}) <= 2000`),
  }),
);

export const transitsRelations = relations(transits, ({ one }) => ({
  trip: one(trips, { fields: [transits.trip_id], references: [trips.id] }),
}));

// ---------------------------------------------------------------------------
// email_otp_codes
// ---------------------------------------------------------------------------
export const emailOtpCodes = pgTable(
  'email_otp_codes',
  {
    id: serial('id').primaryKey(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    code_hash: text('code_hash').notNull(),
    expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
    used_at: timestamp('used_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    // What the code may be used for: a code issued for one flow never
    // verifies another (CHECK in migration 0011).
    purpose: text('purpose').$type<'login' | 'email_verify' | 'recovery' | 'password_change'>().notNull().default('login'),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // DATA-01: every OTP lookup filters by user_id + expires_at (was a full scan).
    userExpiresIdx: index('email_otp_codes_user_id_expires_at_idx').on(
      table.user_id,
      table.expires_at,
    ),
  }),
);

// ---------------------------------------------------------------------------
// Trip budget (0016): owner-only, never part of the public share payload.
// Money is an integer in the currency's minor unit (see migration 0016).
// ---------------------------------------------------------------------------
export const EXPENSE_KINDS = ['planned', 'actual'] as const;
export const EXPENSE_CATEGORIES = ['lodging', 'transport', 'food', 'leisure', 'other'] as const;

export const tripBudgets = pgTable('trip_budgets', {
  trip_id: integer('trip_id')
    .primaryKey()
    .references(() => trips.id, { onDelete: 'cascade' }),
  base_currency: char('base_currency', { length: 3 }).notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tripExpenses = pgTable(
  'trip_expenses',
  {
    id: serial('id').primaryKey(),
    trip_id: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<(typeof EXPENSE_KINDS)[number]>().notNull(),
    category: text('category').$type<(typeof EXPENSE_CATEGORIES)[number]>().notNull(),
    description: varchar('description', { length: 255 }).notNull(),
    // Below 1e12 (CHECK), so it is an exact JS number.
    amount_minor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    paid_on: date('paid_on'),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tripIdx: index('trip_expenses_trip_idx').on(table.trip_id),
  }),
);

export const tripFxRates = pgTable(
  'trip_fx_rates',
  {
    trip_id: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    currency: char('currency', { length: 3 }).notNull(),
    // Base-currency units per one major unit of `currency`, times 1e8.
    rate_e8: bigint('rate_e8', { mode: 'number' }).notNull(),
    as_of: date('as_of').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.trip_id, table.currency] }),
  }),
);
