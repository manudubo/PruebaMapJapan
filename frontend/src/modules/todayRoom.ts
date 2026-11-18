/**
 * WP-01 (D-01): the dashboard holds room for its "Upcoming" / "In progress" card until the trips answer, so the cards
 * below do not jump down when it arrives. Not every account has such a card (only past trips, no trips): for those
 * the room is released at once, from the inline script at the end of dashboard.html, because the last answer in this
 * browser said "no card".
 *
 * `TODAY_ROOM_KEY` holds "1" (the last list showed the card) or "0" (it did not); absent means "unknown", which keeps
 * the room (most trips are upcoming ones). It is a rendering hint only: it holds no account data, it is read before
 * any answer, and a wrong guess costs one shift, never a wrong screen. The inline script in dashboard.html repeats
 * the key (frontend/tests/dashboard-skeleton.test.ts keeps both equal).
 */
export const TODAY_ROOM_KEY = 'travelmap.dash.today';

/** Remember whether the list just drawn showed the card. Storage may be blocked: then nothing is remembered. */
export function rememberTodayRoom(hasCard: boolean): void {
  try {
    window.localStorage.setItem(TODAY_ROOM_KEY, hasCard ? '1' : '0');
  } catch {
    /* blocked storage: the room is kept next time, as for a first visit */
  }
}
