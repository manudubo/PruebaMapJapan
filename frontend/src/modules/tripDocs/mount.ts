/**
 * The single entry point of the trip documents for the trip page (WP-19): one dynamic import, loaded after the trip is on screen,
 * so none of it (IndexedDB stores, the viewer, the `tripDocs` text area, its styles) is in the page's entry chunk. With the build
 * switch off (modules/tripDocsFlag.ts) or on a public link the page never imports this file.
 *
 * Mounted again for the same trip (a stored copy replaced by the server's answer, a retry), it keeps the state and only takes
 * the fresher trip, so the days offered stay right and nothing the person is doing is redrawn.
 */
import type { ApiTrip } from '@/types';
import type { TodayExtras } from '@/modules/todayExtras';
import { createDocsController, type DocsController } from './controller';
import { docsStore } from './store';
import { withDocuments } from './today';
import { mountDocsView, type DocsView } from './view';
import { openDocument } from './viewer';
import { appDbOpener } from '@/modules/offlineTrip/store';

export interface DocsMountOptions {
  /** `#trip-docs` of trip.html. */
  root: HTMLElement;
  /** Keycloak subject of the signed-in account. */
  sub: string;
  trip: ApiTrip;
  /** What the Today card shows changed (the number of documents, a day): draw it again. */
  onChange(): void;
}

export interface DocsHandle {
  /** The extras of the Today card with the Documents entry added to `base` (the change queue's quick actions, if any). */
  extras(base?: TodayExtras): TodayExtras | undefined;
  dispose(): void;
}

interface Mounted {
  sub: string;
  tripId: string;
  controller: DocsController;
  view: DocsView;
  handle: DocsHandle;
  options: { onChange(): void };
}

let current: Mounted | null = null;

export async function mountTripDocs(options: DocsMountOptions): Promise<DocsHandle> {
  const tripId = String(options.trip.id);
  if (current && current.sub === options.sub && current.tripId === tripId) {
    current.view.setTrip(options.trip);
    current.options.onChange = options.onChange;
    return current.handle;
  }
  current?.handle.dispose();

  const controller = createDocsController({
    store: docsStore(),
    sub: options.sub,
    tripId,
    onDropped: (listener) => { appDbOpener().onDropped(listener); },
  });
  const hooks = { onChange: options.onChange };
  const view = mountDocsView({ root: options.root, controller, trip: options.trip });
  const open = (doc: Parameters<typeof openDocument>[0], opener: HTMLElement, report: (message: string) => void): void => {
    void openDocument(doc, { getBlob: (key) => controller.blob(key), onError: report, opener });
  };
  const handle: DocsHandle = {
    extras: (base) => withDocuments(base, { controller, open }),
    dispose() {
      unsubscribe();
      controller.dispose();
      view.destroy();
      if (current?.handle === handle) current = null;
    },
  };
  let signature = '';
  const unsubscribe = controller.subscribe(() => {
    const snap = controller.snapshot();
    const next = snap.docs.map((d) => `${d.key}:${d.day ?? ''}`).join('|');
    if (snap.status === 'ready' && next !== signature) {
      signature = next;
      hooks.onChange();
    }
  });
  current = { sub: options.sub, tripId, controller, view, handle, options: hooks };

  await controller.load();
  options.root.hidden = false;
  return handle;
}

/** Test hook. */
export function resetTripDocs(): void {
  current?.handle.dispose();
  current = null;
}
