/**
 * Informative, non-blocking notice shown only inside another app's browser (Instagram, Facebook, TikTok...):
 * "Open this link in your browser", with Copy link (and Share when navigator.share exists) and Dismiss.
 * It never blocks, redirects or changes the sign-in flow. Mounted by offlineBanner.ts (every page) through a dynamic
 * import, and only when modules/inAppBrowser.ts detects an in-app browser, so other visitors do not download it.
 * Accessible: one role="status" region; icon + words; 44px targets; the dismissal is remembered (localStorage may throw).
 */

import '@/i18n/areas/inapp';
import './inAppBanner.css';
import { locale, t } from '@/i18n';
import { isInAppBrowser } from '@/modules/inAppBrowser';
import { canShare, copyLink, shareLink, type ShareResult } from '@/modules/share';

export const IN_APP_BANNER_ID = 'inapp-banner';
export const IN_APP_DISMISS_KEY = 'jp-inapp-dismissed';

const SVG_NS = 'http://www.w3.org/2000/svg';

function icon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24', width: '20', height: '20', fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  })) svg.setAttribute(k, v);
  // An arrow leaving a box: "open outside".
  for (const d of ['M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6', 'M15 3h6v6', 'M10 14L21 3']) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function wasDismissed(): boolean {
  try {
    return localStorage.getItem(IN_APP_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function remember(): void {
  try {
    localStorage.setItem(IN_APP_DISMISS_KEY, '1');
  } catch {
    /* private mode or blocked storage: the notice just comes back next visit */
  }
}

export interface InAppBannerOptions {
  /** Injectable for tests; defaults to the User-Agent check. */
  detect?: () => boolean;
}

function resultWord(r: ShareResult): string {
  if (r === 'copied') return t('inapp.copied');
  if (r === 'failed') return t('inapp.copyFailed');
  return '';
}

/** Mount the notice if this is an in-app browser and it was not dismissed. Idempotent. Returns a remover (tests). */
export function initInAppBanner(opts: InAppBannerOptions = {}): () => void {
  const existing = document.getElementById(IN_APP_BANNER_ID);
  if (existing) return () => existing.remove();
  if (!(opts.detect ?? isInAppBrowser)() || wasDismissed()) return () => undefined;

  const host = document.createElement('div');
  host.id = IN_APP_BANNER_ID;
  host.className = 'inapp-banner';
  host.dataset.testid = 'inapp-banner';
  host.setAttribute('data-inapp-banner', '');
  host.setAttribute('role', 'status');
  host.lang = locale();
  document.body.prepend(host);

  const text = document.createElement('p');
  text.className = 'inapp-banner-text';
  const strong = document.createElement('strong');
  strong.textContent = t('inapp.title');
  const detail = document.createElement('span');
  detail.textContent = ` ${t('inapp.detail')}`;
  text.append(strong, detail);

  const result = document.createElement('p');
  result.className = 'inapp-banner-result';

  const button = (label: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-secondary btn-small';
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  };

  const url = window.location.href;
  const actions = document.createElement('div');
  actions.className = 'inapp-banner-actions';
  actions.append(button(t('inapp.copy'), () => {
    void copyLink(url).then((r) => { result.textContent = resultWord(r); });
  }));
  if (canShare()) {
    actions.append(button(t('inapp.share'), () => {
      void shareLink({ url, title: document.title }).then((r) => { result.textContent = resultWord(r); });
    }));
  }
  actions.append(button(t('inapp.dismiss'), () => {
    remember();
    host.remove();
  }));

  host.append(icon(), text, actions, result);
  return () => host.remove();
}
