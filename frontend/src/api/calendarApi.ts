/**
 * The calendar subscription link of a trip (EXPORT-02), owner only. A separate file so the shared client
 * stays untouched; it reuses the client's request(): auth header, 401 handling, ApiError.
 *
 * The server answers with a PATH (`/api/calendar/<token>.ics`); the address a calendar app needs is that
 * path on the API's own origin, which only apiUrl() knows (a root-relative VITE_API_URL, GitHub Pages and
 * the same-origin hosting all differ).
 */

import { apiUrl, request } from './client';

export interface CalendarLinkState {
  enabled: boolean;
  /** `/api/calendar/<token>.ics`; present only while the link is on. */
  path?: string;
  created_at?: string;
  rotated_at?: string;
}

export interface CalendarApi {
  get(tripId: string): Promise<CalendarLinkState>;
  /** Turn the link on; when it is already on, the same link comes back. */
  enable(tripId: string): Promise<CalendarLinkState>;
  /** Issue a new link; the old one stops working at once. */
  reset(tripId: string): Promise<CalendarLinkState>;
  /** Turn the link off; it stops working at once. */
  disable(tripId: string): Promise<CalendarLinkState>;
}

const t = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/calendar`;

export const realCalendarApi: CalendarApi = {
  get: (tripId) => request<CalendarLinkState>(t(tripId)),
  enable: (tripId) => request<CalendarLinkState>(t(tripId), { method: 'POST' }),
  reset: (tripId) => request<CalendarLinkState>(`${t(tripId)}/reset`, { method: 'POST' }),
  disable: (tripId) => request<CalendarLinkState>(t(tripId), { method: 'DELETE' }),
};

/** The https address of the feed for a server path (`/api/calendar/<token>.ics`). */
export function calendarFeedUrl(path: string): string {
  return apiUrl(path.replace(/^\/api(?=\/)/, ''));
}
