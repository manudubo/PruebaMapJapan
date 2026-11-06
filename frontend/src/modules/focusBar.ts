/**
 * Focus layout: recover, privacy, account-deleted and the verify-email screen show the brand and one way back,
 * with no navigation or search (the app navbar says "Sign in / My Trips" on a screen that is about something else).
 *
 * The static pages carry the bar in their HTML (`body.focus-layout`, no <travel-nav>); `mountFocusBar` builds the
 * same bar for a screen that replaces the content of a regular page (verify-email) and hides that page's navbar.
 * Styles: `.focus-bar` / `.focus-layout` in main.css. Text through t(); everything built with the DOM, no innerHTML.
 */
import { t } from '@/i18n';
import { HOME_HREF } from '@/auth/homeIntent';

const SVG_NS = 'http://www.w3.org/2000/svg';

function houseIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attrs: Record<string, string> = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  const roof = document.createElementNS(SVG_NS, 'path');
  roof.setAttribute('d', 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z');
  const door = document.createElementNS(SVG_NS, 'polyline');
  door.setAttribute('points', '9 22 9 12 15 12 15 22');
  svg.append(roof, door);
  return svg;
}

/** The bar for a screen shown inside a regular page; the returned function removes it and restores the page. */
export function mountFocusBar(): () => void {
  const container = document.querySelector('.container');
  const bar = document.createElement('header');
  bar.className = 'focus-bar';
  const brand = document.createElement('a');
  brand.className = 'focus-brand';
  brand.href = HOME_HREF;
  const label = document.createElement('span');
  label.textContent = t('nav.home');
  brand.append(houseIcon(), label);
  bar.append(brand);
  container?.prepend(bar);
  document.body.classList.add('focus-layout');
  return () => {
    bar.remove();
    document.body.classList.remove('focus-layout');
  };
}

/**
 * Make the "Back" link return to the page the visitor came from when that was this site; the href (the landing page)
 * stays as the fallback for a page opened directly.
 */
export function wireFocusBack(): void {
  const back = document.querySelector<HTMLAnchorElement>('.focus-back');
  if (!back) return;
  back.addEventListener('click', (e) => {
    let sameSite = false;
    try {
      sameSite = document.referrer !== '' && new URL(document.referrer).origin === window.location.origin;
    } catch {
      // no usable referrer: follow the link
    }
    if (!sameSite || window.history.length < 2) return;
    e.preventDefault();
    window.history.back();
  });
}
