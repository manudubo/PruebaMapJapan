/**
 * The single entry point of the change queue for the trip page (WP-11): one dynamic import, loaded after the trip is on
 * screen, so none of the queue (IndexedDB outbox, sync engine, sheets, the `queue` text area, its styles) is in the page's
 * entry chunk. With the build switch off (changeQueueFlag.ts) the page never imports this file.
 */
import { login } from '@/auth/keycloak';
import type { TodayExtras } from '@/modules/todayExtras';
import { createQueue, type QueueController } from './index';
import { createTodayExtras } from './tools';
import { mountQueueUi } from './ui';

export interface MountOptions {
  /** `#change-queue` of trip.html. */
  root: HTMLElement;
  /** Keycloak subject of the signed-in account. */
  sub: string;
  /** Changes reached the server: the trip on screen is out of date. */
  onSent(): void;
  /** What is waiting changed: the Today card shows it. */
  onChange(): void;
}

export interface QueueHandle {
  controller: QueueController;
  extras: TodayExtras;
  dispose(): void;
}

export async function mountChangeQueue(options: MountOptions): Promise<QueueHandle> {
  const controller = await createQueue({ sub: options.sub });
  const extras = createTodayExtras({ controller, sub: options.sub });
  const ui = mountQueueUi({ root: options.root, controller, onSent: options.onSent, signIn: () => { void login(); } });
  let signature = '';
  const unsubscribe = controller.engine.subscribe((s) => {
    const next = s.entries.map((e) => `${e.id}:${e.state}:${String(e.payload['notes'] ?? '')}`).join('|');
    if (next !== signature) {
      signature = next;
      options.onChange();
    }
  });
  signature = controller.snapshot().entries.map((e) => `${e.id}:${e.state}:${String(e.payload['notes'] ?? '')}`).join('|');
  // What was left from an earlier visit goes out now (or waits for the network, or for a sign-in).
  void controller.engine.flush();
  return {
    controller,
    extras,
    dispose() {
      unsubscribe();
      ui.destroy();
      extras.dispose();
      controller.dispose();
    },
  };
}
