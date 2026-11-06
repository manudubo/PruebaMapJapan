/**
 * DOM for the legs in the trip viewer (TRANSIT-01). Every value goes in as text, never as markup:
 * carriers, places and notes are typed by the trip's owner and shown to whoever opens the link.
 */

import { t } from '@/i18n';
import type { TransitLegView } from '@/modules/transits';

/**
 * Fill `list` (an <ol>/<ul>) with one item per leg. The enclosing `[data-transits]` section, if
 * any, is hidden when there are none. `forStop` marks each item as arriving at / leaving that stop.
 */
export function renderTransitList(list: HTMLElement, legs: readonly TransitLegView[], forStop?: number): void {
  list.replaceChildren();
  const section = list.closest<HTMLElement>('[data-transits]');
  if (section) section.hidden = legs.length === 0;
  for (const leg of legs) list.appendChild(buildTransitItem(leg, forStop));
}

/** One path per kind (24 viewBox, currentColor). The word beside it always names the kind. */
const MODE_ICON: Record<string, string> = {
  flight: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z',
  train: 'M5 3h14v14H5zM5 11h14M8 21l2-4M16 21l-2-4',
  bus: 'M4 3h16v14H4zM4 11h16M7 21v-4M17 21v-4',
  car: 'M3 17v-5l2-5h14l2 5v5zM3 12h18M7 20v-3M17 20v-3',
  ferry: 'M3 17l2 4h14l2-4zM12 3v10M6 13h12M12 3l5 4',
  other: 'M5 12h14M13 6l6 6-6 6',
};

function modeIcon(mode: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'transit-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', MODE_ICON[mode] ?? MODE_ICON['other']!);
  svg.appendChild(path);
  return svg;
}

/** Two lines: the route as the title, then the kind (icon and word), carrier and times. Notes and the reference are muted below. */
export function buildTransitItem(leg: TransitLegView, forStop?: number): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `transit-item transit-item--${leg.mode}`;

  const head = document.createElement('p');
  head.className = 'transit-head';
  const route = document.createElement('span');
  route.className = 'transit-route';
  const direction =
    forStop === undefined ? '' : leg.toIndex === forStop ? t('transit.arriving') : leg.fromIndex === forStop ? t('transit.leaving') : '';
  route.textContent = ` ${direction}${leg.route}`;
  head.appendChild(route);
  li.appendChild(head);

  const meta = document.createElement('p');
  meta.className = 'transit-meta';
  meta.appendChild(modeIcon(leg.mode));
  const name = document.createElement('strong');
  name.className = 'transit-name';
  name.textContent = leg.name;
  meta.appendChild(name);
  if (leg.when) {
    const when = document.createElement('span');
    when.className = 'transit-when';
    when.textContent = leg.when;
    meta.appendChild(when);
  }
  li.appendChild(meta);

  const rows: Array<[string, string]> = [
    ['transit-places', leg.places],
    ['transit-notes', leg.notes],
    ['transit-ref', leg.reference ? t('transit.reference', { code: leg.reference }) : ''],
  ];
  for (const [cls, text] of rows) {
    if (!text) continue;
    const p = document.createElement('p');
    p.className = cls;
    p.textContent = text;
    li.appendChild(p);
  }
  return li;
}
