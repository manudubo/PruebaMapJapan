/**
 * "Add to calendar" panel of the trip page (EXPORT-02).
 *
 * The OWNER gets a compact disclosure: create a private subscription link, then add it to Google Calendar,
 * Apple Calendar / Outlook (or copy it for any other app), reset it, or turn it off. Everyone else who can
 * read the trip (a collaborator, a visitor of a public link) gets only "Download file": the link is the
 * owner's, because holding it shows the whole plan.
 *
 * Accessibility: every state is written in words (never colour or an icon alone), the disclosure button
 * carries aria-expanded/aria-controls, results are announced through the shared live region, and
 * the two destructive choices ask first, inline, with focus moved onto the question's safe button.
 * All text goes in as text nodes (the h() builder), the link is only ever used as an href or a value.
 *
 * The panel talks to the server only when the owner opens it (the state is read on first expand), through
 * the injected `api`, so the unit tests need no network.
 */

import { h } from '@/pages/trip-edit/ui/h';
import type { CalendarApi, CalendarLinkState } from '@/api/calendarApi';
import { CALENDAR_TEXT as T, calendarErrorText, googleSubscribeUrl, isPrivateHost, webcalUrl } from './calendarLink';

export interface CalendarPanelOptions {
  host: HTMLElement;
  tripId: string;
  isOwner: boolean;
  /** The trip has something dated to put in a calendar. */
  hasEvents: boolean;
  api: CalendarApi;
  /** https address of the feed for a server path. */
  feedUrl(path: string): string;
  /** Save the .ics file built in the browser. */
  download(): void;
  announce(message: string): void;
  copy(text: string): Promise<void>;
}

type View =
  | { kind: 'collapsed' }
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  | { kind: 'off' }
  | { kind: 'on'; url: string };

type Confirm = 'reset' | 'off' | null;

function statusOf(err: unknown): number | undefined {
  return (err as { status?: number } | null)?.status;
}

export function mountCalendarPanel(o: CalendarPanelOptions): { destroy(): void } {
  const { host } = o;
  let destroyed = false;
  let view: View = { kind: 'collapsed' };
  let confirm: Confirm = null;
  let busy = false;
  let message = '';
  /** The last state the server confirmed (null until the first answer). */
  let known: View | null = null;
  let focusId: string | null = null;

  const say = (text: string): void => {
    message = text;
    o.announce(text);
  };

  const downloadControl = (): HTMLElement | null =>
    o.hasEvents
      ? h('div', { class: 'calendar-download' },
          h('button', { type: 'button', class: 'btn-link calendar-download-link', id: 'calendar-download', text: T.download, on: { click: () => { o.download(); o.announce(T.downloaded); } }, attrs: { 'aria-describedby': 'calendar-download-help' } }),
          h('span', { class: 'form-hint', id: 'calendar-download-help', text: T.downloadHint }))
      : null;

  // ---- Not the owner: only the one-time file -------------------------------------------------
  if (!o.isOwner) {
    const control = o.hasEvents
      ? h('button', { type: 'button', class: 'btn btn-secondary', id: 'calendar-download', text: 'Add to calendar: download file', on: { click: () => { o.download(); o.announce(T.downloaded); } }, attrs: { 'aria-describedby': 'calendar-download-help' } })
      : null;
    if (!control) return { destroy() {} };
    host.replaceChildren(control, h('span', { class: 'sr-only', id: 'calendar-download-help', text: T.downloadHint }));
    host.hidden = false;
    return { destroy() { host.replaceChildren(); } };
  }

  // ---- Owner ---------------------------------------------------------------------------------
  async function run(action: () => Promise<CalendarLinkState>, done: string, next: (s: CalendarLinkState) => View, after: string): Promise<void> {
    busy = true;
    confirm = null;
    render();
    try {
      const state = await action();
      if (destroyed) return;
      view = next(state);
      known = view;
      say(done);
      focusId = after;
    } catch (err) {
      if (destroyed) return;
      say(calendarErrorText(statusOf(err)));
      focusId = view.kind === 'on' ? 'calendar-reset' : 'calendar-enable';
    } finally {
      busy = false;
      if (!destroyed) render();
    }
  }

  const viewOf = (s: CalendarLinkState): View =>
    s.enabled && s.path ? { kind: 'on', url: o.feedUrl(s.path) } : { kind: 'off' };

  async function load(): Promise<void> {
    view = { kind: 'loading' };
    render();
    try {
      const state = await o.api.get(o.tripId);
      if (destroyed) return;
      view = viewOf(state);
      known = view;
    } catch (err) {
      if (destroyed) return;
      view = { kind: 'failed', text: `${T.loadFailed} ${calendarErrorText(statusOf(err))}` };
    }
    render();
  }

  function toggle(): void {
    if (view.kind === 'collapsed') {
      // Re-open with what is already known; the server is asked only the first time or after a failure.
      if (known) {
        view = known;
        render();
      } else {
        void load();
      }
    } else {
      view = { kind: 'collapsed' };
      confirm = null;
      message = '';
      focusId = 'calendar-toggle';
      render();
    }
  }

  const copyLink = async (url: string): Promise<void> => {
    try {
      await o.copy(url);
      say(T.copied);
    } catch {
      const input = host.querySelector<HTMLInputElement>('#calendar-url');
      input?.focus();
      input?.select();
      say(T.copyFailed);
    }
    render();
  };

  function onBody(): HTMLElement[] {
    if (view.kind !== 'on') return [];
    const url = view.url;
    const parts: HTMLElement[] = [
      h('p', { class: 'calendar-state', id: 'calendar-state', text: T.stateOn }),
      h('div', { class: 'calendar-actions', attrs: { role: 'group', 'aria-label': 'Add the trip to a calendar app' } },
        h('a', { class: 'btn btn-secondary', id: 'calendar-google', href: googleSubscribeUrl(url), target: '_blank', rel: 'noopener noreferrer', attrs: { 'aria-describedby': 'calendar-google-hint' } },
          h('span', { text: T.google })),
        h('span', { class: 'sr-only', id: 'calendar-google-hint', text: T.googleHint }),
        h('a', { class: 'btn btn-secondary', id: 'calendar-webcal', href: webcalUrl(url), attrs: { 'aria-describedby': 'calendar-webcal-hint' } },
          h('span', { text: T.apple })),
        h('span', { class: 'sr-only', id: 'calendar-webcal-hint', text: T.appleHint }),
        h('button', { type: 'button', class: 'btn btn-secondary', id: 'calendar-copy', text: T.copy, on: { click: () => { void copyLink(url); } } })),
      h('div', { class: 'form-group calendar-url-group' },
        h('label', { for: 'calendar-url', text: T.linkLabel }),
        h('input', { type: 'text', id: 'calendar-url', readOnly: true, value: url, autocomplete: 'off', spellcheck: false, attrs: { 'aria-describedby': 'calendar-privacy' }, on: { focus: (e) => (e.target as HTMLInputElement).select() } })),
    ];
    if (isPrivateHost(url)) parts.push(h('p', { class: 'calendar-note calendar-note-warning', id: 'calendar-private-host', text: `Note: ${T.privateHost}` }));
    parts.push(
      h('p', { class: 'form-hint', id: 'calendar-refresh', text: T.refresh }),
      h('p', { class: 'form-hint', id: 'calendar-privacy', text: T.privacy }),
    );
    if (confirm) {
      const isReset = confirm === 'reset';
      const questionId = 'calendar-confirm-text';
      parts.push(
        h('div', { class: 'calendar-confirm', id: 'calendar-confirm', attrs: { role: 'group', 'aria-labelledby': questionId } },
          h('p', { id: questionId, text: isReset ? T.confirmReset : T.confirmOff }),
          h('div', { class: 'calendar-confirm-actions' },
            h('button', { type: 'button', class: 'btn btn-secondary', id: 'calendar-confirm-cancel', text: T.cancel, on: { click: () => { const back = isReset ? 'calendar-reset' : 'calendar-off'; confirm = null; focusId = back; render(); } } }),
            h('button', { type: 'button', class: 'btn btn-danger', id: 'calendar-confirm-yes', text: isReset ? T.confirmYesReset : T.confirmYesOff, disabled: busy,
              on: { click: () => {
                if (isReset) void run(() => o.api.reset(o.tripId), T.resetDone, viewOf, 'calendar-copy');
                else void run(() => o.api.disable(o.tripId), T.offDone, () => ({ kind: 'off' }), 'calendar-enable');
              } } }))),
      );
    } else {
      parts.push(
        h('div', { class: 'calendar-manage' },
          h('button', { type: 'button', class: 'btn btn-secondary btn-small', id: 'calendar-reset', text: T.reset, disabled: busy, on: { click: () => { confirm = 'reset'; focusId = 'calendar-confirm-cancel'; render(); } } }),
          h('button', { type: 'button', class: 'btn btn-secondary btn-small', id: 'calendar-off', text: T.turnOff, disabled: busy, on: { click: () => { confirm = 'off'; focusId = 'calendar-confirm-cancel'; render(); } } })),
      );
    }
    return parts;
  }

  function offBody(): HTMLElement[] {
    return [
      h('p', { class: 'calendar-state', id: 'calendar-state', text: T.stateOff }),
      h('button', { type: 'button', class: 'btn btn-primary', id: 'calendar-enable', text: T.enable, disabled: busy || !o.hasEvents,
        on: { click: () => { void run(() => o.api.enable(o.tripId), T.enabledDone, viewOf, 'calendar-google'); } } }),
      h('p', { class: 'form-hint', id: 'calendar-privacy', text: T.privacy }),
    ];
  }

  function render(): void {
    if (destroyed) return;
    const open = view.kind !== 'collapsed';
    const toggleBtn = h('button', { type: 'button', class: 'btn btn-secondary calendar-toggle', id: 'calendar-toggle',
      attrs: { 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'calendar-body' }, on: { click: toggle } },
      h('span', { text: T.toggle }));

    const body = h('div', { class: 'calendar-body', id: 'calendar-body', hidden: !open });
    if (open) {
      const children: Array<HTMLElement | null> = [];
      children.push(h('p', { class: 'form-hint', id: 'calendar-intro', text: T.intro }));
      children.push(h('p', { class: 'form-hint', id: 'calendar-contents', text: T.contents }));
      if (!o.hasEvents) children.push(h('p', { class: 'calendar-note', id: 'calendar-empty', text: 'Note: this trip has no dated activities, hotel dates or stays yet, so a calendar would stay empty.' }));
      if (view.kind === 'loading') {
        children.push(h('p', { class: 'calendar-state', id: 'calendar-loading', text: `${T.loading}…`, attrs: { role: 'status' } }));
      } else if (view.kind === 'failed') {
        children.push(
          h('p', { class: 'calendar-note', id: 'calendar-error', text: view.text, attrs: { role: 'alert' } }),
          h('button', { type: 'button', class: 'btn btn-secondary', id: 'calendar-retry', text: T.retry, on: { click: () => { void load(); } } }));
      } else if (view.kind === 'on') {
        children.push(...onBody());
      } else if (view.kind === 'off') {
        children.push(...offBody());
      }
      // The last result in words, for people who do not hear the live region and for the record on screen.
      children.push(h('p', { class: 'form-hint calendar-message', id: 'calendar-message', text: message }));
      children.push(downloadControl());
      body.append(...children.filter((c): c is HTMLElement => c !== null));
    }

    host.replaceChildren(toggleBtn, body);
    host.hidden = false;
    if (focusId) {
      const el = host.querySelector<HTMLElement>(`#${focusId}`);
      focusId = null;
      el?.focus();
    }
  }

  render();
  return { destroy() { destroyed = true; host.replaceChildren(); } };
}
