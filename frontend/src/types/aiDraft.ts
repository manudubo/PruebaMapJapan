/**
 * The shape of a trip drafted by the AI planner (body of POST /api/trips/import). Kept apart from modules/ai/draft.ts so
 * the API client can name the type without pulling the planner's checks into every page.
 */

export interface DraftActivity {
  name: string;
  time: string | null;
  notes: string | null;
  is_optional: boolean;
  lat: number | null;
  lng: number | null;
}

export interface DraftDay {
  date: string;
  label: string | null;
  activities: DraftActivity[];
}

export interface DraftHotel {
  name: string;
  lat: number | null;
  lng: number | null;
}

export interface DraftDestination {
  city_name: string;
  country: string;
  start_date: string | null;
  end_date: string | null;
  lat: number | null;
  lng: number | null;
  hotel: DraftHotel | null;
  days: DraftDay[];
}

/** Body of POST /api/trips/import. */
export interface TripDraft {
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  countries: string[];
  destinations: DraftDestination[];
}
