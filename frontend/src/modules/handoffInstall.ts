/**
 * Starts the in-document handoff for the page that is running (modules/appRouter.ts), once per document. Kept apart from
 * the router so the three pages share one list of page modules; each is only imported when a visitor goes there.
 */
import { installAppRouter } from './appRouter';

export function installHandoff(): void {
  installAppRouter({
    load: {
      editor: () => import('@/pages/trip-edit'),
      trip: () => import('@/pages/tripDetail'),
      dashboard: () => import('@/pages/dashboard'),
    },
  });
}
