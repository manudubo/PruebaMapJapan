/**
 * Styleguide: one page that renders every control kind and state of docs/practices/controls.md with the REAL components
 * and the REAL stylesheets (the same entry imports as the product pages), so one Playwright spec
 * (tests/e2e/styleguide.spec.ts) covers the whole control system at every width, in both themes and both languages.
 *
 * Dev and test only: built when VITE_STYLEGUIDE=1 (vite.config.ts), never linked, never in the service worker's
 * precache. Dependency-free: no API, no sign-in, no network. Dates are fixed (never today's), so a picture of this page
 * only changes when the CSS or a component changes (docs/practices/visual-baselines.md).
 *
 * The words of the components come from the catalog (en or es, by the browser language); the section headings of this
 * page are plain English on purpose: it is a developer page, not a product screen.
 */
import '@/modules/formNormalizationInit';
import '@/i18n/areas/dashboard';
import '@/i18n/areas/trips';
import '@/i18n/areas/collab';
import '@/i18n/areas/sheet';
import { initI18n, t } from '@/i18n';
import '@/styles/core.css';
import '@/styles/auth-ui.css';
import '@/styles/trip-view.css';
import '@/styles/dashboard.css';
import '@/styles/sheet.css';
import '@/styles/share-sheet.css';
import '@/styles/ai-planner.css';
import './styleguide.css';
import '@/components/Navbar';
import '@/components/SearchBar';

import { initTheme } from '@/modules/theme';
import { describeOffline } from '@/modules/offlineBanner';
import { chipGroup } from '@/pages/aiPlannerCards';
import { renderFailure } from '@/modules/failure';
import { renderEmptyState, renderSkeletonCards, renderTripGroups } from '@/pages/tripCards';
import type { ApiTrip } from '@/types';

type Tag = keyof HTMLElementTagNameMap;

function h<K extends Tag>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SVG = (path: string): string =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
const ICON_SEARCH = SVG('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>');
const ICON_THEME = SVG('<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>');

/** A section of the page: a heading, one line of what it shows, and the demo. Sections are told apart by a rule line. */
function section(root: HTMLElement, id: string, title: string, note: string): HTMLElement {
  const s = h('section', 'sg-section');
  s.id = `sg-${id}`;
  s.setAttribute('aria-labelledby', `sg-${id}-title`);
  const heading = h('h2', 'sg-title', title);
  heading.id = `sg-${id}-title`;
  s.append(heading, h('p', 'sg-note', note));
  root.append(s);
  return s;
}

function row(...children: Node[]): HTMLElement {
  const r = h('div', 'sg-row');
  r.append(...children);
  return r;
}

function labelled(label: string, node: Node): HTMLElement {
  const wrap = h('div', 'sg-item');
  wrap.append(h('span', 'sg-label', label), node);
  return wrap;
}

function button(label: string, className: string, extra: Partial<HTMLButtonElement> = {}): HTMLButtonElement {
  const b = h('button', className, label);
  b.type = 'button';
  Object.assign(b, extra);
  return b;
}

function iconButton(svg: string, label: string): HTMLButtonElement {
  const b = h('button', 'btn btn-secondary btn-icon');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.innerHTML = svg;
  return b;
}

function field(id: string, label: string, control: HTMLElement, hint?: string): HTMLElement {
  const g = h('div', 'form-group');
  const l = h('label', undefined, label);
  l.htmlFor = id;
  control.id = id;
  g.append(l, control);
  if (hint) g.append(h('p', 'form-hint', hint));
  return g;
}

function buildControls(root: HTMLElement): void {
  const s = section(root, 'controls', 'Buttons and links', 'Primary (at most one per view), secondary (the only outlined style), danger, text button, icon button; each at rest and disabled.');
  const text = h('a', 'btn btn-link', 'Text link');
  text.href = '#sg-controls';
  s.append(
    row(
      labelled('Primary', button('Save changes', 'btn btn-primary')),
      labelled('Secondary', button('Cancel', 'btn btn-secondary')),
      labelled('Danger', button('Delete trip', 'btn btn-danger')),
      labelled('Text button', button('Sign out', 'btn btn-link')),
      labelled('Text link', text),
    ),
    row(
      labelled('Primary, disabled', button('Save changes', 'btn btn-primary', { disabled: true })),
      labelled('Secondary, disabled', button('Cancel', 'btn btn-secondary', { disabled: true })),
      labelled('Small', button('Check again', 'btn btn-secondary btn-small')),
      labelled('Icon button', iconButton(ICON_SEARCH, 'Search')),
      labelled('Icon button', iconButton(ICON_THEME, 'Theme')),
    ),
    row(labelled('Long label, narrow screens', button('A button label that is much longer than its neighbours on a phone', 'btn btn-secondary sg-wrap'))),
  );
}

function buildManageActions(): HTMLElement {
  const actions = h('div', 'manage-actions');
  const action = (label: string, help: string, danger = false): HTMLButtonElement => {
    const b = h('button', `btn ${danger ? 'btn-danger' : 'btn-secondary'} manage-action`);
    b.type = 'button';
    b.append(h('span', 'manage-action-title', label), h('span', 'manage-action-help', help));
    return b;
  };
  actions.append(
    action(t('manage.share'), t('manage.share.help')),
    action(t('manage.duplicate'), t('manage.duplicate.help')),
    action(t('manage.delete'), t('manage.delete.help'), true),
  );
  return actions;
}

function buildForm(root: HTMLElement): void {
  const s = section(root, 'forms', 'Form controls', 'Input, textarea, select (global chevron), checkbox, an invalid field with its error, and the real theme and language switches.');
  const input = h('input', 'input');
  input.type = 'text';
  input.value = 'Kyoto autumn';
  const area = h('textarea', 'textarea');
  area.rows = 3;
  area.value = 'Notes about the trip, long enough to wrap onto a second line on a narrow phone screen.';
  const select = h('select');
  for (const label of ['Option one', 'A second option with a long label']) select.append(h('option', undefined, label));
  const bad = h('input', 'input');
  bad.type = 'text';
  bad.value = '';
  bad.setAttribute('aria-invalid', 'true');
  bad.setAttribute('aria-describedby', 'sg-bad-error');
  const badField = field('sg-bad', 'Trip name', bad);
  const err = h('p', 'field-error', 'Give the trip a name.');
  err.id = 'sg-bad-error';
  badField.append(err);
  const check = h('label', 'checkbox-label');
  const box = h('input');
  box.type = 'checkbox';
  box.checked = true;
  check.append(box, document.createTextNode('Share with my companions'));
  const group = h('div', 'form-group form-group--checkbox');
  group.append(check);

  const grid = h('div', 'sg-grid');
  grid.append(
    field('sg-input', 'Text input', input, 'A hint under the field.'),
    field('sg-select', 'Select', select),
    field('sg-textarea', 'Textarea', area),
    badField,
    group,
  );
  // The real switches (modules/themeSwitch.ts, i18n/languageSwitch.ts) mount into these slots and into the footer.
  const switches = h('div', 'sg-switches');
  const themeSlot = h('div');
  themeSlot.setAttribute('data-theme-slot', '');
  const languageSlot = h('div');
  languageSlot.setAttribute('data-language-slot', '');
  switches.append(themeSlot, languageSlot);
  s.append(grid, switches);
}

function buildSheets(root: HTMLElement): void {
  const s = section(root, 'sheets', 'Dialog and sheet shell', 'The real .jp-sheet__panel markup, static (not modal): a form dialog with a footer, and the Manage trip sheet with multi-line actions.');
  const shell = (title: string, body: HTMLElement, footer?: HTMLElement): HTMLElement => {
    const host = h('div', 'sg-sheet-host');
    const panel = h('div', 'jp-sheet__panel');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', title);
    const header = h('div', 'jp-sheet__header');
    const close = h('button', 'jp-sheet__close');
    close.type = 'button';
    close.setAttribute('aria-label', t('sheet.close'));
    close.innerHTML = SVG('<path d="M6 6l12 12M18 6L6 18"/>');
    header.append(h('h3', 'jp-sheet__title', title), close);
    const content = h('div', 'jp-sheet__body');
    content.append(body);
    panel.append(header, content);
    if (footer) {
      const f = h('div', 'jp-sheet__footer');
      f.append(footer);
      panel.append(f);
    }
    host.append(panel);
    return host;
  };

  const formBody = h('div');
  const name = h('input', 'input');
  name.type = 'text';
  name.value = 'Autumn in Kyoto';
  formBody.append(field('sg-dlg-name', 'Trip name', name), h('p', 'form-hint', 'You can change this later.'));
  const footer = h('div');
  footer.style.display = 'contents';
  footer.append(button(t('common.cancel'), 'btn btn-secondary'), button('Save', 'btn btn-primary'));

  const grid = h('div', 'sg-sheets');
  grid.append(
    shell('Rename trip', formBody, footer),
    shell(t('manage.title', { name: 'Autumn in Kyoto' }), buildManageActions()),
  );
  s.append(grid);
}

function buildCardsAndStates(root: HTMLElement): void {
  const s = section(root, 'cards', 'Cards, banner and states', 'The real trip card (fixed dates), the in-progress banner, the offline banner, empty state, error state and skeleton.');

  // Fixed dates and a fixed "now": the picture never changes with the calendar (docs/practices/ui-layout-review.md rule 9).
  const base = { user_id: 'u1', description: null, cover_image_url: null, is_public: false, public_slug: null, destinations: [] };
  const trips: ApiTrip[] = [
    { ...base, id: '1', name: 'Japan 2030', start_date: '2030-04-01', end_date: '2030-04-14', destination_count: 3, day_count: 14, activity_count: 22,
      route: [
        { city_name: 'Tokyo', lat: 35.68, lng: 139.69, order_index: 0, start_date: '2030-04-01', end_date: '2030-04-05' },
        { city_name: 'Kyoto', lat: 35.01, lng: 135.77, order_index: 1, start_date: '2030-04-05', end_date: '2030-04-10' },
        { city_name: 'Osaka', lat: 34.69, lng: 135.5, order_index: 2, start_date: '2030-04-10', end_date: '2030-04-14' },
      ] },
    { ...base, id: '2', name: 'A trip with a name long enough to need wrapping or an ellipsis on a phone', start_date: null, end_date: null, destination_count: 0, day_count: 0, activity_count: 0 },
  ];
  const grid = h('div', 'trips-grid');
  renderTripGroups(grid, trips, new Date('2030-01-01T12:00:00'));

  const banner = h('section', 'today-widget');
  banner.setAttribute('aria-label', t('today.inProgress'));
  const actions = h('div', 'today-widget-actions');
  const open = h('a', 'btn btn-primary today-widget-cta', t('today.open'));
  open.href = '#sg-cards';
  const edit = h('a', 'trip-card-edit', t('cards.edit'));
  edit.href = '#sg-cards';
  const more = h('button', 'trip-card-more', t('cards.more'));
  more.type = 'button';
  const secondary = h('div');
  secondary.append(edit, more);
  actions.append(open, ...Array.from(secondary.children));
  banner.append(h('p', 'today-widget-eyebrow', t('today.inProgress')), h('h3', 'today-widget-title', 'Japan 2030'), h('p', 'today-widget-line', t('today.tripInProgress')), actions);

  const offline = describeOffline(false, 0);
  const offlineBanner = h('div', 'offline-banner');
  offlineBanner.setAttribute('role', 'status');
  const offlineText = h('p', 'offline-banner-text');
  offlineText.append(h('strong', undefined, offline?.title ?? ''), h('span', undefined, ` ${offline?.detail ?? ''}`));
  offlineBanner.append(offlineText, button(t('offline.checkAgain'), 'btn btn-secondary btn-small offline-banner-retry'));

  const empty = h('div', 'trips-grid');
  renderEmptyState(empty, () => undefined, '#sg-cards');
  const skeleton = h('div', 'trips-grid');
  renderSkeletonCards(skeleton);
  const error = h('div', 'sg-state');
  error.append(renderFailure({ failure: { kind: 'network', retryAfterSec: null }, heading: 'We could not load your trips', note: 'Your trips are safe.', onRetry: () => undefined }));

  s.append(labelled('Banner, in progress', banner), labelled('Banner, offline', offlineBanner), labelled('Trip cards', grid), labelled('Empty state', empty), labelled('Error state', error), labelled('Skeleton', skeleton));
}

function buildFeedback(root: HTMLElement): void {
  const s = section(root, 'feedback', 'Toasts and chips', 'The real .toast markup (error, success, info), static and not live; selectable and fixed chips.');
  const toast = (type: 'error' | 'success' | 'info', message: string): HTMLElement => {
    const card = h('div', `toast toast--${type}`);
    card.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const close = h('button', 'toast-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', t('common.dismiss'));
    card.append(h('span', 'toast-msg', message), close);
    return card;
  };
  const toasts = h('div', 'sg-toasts');
  toasts.append(toast('error', 'We could not save the change. Try again.'), toast('success', 'Trip duplicated.'), toast('info', 'Saved on this device.'));

  const chipLabel = h('p', 'sr-only', 'Selectable chips');
  chipLabel.id = 'sg-chips-label';
  const chips = chipGroup({ name: 'sg-chips', multi: true, options: ['Food', 'Temples', 'Museums'], selected: ['Food'], labelledBy: 'sg-chips-label' });
  const pills = h('div', 'te-countries');
  pills.append(h('span', 'te-country-pill', 'Japan'), h('span', 'te-country-pill', 'South Korea'));

  s.append(labelled('Toasts', toasts), chipLabel, labelled('Chips (real chipGroup)', chips), labelled('Pills', pills));
}

function init(): void {
  initI18n();
  initTheme();
  const root = document.getElementById('sg-root');
  if (!root) return;
  root.append(h('h1', 'sg-h1', 'Styleguide'), h('p', 'sg-note', 'Every control kind and state, with the real components and styles. Dev and test only.'));
  buildControls(root);
  buildForm(root);
  buildSheets(root);
  buildCardsAndStates(root);
  buildFeedback(root);
  // Re-run the language and theme switch mounting now that their slots exist (initI18n/initTheme ran before the page body).
  void import('@/modules/themeSwitch').then((m) => m.mountThemeSwitch());
  void import('@/i18n/languageSwitch').then((m) => m.mountLanguageSwitch());
  document.body.classList.add('ready');
  document.documentElement.setAttribute('data-styleguide-ready', '1');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
