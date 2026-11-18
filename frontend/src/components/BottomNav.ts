import { locale, t } from '@/i18n';
import { HOME_HREF, initKeycloakForNav, isAuthenticated, login, onAuthStatusChange, signInReturnTarget } from '@/auth/keycloak';

/**
 * <bottom-nav>: the thumb-zone navigation bar (phones only).
 *
 * Four destinations with a visible word under each icon: Home, My Trips, Search, Account.
 * Search is a button that wakes the existing <search-bar>; the other three are links. The current
 * place is told by a 3px bar, bold weight and aria-current (never by colour alone).
 * The fourth slot is "Account" with a session and "Sign in" (a button that starts the sign-in) without
 * one: the top bar no longer carries Sign in on phones (WP-18), the bar is the only place for it.
 *
 * Contract: while visible it publishes its height in `--jp-bottomnav-h` on <html> (0px when hidden)
 * so pages can reserve room at the bottom. It is hidden on wide screens and in a short landscape.
 */

const SHOW = '(max-width: 640px)';
const SHORT_LANDSCAPE = ['(max-height: 500px)', '(orientation: landscape)'].join(' and ');
const HEIGHT = 'calc(56px + env(safe-area-inset-bottom, 0px))';

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const ICONS = {
  home: svg('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>'),
  trips: svg('<path d="M3 7h18v13H3z"/><path d="M9 7V4h6v3"/><path d="M3 13h18"/>'),
  search: svg('<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>'),
  account: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'),
};

type Destination = 'home' | 'trips' | 'account';

/** Which destination the current page belongs to (null: none of them). */
export function currentDestination(pathname: string): Destination | null {
  const name = (pathname.split('/').pop() ?? '').replace(/\.html$/, '') || 'index';
  if (name === 'index') return 'home';
  if (name === 'dashboard' || name === 'trip' || name === 'trip-edit') return 'trips';
  if (name === 'profile') return 'account';
  return null;
}

class BottomNav extends HTMLElement {
  private shadow: ShadowRoot;
  private cleanups: Array<() => void> = [];
  /** True once the session check answered "no session": the fourth slot becomes Sign in. */
  private signedOut = false;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.lang = locale();
    this.render();
    this.watchViewport();
    this.watchSession();
  }

  disconnectedCallback(): void {
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    document.documentElement.style.setProperty('--jp-bottomnav-h', '0px');
  }

  private render(): void {
    const cur = currentDestination(window.location.pathname);
    const link = (id: Destination, href: string, label: string): string =>
      `<li><a href="${href}" class="item${cur === id ? ' is-active' : ''}"${cur === id ? ' aria-current="page"' : ''}>${ICONS[id]}<span>${label}</span></a></li>`;

    this.shadow.innerHTML = `
      <style>
        :host {
          display: none;
          position: fixed;
          left: 0;
          right: 0;
          bottom: 0;
          z-index: var(--jp-z-nav, 1500);
        }
        :host([data-visible]) { display: block; }
        *, *::before, *::after { box-sizing: border-box; }
        nav {
          background: var(--jp-surface);
          border-top: 1px solid var(--jp-border);
          padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
        }
        ul { list-style: none; margin: 0; padding: 0; display: flex; }
        li { flex: 1 1 0; min-width: 0; display: flex; }
        .item {
          position: relative;
          flex: 1;
          min-width: 48px;
          min-height: 56px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
          padding: 4px 2px;
          font: inherit;
          font-size: 12px;
          line-height: 1.2;
          font-weight: 500;
          color: var(--jp-text-secondary);
          background: transparent;
          border: 0;
          border-radius: 0;
          text-decoration: none;
          cursor: pointer;
          -webkit-tap-highlight-color: transparent;
        }
        .item svg { width: 24px; height: 24px; flex-shrink: 0; }
        .item span {
          max-width: 100%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .item.is-active {
          color: var(--jp-accent-text);
          font-weight: 700;
          background: var(--jp-accent-subtle);
        }
        /* The current place: a 3px bar on top, so colour is never the only signal. */
        .item.is-active::before {
          content: '';
          position: absolute;
          top: -1px;
          left: 0;
          right: 0;
          height: 3px;
          background: var(--jp-accent-solid);
        }
        .item:focus-visible { outline: var(--jp-focus-ring); outline-offset: -3px; }
        @media (hover: hover) {
          .item:hover { color: var(--jp-text); }
        }
      </style>
      <nav aria-label="${t('nav.bottom.label')}">
        <ul>
          ${link('home', HOME_HREF, t('nav.bottom.home'))}
          ${link('trips', 'dashboard.html', t('nav.bottom.trips'))}
          <li><button type="button" class="item search-btn">${ICONS.search}<span>${t('nav.bottom.search')}</span></button></li>
          ${this.signedOut
            ? `<li><button type="button" class="item signin-btn">${ICONS.account}<span>${t('nav.signIn')}</span></button></li>`
            : link('account', 'profile.html', t('nav.bottom.account'))}
        </ul>
      </nav>`;

    this.shadow.querySelector('.search-btn')?.addEventListener('click', () => void this.openSearch());
    this.shadow.querySelector('.signin-btn')?.addEventListener('click', () => {
      void login(signInReturnTarget()); // the dashboard for a visitor; this very page once a session has ended
    });
  }

  /**
   * Follow the session: no session turns the Account slot into Sign in (same place, same size), a session
   * turns it back. Until the check answers it stays Account, so a signed-in visitor never sees Sign in flash.
   */
  private watchSession(): void {
    const apply = (): void => {
      const next = !isAuthenticated();
      if (next === this.signedOut) return;
      this.signedOut = next;
      this.render();
    };
    this.cleanups.push(onAuthStatusChange(apply));
    // The top bar runs the same (shared) check; anonymous public pages skip it and answer null.
    void initKeycloakForNav().then(apply, apply);
  }

  /**
   * Open the page's <search-bar> and put the caret in its field (it brings its own results and Escape).
   * A page that does not load the search field up front (the trip editor) gets it here, on demand.
   */
  private async openSearch(): Promise<void> {
    const bar = document.querySelector('search-bar') as (HTMLElement & { open?: () => Promise<void> }) | null;
    if (!bar) return;
    if (typeof bar.open !== 'function') await import('./SearchBar'); // defining it upgrades the element in place
    // On phones the field is hidden in the header until this opens it: open() reveals it, wakes the panel, focuses.
    void bar.open?.();
  }

  private watchViewport(): void {
    if (typeof window.matchMedia !== 'function') return;
    const root = document.documentElement;
    const show = window.matchMedia(SHOW);
    const short = window.matchMedia(SHORT_LANDSCAPE);
    // With the on-screen keyboard open (--jp-kb > 0, modules/viewportKeyboard.ts) the bar would sit right on
    // top of the focused field: it steps aside until the keyboard closes.
    const keyboardOpen = (): boolean => (parseFloat(root.style.getPropertyValue('--jp-kb')) || 0) > 0;
    const apply = (): void => {
      const visible = show.matches && !short.matches && !keyboardOpen();
      this.toggleAttribute('data-visible', visible);
      const next = visible ? HEIGHT : '0px';
      if (root.style.getPropertyValue('--jp-bottomnav-h') !== next) root.style.setProperty('--jp-bottomnav-h', next);
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(root, { attributes: true, attributeFilter: ['style'] });
    this.cleanups.push(() => watch.disconnect());
    for (const m of [show, short]) {
      m.addEventListener('change', apply);
      this.cleanups.push(() => m.removeEventListener('change', apply));
    }
  }
}

if (!customElements.get('bottom-nav')) customElements.define('bottom-nav', BottomNav);
export default BottomNav;
