import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { activities, days, destinations, trips } from '../db/schema';
import type { User } from '../db/queries/users';

/**
 * The data export of one account (ACC-01, docs/design/ACCOUNT-DELETION.md section 8; owner decision 4:
 * JSON only, without the share slug).
 *
 * What is in it: the profile the person wrote or the identity provider gave us (e-mail, name, creation time,
 * preferences) and every trip with its destinations, hotel, days and activities, in the order the app
 * shows them. What is deliberately NOT in it: internal ids, the Keycloak id, the security epoch, one-time
 * codes, anything about passwords or passkeys (Keycloak does not release credentials), and the share
 * slug (a capability link: the export says only whether the trip is shared). Everything is selected by the
 * caller's own user id, so another person's rows cannot appear.
 *
 * `version` is bumped on any change to this shape that a reader of old files would notice.
 */
export const EXPORT_FORMAT = 'travelmap-export';
export const EXPORT_VERSION = 1;
/** Above this the export is refused (413): it is a safeguard against an unbounded response, not a limit anyone meets. */
export const MAX_EXPORT_BYTES = 20 * 1024 * 1024;

const num = (v: string | null): number | null => (v === null ? null : Number(v));
const iso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());

export interface ExportedActivity {
  name: string;
  lat: number | null;
  lng: number | null;
  time: string | null;
  notes: string | null;
  is_optional: boolean;
  is_generic: boolean;
  maps_url: string | null;
}
export interface ExportedDay {
  date: string;
  label: string | null;
  color: string | null;
  activities: ExportedActivity[];
}
export interface ExportedDestination {
  city: string;
  country: string;
  start_date: string | null;
  end_date: string | null;
  lat: number | null;
  lng: number | null;
  zoom: number | null;
  hotel: { name: string; lat: number | null; lng: number | null; check_in_date: string | null; check_out_date: string | null; url: string | null } | null;
  days: ExportedDay[];
}
export interface ExportedTrip {
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  countries: string[];
  cover_image_url: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
  destinations: ExportedDestination[];
}
export interface AccountExport {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exported_at: string;
  account: { email: string; name: string; created_at: string; preferences: Record<string, unknown> };
  trips: ExportedTrip[];
}

export async function buildAccountExport(db: Db, user: Pick<User, 'id' | 'email' | 'name' | 'created_at' | 'preferences'>, now: Date = new Date()): Promise<AccountExport> {
  const rows = await db.query.trips.findMany({
    where: eq(trips.user_id, user.id),
    orderBy: [asc(trips.created_at), asc(trips.id)],
    with: {
      destinations: {
        orderBy: [asc(destinations.order_index), asc(destinations.id)],
        with: {
          hotel: true,
          days: {
            orderBy: [asc(days.order_index), asc(days.id)],
            with: { activities: { orderBy: [asc(activities.order_index), asc(activities.id)] } },
          },
        },
      },
    },
  });

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    account: {
      email: user.email,
      name: user.name,
      created_at: iso(user.created_at) as string,
      preferences: user.preferences ?? {},
    },
    trips: rows.map((t) => ({
      name: t.name,
      description: t.description,
      start_date: t.start_date,
      end_date: t.end_date,
      countries: t.countries,
      cover_image_url: t.cover_image_url,
      is_public: t.is_public,
      created_at: iso(t.created_at) as string,
      updated_at: iso(t.updated_at) as string,
      destinations: t.destinations.map((d) => ({
        city: d.city_name,
        country: d.country,
        start_date: d.start_date,
        end_date: d.end_date,
        lat: num(d.lat),
        lng: num(d.lng),
        zoom: d.zoom_level,
        hotel: d.hotel
          ? {
              name: d.hotel.name,
              lat: num(d.hotel.lat),
              lng: num(d.hotel.lng),
              check_in_date: d.hotel.check_in_date,
              check_out_date: d.hotel.check_out_date,
              url: d.hotel.url,
            }
          : null,
        days: d.days.map((day) => ({
          date: day.date,
          label: day.label,
          color: day.color_hex,
          activities: day.activities.map((a) => ({
            name: a.name,
            lat: num(a.lat),
            lng: num(a.lng),
            time: a.time,
            notes: a.notes,
            is_optional: a.is_optional,
            is_generic: a.is_generic,
            maps_url: a.maps_url,
          })),
        })),
      })),
    })),
  };
}
