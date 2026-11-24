/**
 * The Documents section of the trip page (WP-19), at the end of the page next to "Use it without a connection". One section, each
 * action once: Add document (one file picker: on iOS it offers Photo Library, Take Photo and Choose File), Open on each row,
 * Details on each row (a sheet with the name, the day, Save and Remove). Remove has no confirmation for a single document: it
 * says what happened and offers Undo. The sign-in, the viewer and the Today entry live in other files of this folder.
 *
 * Words for every state (never colour or a glyph alone): empty, list, adding, added, removed with Undo, each error with what to
 * do, "this phone removed your documents", whether the browser promised to keep them. Status goes to a live region.
 */
import '@/i18n/areas/tripDocs';
import '@/styles/trip-docs.css';
import { plural, t } from '@/i18n';
import { formatDay } from '@/i18n/format';
import { openSheet } from '@/modules/sheet';
import { sizeText } from '@/modules/offlineTrip/age';
import type { ApiTrip } from '@/types';
import type { DocsController, DocsSnapshot } from './controller';
import { MAX_ACCOUNT_BYTES, MAX_FILE_BYTES, MAX_LABEL, MAX_TRIP_BYTES, type DocErrorKind, type DocMeta } from './store';
import { openDocument } from './viewer';

export interface TripDay {
  /** `YYYY-MM-DD` */
  date: string;
  city: string;
}

/** The dated days of a trip, in date order, one per date (the choices of "Day of the trip"). */
export function tripDays(trip: Pick<ApiTrip, 'destinations'>): TripDay[] {
  const seen = new Map<string, string>();
  for (const dest of trip.destinations ?? []) {
    for (const day of dest.days ?? []) {
      const date = typeof day.date === 'string' ? day.date.slice(0, 10) : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !seen.has(date)) seen.set(date, dest.city_name);
    }
  }
  return [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([date, city]) => ({ date, city }));
}

export const DAY_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };

export function dayText(iso: string): string {
  return formatDay(iso, DAY_FORMAT) || iso;
}

/** "Image, 1.2 MB, Mon, Feb 12" (the day only when there is one). */
export function metaText(doc: DocMeta): string {
  const kind = doc.kind === 'pdf' ? t('docs.kind.pdf') : t('docs.kind.image');
  const size = sizeText(doc.size);
  return doc.day ? t('docs.row.metaDay', { kind, size, day: dayText(doc.day) }) : t('docs.row.meta', { kind, size });
}

const KEEP_KEYS = {
  granted: 'docs.keep.granted',
  denied: 'docs.keep.denied',
  unsupported: 'docs.keep.unsupported',
} as const;

const ERROR_KEYS = {
  type: 'docs.error.type',
  empty: 'docs.error.empty',
  file: 'docs.error.file',
  trip: 'docs.error.trip',
  account: 'docs.error.account',
  quota: 'docs.error.quota',
  unavailable: 'docs.error.unavailable',
  unreadable: 'docs.error.unreadable',
  failed: 'docs.error.failed',
} as const satisfies Record<DocErrorKind, `docs.error.${string}`>;

/** The sentence for a refused file, with the caps said in plain words. */
export function errorText(kind: DocErrorKind, name: string): string {
  return t(ERROR_KEYS[kind], {
    name: name || t('docs.title'),
    file: sizeText(MAX_FILE_BYTES),
    trip: sizeText(MAX_TRIP_BYTES),
    account: sizeText(MAX_ACCOUNT_BYTES),
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el('button', `btn ${className}`, label);
  b.type = 'button';
  b.addEventListener('click', () => { onClick(b); });
  return b;
}

type Notice = { kind: 'added'; n: number } | { kind: 'removed' | 'restored' | 'saved'; name: string } | null;

export interface DocsView {
  setTrip(trip: ApiTrip): void;
  destroy(): void;
}

export function mountDocsView(options: { root: HTMLElement; controller: DocsController; trip: ApiTrip }): DocsView {
  const { root, controller } = options;
  let trip = options.trip;
  let notice: Notice = null;
  let errors: string[] = [];
  let adding = false;

  root.replaceChildren();
  const heading = el('h2', undefined, t('docs.title'));
  heading.id = 'trip-docs-title';
  root.setAttribute('aria-labelledby', 'trip-docs-title');
  const privacy = el('p', 'trip-docs-privacy', t('docs.privacy'));
  const intro = el('p', 'trip-docs-intro', t('docs.intro'));
  const status = el('p', 'trip-docs-status');
  status.id = 'trip-docs-status';
  status.setAttribute('role', 'status');
  const errorBox = el('div', 'trip-docs-error');
  errorBox.id = 'trip-docs-error';
  errorBox.setAttribute('role', 'alert');
  const empty = el('p', 'trip-docs-empty', t('docs.empty'));
  const list = el('ul', 'trip-docs-list');
  list.setAttribute('aria-label', t('docs.listLabel'));
  const actions = el('div', 'trip-docs-actions');
  const input = el('input');
  input.type = 'file';
  input.accept = 'image/*,application/pdf'; // no `capture`: iOS then offers Photo Library, Take Photo and Choose File
  input.multiple = true;
  input.hidden = true;
  input.id = 'trip-docs-input';
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  const add = button(t('docs.add'), 'btn-primary trip-docs-add', () => { if (!adding) input.click(); });
  add.id = 'trip-docs-add';
  const undo = button(t('docs.undo'), 'btn-secondary trip-docs-undo', () => { void onUndo(); });
  undo.id = 'trip-docs-undo';
  undo.hidden = true;
  actions.append(add, undo);
  const usage = el('p', 'trip-docs-usage');
  const keep = el('p', 'trip-docs-keep');
  root.append(heading, privacy, intro, status, errorBox, empty, list, actions, input, usage, keep);

  const say = (n: Notice): string => {
    if (!n) return '';
    if (n.kind === 'added') return plural('docs.added', n.n);
    return t(n.kind === 'removed' ? 'docs.removed' : n.kind === 'restored' ? 'docs.restored' : 'docs.edit.saved', { name: n.name });
  };

  function statusText(s: DocsSnapshot): string {
    if (adding) return t('docs.adding');
    if (s.status === 'unavailable') return t('docs.unavailable');
    if (s.lost > 0) return t('docs.lost');
    return say(notice);
  }

  function render(): void {
    const s = controller.snapshot();
    const focused = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = focused?.dataset['docKey'];
    const focusAct = focused?.dataset['docAct'];

    const text = statusText(s);
    if (status.textContent !== text) status.textContent = text;
    errorBox.replaceChildren(...errors.map((m) => el('p', undefined, m)));

    const has = s.docs.length > 0;
    intro.hidden = has || s.status === 'unavailable';
    empty.hidden = has || s.status !== 'ready';
    list.hidden = !has;
    add.hidden = s.status === 'unavailable';
    add.setAttribute('aria-disabled', String(adding));
    add.setAttribute('aria-busy', String(adding));
    add.textContent = adding ? t('docs.adding') : t('docs.add');
    undo.hidden = !s.removed;
    undo.textContent = t('docs.undo');

    list.replaceChildren(...s.docs.map(rowFor));
    usage.hidden = !has;
    usage.textContent = has
      ? t('docs.usage', { trip: sizeText(s.trip.bytes), tripMax: sizeText(MAX_TRIP_BYTES), account: sizeText(s.account.bytes), accountMax: sizeText(MAX_ACCOUNT_BYTES) })
      : '';
    keep.hidden = !has;
    keep.textContent = has ? [s.keep === 'unknown' ? '' : t(KEEP_KEYS[s.keep]), t('docs.keepNote')].filter(Boolean).join(' ') : '';

    if (focusKey) {
      const again = [...root.querySelectorAll<HTMLElement>('[data-doc-key]')].find((n) => n.dataset['docKey'] === focusKey && n.dataset['docAct'] === focusAct);
      if (again && again !== document.activeElement) again.focus({ preventScroll: true });
    }
  }

  function rowFor(doc: DocMeta): HTMLElement {
    const li = el('li', 'trip-docs-row');
    const open = el('button', 'btn btn-secondary trip-docs-open');
    open.type = 'button';
    open.dataset['docKey'] = doc.key;
    open.dataset['docAct'] = 'open';
    open.append(el('span', 'trip-docs-label', doc.label), el('span', 'trip-docs-meta', metaText(doc)));
    // The tap that asks for the file also asks for the window of a PDF: openDocument must run inside this handler.
    open.addEventListener('click', () => { void show(doc, open); });
    const details = el('button', 'btn btn-secondary trip-docs-details', t('docs.row.details'));
    details.type = 'button';
    details.dataset['docKey'] = doc.key;
    details.dataset['docAct'] = 'details';
    details.setAttribute('aria-label', t('docs.row.detailsLabel', { name: doc.label }));
    details.addEventListener('click', () => { openDetails(doc, details); });
    li.append(open, details);
    return li;
  }

  function show(doc: DocMeta, opener: HTMLElement): Promise<void> {
    return openDocument(doc, { getBlob: (key) => controller.blob(key), onError: (m) => { errors = [m]; render(); }, opener });
  }

  function openDetails(doc: DocMeta, opener: HTMLElement): void {
    const name = el('input');
    name.type = 'text';
    name.id = 'trip-docs-name';
    name.value = doc.label;
    name.maxLength = MAX_LABEL;
    name.autocomplete = 'off';
    const nameLabel = el('label', undefined, t('docs.edit.name'));
    nameLabel.htmlFor = name.id;
    const day = el('select');
    day.id = 'trip-docs-day';
    const dayLabel = el('label', undefined, t('docs.edit.day'));
    dayLabel.htmlFor = day.id;
    const none = el('option', undefined, t('docs.edit.noDay'));
    none.value = '';
    day.append(none);
    const days = tripDays(trip);
    if (doc.day && !days.some((d) => d.date === doc.day)) days.push({ date: doc.day, city: '' }); // a day the trip no longer has stays selectable
    for (const d of days) {
      const option = el('option', undefined, d.city ? `${dayText(d.date)} - ${d.city}` : dayText(d.date));
      option.value = d.date;
      day.append(option);
    }
    day.value = doc.day ?? '';
    const body = el('div', 'td-form');
    const g1 = el('div', 'form-group');
    g1.append(nameLabel, name);
    const g2 = el('div', 'form-group');
    g2.append(dayLabel, day);
    body.append(el('p', 'td-note', metaText(doc)), g1, g2);

    const remove = button(t('docs.edit.remove'), 'btn-secondary td-remove', () => { sheet.close(); void onRemove(doc); });
    const save = button(t('docs.edit.save'), 'btn-primary', () => {
      sheet.close();
      void onSave(doc, name.value, day.value || null);
    });
    const footer = el('div', 'td-footer');
    footer.append(remove, save);
    const sheet = openSheet({ title: t('docs.edit.title'), body, footer, opener, initialFocus: () => name, className: 'td-sheet' });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
  }

  async function onSave(doc: DocMeta, label: string, day: string | null): Promise<void> {
    errors = [];
    try {
      const next = await controller.update(doc.key, { label, day });
      notice = { kind: 'saved', name: next?.label ?? doc.label };
    } catch {
      errors = [t('docs.error.update')];
    }
    render();
  }

  async function onRemove(doc: DocMeta): Promise<void> {
    errors = [];
    try {
      await controller.remove(doc.key);
      notice = { kind: 'removed', name: doc.label };
    } catch {
      errors = [t('docs.error.update')];
    }
    render();
    (undo.hidden ? add : undo).focus({ preventScroll: true });
  }

  async function onUndo(): Promise<void> {
    const removed = controller.snapshot().removed;
    errors = [];
    try {
      const back = await controller.undo();
      if (back) notice = { kind: 'restored', name: back.label };
    } catch (err) {
      const kind = (err as { kind?: DocErrorKind }).kind;
      errors = [kind === 'trip' || kind === 'account' || kind === 'quota' ? errorText(kind, removed?.label ?? '') : t('docs.error.undo')];
    }
    render();
    add.focus({ preventScroll: true });
  }

  async function onPicked(): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = ''; // the same file can be picked again
    if (files.length === 0 || adding) return;
    adding = true;
    errors = [];
    notice = null;
    render();
    const outcomes = await controller.add(files);
    adding = false;
    const added = outcomes.filter((o) => o.ok).length;
    notice = added > 0 ? { kind: 'added', n: added } : null;
    errors = outcomes.filter((o) => !o.ok).map((o) => errorText(o.error ?? 'failed', o.name));
    render();
  }

  input.addEventListener('change', () => { void onPicked(); });
  const unsubscribe = controller.subscribe(render);
  render();

  return {
    setTrip(next) { trip = next; },
    destroy() {
      unsubscribe();
      root.replaceChildren();
      root.hidden = true;
    },
  };
}
