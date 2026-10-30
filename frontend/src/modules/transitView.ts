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

export function buildTransitItem(leg: TransitLegView, forStop?: number): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `transit-item transit-item--${leg.mode}`;

  const head = document.createElement('p');
  head.className = 'transit-head';
  const name = document.createElement('strong');
  name.className = 'transit-name';
  name.textContent = leg.name;
  head.appendChild(name);
  const route = document.createElement('span');
  route.className = 'transit-route';
  const direction =
    forStop === undefined ? '' : leg.toIndex === forStop ? t('transit.arriving') : leg.fromIndex === forStop ? t('transit.leaving') : '';
  route.textContent = ` ${direction}${leg.route}`;
  head.appendChild(route);
  li.appendChild(head);

  const rows: Array<[string, string]> = [
    ['transit-when', leg.when],
    ['transit-places', leg.places],
    ['transit-ref', leg.reference ? t('transit.reference', { code: leg.reference }) : ''],
    ['transit-notes', leg.notes],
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
