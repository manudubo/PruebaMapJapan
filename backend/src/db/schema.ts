import {
  pgTable,
  serial,
  bigserial,
  text,
  varchar,
  boolean,
  integer,
  numeric,
  jsonb,
  timestamp,
  date,
  uniqueIndex,
  index,
  check,
  uuid,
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
    // ACC-01 (0017), the marker between the steps of an account deletion: NULL = a normal account,
    // 'deleting' = accepted and fenced (the data may still exist), 'erased' = the data and the personal
    // fields are gone and only the Keycloak user is left, 'deleted' = done (a placeholder row kept for an
    // hour as a fence against stale tokens, then purged). See account/deletion.ts.
    deletion_state: text('deletion_state').$type<'deleting' | 'erased' | 'deleted'>(),
    deletion_requested_at: timestamp('deletion_requested_at', { withTimezone: true }),
    deletion_attempts: integer('deletion_attempts').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    keycloakIdIdx: uniqueIndex('users_keycloak_id_idx').on(table.keycloak_id),
    deletionStateCheck: check(
      'users_deletion_state_check',
      sql`${table.deletion_state} IS NULL OR ${table.deletion_state} IN ('deleting', 'erased', 'deleted')`,
    ),
    deletionIdx: index('users_deletion_state_idx')
      .on(table.deletion_requested_at)
      .where(sql`${table.deletion_state} IS NOT NULL`),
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
// app_events (0015, APPEV-01): privacy-first product events
//
// A closed set of event types, a timestamp and, at most, a pseudonymous actor
// (HMAC-SHA256 of the Keycloak subject under a server secret, never the id
// itself). Deliberately NOT stored: IP, e-mail, user agent, trip ids, names or
// any free text. The DB enforces both closed shapes (CHECK constraints), so a
// bug in the app cannot widen what is kept. Rows are purged after 90 days.
// ---------------------------------------------------------------------------
export const APP_EVENT_TYPES = [
  'signup_verified',
  'trip_created',
  'trip_shared',
  'trip_deleted',
  'otp_failed',
  'ratelimit',
] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export const appEvents = pgTable(
  'app_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    event_type: text('event_type', { enum: APP_EVENT_TYPES }).notNull(),
    // 64 lower-case hex chars (HMAC-SHA256) or NULL (no secret configured, or an unauthenticated flow).
    actor: varchar('actor', { length: 64 }),
  },
  (table) => ({
    createdIdx: index('app_events_created_idx').on(table.created_at),
    typeCreatedIdx: index('app_events_type_created_idx').on(table.event_type, table.created_at),
    typeCheck: check(
      'app_events_event_type_check',
      sql`${table.event_type} IN ('signup_verified', 'trip_created', 'trip_shared', 'trip_deleted', 'otp_failed', 'ratelimit')`,
    ),
    actorCheck: check('app_events_actor_check', sql`${table.actor} IS NULL OR ${table.actor} ~ '^[0-9a-f]{64}$'`),
  }),
);

// ---------------------------------------------------------------------------
// client_errors (0016, CLIENTERR-01): uncaught browser errors
//
// The one table that holds text written by a browser, so it is separate from app_events and as narrow as it
// can be: a kind, a short message, a truncated stack and the page PATH (the DB refuses '?' and '#'). Nothing
// that identifies a person or a device (no actor, IP, user agent, cookie, token), and the text is scrubbed of
// e-mail addresses, JWTs and one-time codes before it is stored. Purged after 90 days with app_events.
// ---------------------------------------------------------------------------
export const CLIENT_ERROR_KINDS = ['error', 'unhandledrejection'] as const;
export type ClientErrorKind = (typeof CLIENT_ERROR_KINDS)[number];

export const clientErrors = pgTable(
  'client_errors',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    kind: text('kind', { enum: CLIENT_ERROR_KINDS }).notNull(),
    message: varchar('message', { length: 300 }).notNull(),
    stack: varchar('stack', { length: 2000 }),
    path: varchar('path', { length: 200 }).notNull(),
  },
  (table) => ({
    createdIdx: index('client_errors_created_idx').on(table.created_at),
    kindCheck: check('client_errors_kind_check', sql`${table.kind} IN ('error', 'unhandledrejection')`),
    pathCheck: check(
      'client_errors_path_check',
      sql`${table.path} LIKE '/%' AND position('?' in ${table.path}) = 0 AND position('#' in ${table.path}) = 0`,
    ),
  }),
);
