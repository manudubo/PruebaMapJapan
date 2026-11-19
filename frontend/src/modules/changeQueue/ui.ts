/**
 * The queue's section of the trip page (WP-11), `#change-queue` in trip.html. It is hidden unless there is something to say:
 *
 *   one status line (role=status): "2 changes waiting to send. They go out as soon as you are back online."
 *   Send now / Sign in (one button, which one depends on the state)
 *   one row per change: what it is, its state in words, Discard (and Try again for a refused one)
 *   a "Change in conflict" card for each entry somebody else's edit collided with: both versions, three buttons
 *
 * Words, never colour or a glyph alone; every target 44px; at 195px (200% zoom) the buttons stack; user text goes in with
 * textContent only. The status line is the only place the count is written (principle 9): the Today card and the saved-trip
 * panel do not repeat it.
 */
import '@/i18n/areas/queue';
import '@/styles/change-queue.css';
import { t } from '@/i18n';
import { announceToScreenReader } from '@/modules/utils';
import type { QueueController } from './index';
import type { OutboxEntry } from './outbox';
import { counts, entryText, reasonText, statusText } from './status';

export interface QueueUiOptions {
  root: HTMLElement;
  controller: QueueController;
  /** Called after changes reached the server: the trip on screen is out of date. */
  onSent?: () => void;
  /** Sign in again (the session ended while changes were waiting). */
  signIn: () => void;
  isOnline?: () => boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className: string, onClick: () => void, ariaLabel?: string): HTMLButtonElement {
  const b = el('button', `btn ${className}`, label);
  b.type = 'button';
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', onClick);
  return b;
}

let seq = 0;

function conflictCard(entry: OutboxEntry, controller: QueueController, say: (message: string) => void): HTMLElement {
  const id = `cq-conflict-${++seq}`;
  const card = el('article', 'change-queue-conflict');
  card.setAttribute('role', 'group');
  card.setAttribute('aria-labelledby', `${id}-title`);
  const title = el('h3', 'change-queue-conflict-title', t('queue.conflict.title'));
  title.id = `${id}-title`;
  card.append(title, el('p', 'change-queue-note', t('queue.conflict.intro', { name: entry.name })));

  const versions = el('dl', 'change-queue-versions');
  const empty = t('queue.conflict.empty');
  const theirs = typeof entry.theirs?.fields['notes'] === 'string' ? (entry.theirs.fields['notes'] as string) : '';
  const mine = typeof entry.payload['notes'] === 'string' ? (entry.payload['notes'] as string) : '';
  for (const [label, text] of [[t('queue.conflict.theirs'), theirs], [t('queue.conflict.mine'), mine]] as const) {
    const box = el('div', 'change-queue-version');
    box.append(el('dt', undefined, label), el('dd', undefined, text.trim() === '' ? empty : text));
    versions.append(box);
  }
  card.append(versions);

  const choices: Array<{ choice: 'mine' | 'theirs' | 'both'; label: string; hint: string; done: string }> = [
    { choice: 'mine', label: t('queue.conflict.keepMine'), hint: t('queue.conflict.keepMineHint'), done: t('queue.conflict.resolved') },
    { choice: 'theirs', label: t('queue.conflict.keepTheirs'), hint: t('queue.conflict.keepTheirsHint'), done: t('queue.conflict.dropped') },
    { choice: 'both', label: t('queue.conflict.keepBoth'), hint: t('queue.conflict.keepBothHint'), done: t('queue.conflict.resolved') },
  ];
  const actions = el('div', 'change-queue-choices');
  for (const c of choices) {
    const wrap = el('div', 'change-queue-choice');
    const hintId = `${id}-${c.choice}-hint`;
    const b = button(c.label, c.choice === 'theirs' ? 'btn-secondary' : 'btn-primary', () => {
      void controller.engine.resolve(entry.id, c.choice).then(() => { say(c.done); });
    }, `${c.label}: ${entry.name}`);
    b.setAttribute('aria-describedby', hintId);
    const hint = el('p', 'change-queue-hint', c.hint);
    hint.id = hintId;
    wrap.append(b, hint);
    actions.append(wrap);
  }
  card.append(actions);
  return card;
}

function row(entry: OutboxEntry, controller: QueueController, say: (message: string) => void): HTMLElement {
  const li = el('li', `change-queue-item is-${entry.state}`);
  if (entry.state === 'conflict') {
    li.append(conflictCard(entry, controller, say));
    return li;
  }
  const what = entryText(entry);
  li.append(el('span', 'change-queue-what', what));
  const stateWord = entry.state === 'failed' ? t('queue.state.failed') : t('queue.state.pending');
  li.append(el('span', 'change-queue-state', stateWord));
  if (entry.state === 'failed') li.append(el('p', 'change-queue-note', reasonText(entry)));
  const actions = el('div', 'change-queue-row-actions');
  if (entry.state === 'failed' && entry.error?.status !== 404) {
    actions.append(button(t('queue.retry'), 'btn-secondary', () => { void controller.engine.retry(entry.id); }, `${t('queue.retry')}: ${what}`));
  }
  actions.append(button(t('queue.discard'), 'btn-secondary', () => { void controller.engine.discard(entry.id); }, t('queue.discardLabel', { what })));
  li.append(actions);
  return li;
}

export interface QueueUi {
  destroy(): void;
}

export function mountQueueUi(options: QueueUiOptions): QueueUi {
  const { root, controller } = options;
  const isOnline = options.isOnline ?? ((): boolean => navigator.onLine !== false);
  root.replaceChildren();
  const heading = el('h2', 'sr-only', t('queue.label'));
  const status = el('p', 'change-queue-status');
  status.setAttribute('role', 'status');
  const bar = el('div', 'change-queue-actions');
  const list = el('ul', 'change-queue-list');
  list.setAttribute('aria-label', t('queue.listLabel'));
  root.append(heading, status, bar, list);

  const say = (message: string): void => { announceToScreenReader(message); };
  let signature = '';
  let barKey = '';
  let wasRunning = false;

  const render = (): void => {
    const snapshot = controller.snapshot();
    const text = statusText({ snapshot, online: isOnline(), lost: controller.lost() });
    if (status.textContent !== text) status.textContent = text;
    root.hidden = text === '' && snapshot.entries.length === 0;

    const sig = snapshot.entries.map((e) => `${e.id}:${e.state}:${e.attempts}:${e.ifMatch}`).join('|');
    if (sig !== signature) {
      signature = sig;
      const hadFocus = root.contains(document.activeElement) && document.activeElement !== document.body;
      list.replaceChildren(...snapshot.entries.map((e) => row(e, controller, say)));
      if (hadFocus && !root.contains(document.activeElement)) {
        status.tabIndex = -1;
        status.focus({ preventScroll: true });
      }
    }
    list.hidden = snapshot.entries.length === 0;

    const { pending, failed } = counts(snapshot.entries);
    const online = isOnline();
    const wanted = snapshot.auth && pending > 0 ? 'auth' : pending > 0 || failed > 0 ? `send:${online}:${snapshot.running}` : '';
    if (wanted !== barKey) {
      barKey = wanted;
      bar.replaceChildren();
      if (wanted === 'auth') {
        bar.append(button(t('queue.signIn'), 'btn-primary', options.signIn));
      } else if (wanted !== '') {
        const send = button(t('queue.sendNow'), 'btn-secondary', () => {
          if (!isOnline() || controller.snapshot().running) return;
          void controller.engine.flush({ force: true });
        });
        // aria-disabled, not disabled: it keeps focus, and a tap while offline is explained by the status line above it.
        send.setAttribute('aria-disabled', String(!online || snapshot.running));
        bar.append(send);
      }
    }
    bar.hidden = barKey === '';

    if (wasRunning && !snapshot.running && snapshot.lastSent > 0) options.onSent?.();
    wasRunning = snapshot.running;
  };

  const unsubscribe = controller.engine.subscribe(render);
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
  return {
    destroy() {
      unsubscribe();
      window.removeEventListener('online', render);
      window.removeEventListener('offline', render);
    },
  };
}
