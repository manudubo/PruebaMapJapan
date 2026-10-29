import { toggleTheme, getTheme } from '@/modules/theme';
import { locale, t } from '@/i18n';
import { escapeHtml } from '@/modules/utils';
import { initKeycloak, isAuthenticated, getUserInfo, login, logout, HOME_HREF, onAuthStatusChange } from '@/auth/keycloak';
import { registrationEnabled, wireSignUpButton } from '@/auth/registration';
import { showSignUpNotice } from '@/auth/authStatusUI';

export interface NavDestination {
  id: string | number;
  label: string; // city_name
  tripId: string | number;
  index?: number;
}

class TravelNav extends HTMLElement {
  private shadow: ShadowRoot;
  private destinations: NavDestination[] = [];
  private offAuth: (() => void) | null = null;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    // Parse destinations from attribute if provided
    const attr = this.getAttribute('destinations');
    if (attr) {
      try {
        this.destinations = JSON.parse(attr) as NavDestination[];
      } catch {
        this.destinations = [];
      }
    }

    this.lang = locale(); // pages that are not translated as a whole keep lang="en" on <html>
    this.render();
    this.setupEventListeners();

    // Silently check auth state and update nav auth UI; also on late answers / retries.
    this.offAuth?.();
    this.offAuth = onAuthStatusChange(() => this.updateAuthUI());
    initKeycloak()
      .then(() => {
        this.updateAuthUI();
      })
      .catch(() => {
        this.updateAuthUI();
      });
  }

  disconnectedCallback(): void {
    this.offAuth?.();
    this.offAuth = null;
  }

  /**
   * Set the destination list dynamically (called after trip loads).
   */
  public setDestinations(destinations: NavDestination[]): void {
    this.destinations = destinations;
    this.render();
    this.setupEventListeners();
    // Re-run auth UI update after re-render
    this.updateAuthUI();
  }

  private updateAuthUI(): void {
    const authed = isAuthenticated();
    const loginBtn = this.shadow.querySelector<HTMLButtonElement>('.nav-auth-login');
    const signupBtn = this.shadow.querySelector<HTMLButtonElement>('.nav-auth-signup');
    const logoutBtn = this.shadow.querySelector<HTMLButtonElement>('.nav-auth-logout');
    const userLabel = this.shadow.querySelector<HTMLAnchorElement>('.nav-auth-user');

    if (loginBtn) {
      loginBtn.hidden = authed;
    }
    if (signupBtn) {
      signupBtn.hidden = authed || !registrationEnabled();
    }
    if (logoutBtn) {
      logoutBtn.hidden = !authed;
    }
    if (userLabel) {
      if (authed) {
        const info = getUserInfo();
        const name = info?.name?.split(' ')[0] ?? info?.preferredUsername ?? '';
        userLabel.textContent = name ? `${name} ▾` : '';
        userLabel.title = name;
        userLabel.href = new URL('profile.html', window.location.href).href;
        userLabel.hidden = !name;
      } else {
        userLabel.hidden = true;
      }
    }
  }

  /**
   * Public method — call this after a login event to refresh the auth UI
   * without re-rendering the whole navbar.
   */
  public refreshAuthUI(): void {
    this.updateAuthUI();
  }

  private render(): void {
    const currentPage = this.getCurrentPage();
    const theme = getTheme();

    this.shadow.innerHTML = `
      <style>
        :host {
          display: block;
        }

        nav {
          background: var(--jp-surface, #fff);
          border-bottom: 1px solid var(--jp-border, rgba(0,0,0,0.1));
          position: sticky;
          top: 0;
          z-index: 100;
        }

        .nav-inner {
          max-width: 1200px;
          margin: 0 auto;
          padding: 0 16px;
          display: flex;
          align-items: center;
          gap: 12px;
          height: 56px;
        }

        .nav-brand {
          font-weight: 600;
          font-size: 15px;
          color: var(--jp-text, #1d1d1f);
          text-decoration: none;
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
          padding: 8px 12px;
          transition: all 0.2s ease;
        }

        .nav-brand:hover {
          color: var(--jp-accent, #0071e3);
          background: var(--jp-accent-subtle, rgba(0, 113, 227, 0.08));
        }

        .nav-brand svg {
          width: 18px;
          height: 18px;
          flex-shrink: 0;
        }

        .nav-brand span {
          display: none;
        }

        @media (min-width: 640px) {
          .nav-brand span {
            display: inline;
          }
        }

        .top-nav {
          list-style: none;
          margin: 0;
          display: flex;
          gap: 4px;
          overflow-x: auto;
          scrollbar-width: thin;
          scrollbar-color: var(--jp-text-tertiary, #86868b) transparent;
          -ms-overflow-style: auto;
          padding: 4px;
          flex: 1;
        }

        .top-nav li {
          display: flex;
          flex-shrink: 0;
        }

        .top-nav::-webkit-scrollbar {
          height: 8px;
          display: block;
        }

        .top-nav::-webkit-scrollbar-track {
          background: rgba(0,0,0,0.05);
        }

        .top-nav::-webkit-scrollbar-thumb {
          background: var(--jp-text-tertiary, #86868b);
        }

        .top-nav::-webkit-scrollbar-thumb:hover {
          background: var(--jp-text, #1d1d1f);
        }

        .nav-link {
          padding: 8px 12px;
          font-size: 13px;
          font-weight: 500;
          color: var(--jp-text-secondary, #515154);
          text-decoration: none;
          white-space: nowrap;
          transition: all 0.2s ease;
          flex-shrink: 0;
        }

        .nav-link:hover {
          color: var(--jp-text, #1d1d1f);
          background: var(--jp-border, rgba(0,0,0,0.1));
        }

        .nav-link.is-active {
          color: var(--jp-accent-text, var(--jp-accent, #0071e3));
          background: var(--jp-accent-subtle, rgba(0,113,227,0.1));
        }

        .nav-auth {
          display: flex;
          align-items: center;
          gap: 6px;
          /* May shrink (the identity label truncates) so Sign out and the theme button never
             get pushed past the viewport edge by a long e-mail address. */
          flex: 0 1 auto;
          min-width: 0;
        }

        .nav-auth-user[hidden],
        .nav-auth-login[hidden],
        .nav-auth-signup[hidden],
        .nav-auth-logout[hidden] {
          display: none !important;
        }

        .nav-auth-user {
          font-size: 13px;
          font-weight: 500;
          color: var(--jp-text-secondary, #515154);
          padding: 0 4px;
          text-decoration: none;
          /* Long names / e-mail addresses: one line, ellipsis. The full text stays in the DOM
             (screen readers read it) and in the title tooltip. */
          min-width: 0;
          max-width: 18ch;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .nav-auth-user:hover {
          color: var(--jp-text, #1d1d1f);
        }

        .nav-auth-btn {
          display: inline-flex;
          align-items: center;
          padding: 6px 14px;
          font-size: 13px;
          font-weight: 500;
          font-family: inherit;
          border-radius: 0;
          cursor: pointer;
          transition: all 0.15s ease;
          white-space: nowrap;
          flex-shrink: 0;
        }

        .nav-auth-btn {
          min-height: 44px;
          justify-content: center;
        }

        .nav-auth-primary {
          background: var(--jp-accent-solid, #0071e3);
          color: var(--jp-white, #fff);
          border: 1px solid var(--jp-accent-solid, #0071e3);
        }

        .nav-auth-primary:hover {
          background: var(--jp-accent-solid-hover, #0066cc);
          border-color: var(--jp-accent-solid-hover, #0066cc);
        }

        .nav-auth-outline {
          background: transparent;
          color: var(--jp-text, #1d1d1f);
          border: 1px solid var(--jp-border-strong, rgba(0,0,0,0.25));
        }

        .nav-auth-outline:hover {
          border-color: var(--jp-text-secondary, #515154);
        }

        @media (max-width: 400px) {
          .nav-inner { gap: 6px; padding: 0 8px; }
          .nav-auth-btn { padding: 6px 10px; }
        }

        .nav-auth-logout {
          background: transparent;
          color: var(--jp-text-secondary, #515154);
          border: 1px solid var(--jp-border, rgba(0,0,0,0.1));
        }

        .nav-auth-logout:hover {
          color: var(--jp-text, #1d1d1f);
          border-color: var(--jp-text-secondary, #515154);
        }

        .theme-toggle {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          font-size: 13px;
          font-weight: 500;
          color: var(--jp-text-secondary, #515154);
          background: transparent;
          border: 1px solid var(--jp-border, rgba(0,0,0,0.1));
          cursor: pointer;
          transition: all 0.2s ease;
          flex-shrink: 0;
          font-family: inherit;
        }

        .theme-toggle:hover {
          color: var(--jp-text, #1d1d1f);
          border-color: var(--jp-text-secondary, #515154);
        }

        .theme-toggle svg {
          width: 16px;
          height: 16px;
        }

        .theme-toggle span {
          display: none;
        }

        @media (min-width: 480px) {
          .theme-toggle span {
            display: inline;
          }
        }

        /* Touch screens: 44px targets (this lives in a shadow root, so main.css cannot reach it). */
        @media (pointer: coarse) {
          .nav-brand,
          .nav-link,
          .nav-auth-user,
          .theme-toggle {
            min-height: 44px;
            min-width: 44px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
          }
          /* A block box (not inline-flex) so text-overflow: ellipsis applies. */
          .nav-auth-user { padding: 0 8px; display: block; line-height: 44px; }
        }

        /* Landscape phone (~375px tall): a 56px sticky bar is 15% of the screen. Slim it and let it
           scroll away; the page's own sticky parts (save-status banner) stay. 44px targets stay. */
        @media (max-height: 500px) and (orientation: landscape) {
          nav { position: static; }
          .nav-inner { height: auto; min-height: 48px; padding-block: 2px; }
          .nav-brand, .nav-link, .theme-toggle { padding-block: 0; }
          .top-nav { padding: 0 4px; scrollbar-width: none; }
          .top-nav::-webkit-scrollbar { display: none; }
        }

        /* A trip's cities need the full width to be reachable: on a phone they get their own
           scrolling row under the brand / account / theme buttons instead of a 60px sliver. */
        @media (max-width: 600px) {
          nav.has-dest .nav-inner { flex-wrap: wrap; height: auto; min-height: 56px; padding-block: 4px; }
          nav.has-dest .top-nav { order: 3; flex: 1 1 100%; }
          nav.has-dest .nav-auth { margin-left: auto; }
        }

        /* Narrower than ~400px even the single "My Trips" link is cut off beside the account
           buttons (Test, Sign out, theme), so the links drop to their own row there too. */
        @media (max-width: 400px) {
          .nav-inner { flex-wrap: wrap; height: auto; min-height: 56px; padding-block: 4px; }
          .top-nav { order: 3; flex: 1 1 100%; }
          .nav-auth { margin-left: auto; }
        }
      </style>
      <nav aria-label="${t('nav.main')}" class="${this.destinations.length > 0 ? 'has-dest' : ''}">
        <div class="nav-inner">
          <a href="${HOME_HREF}" class="nav-brand" aria-label="${t('nav.goHome')}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
              <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
            <span>${t('nav.home')}</span>
          </a>
          <ul class="top-nav">${this.renderNavLinks(currentPage)}</ul>
          <div class="nav-auth">
            <a class="nav-auth-user" hidden></a>
            <button type="button" class="nav-auth-btn nav-auth-login ${registrationEnabled() ? 'nav-auth-outline' : 'nav-auth-primary'}" hidden>${t('nav.signIn')}</button>
            <button type="button" class="nav-auth-btn nav-auth-signup nav-auth-primary" hidden>${t('nav.signUp')}</button>
            <button type="button" class="nav-auth-btn nav-auth-logout" hidden>${t('nav.signOut')}</button>
          </div>
          <button class="theme-toggle" type="button" aria-label="${t('nav.toggleTheme')}">${this.getThemeIcon(theme)}<span>${theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}</span></button>
        </div>
      </nav>`;
  }

  private renderNavLinks(currentPage: string): string {
    const dashboardActive = currentPage === 'dashboard';

    let links = '';
    links += `<li><a href="dashboard.html" class="nav-link${dashboardActive ? ' is-active' : ''}" ${dashboardActive ? 'aria-current="page"' : ''} title="${t('dashboard.title')}">${t('dashboard.title')}</a></li>`;

    // Dynamic destination links
    if (this.destinations.length > 0) {
      const params = new URLSearchParams(window.location.search);
      const currentTripId = params.get('tripId');
      const currentDestIndex = parseInt(params.get('destIndex') ?? '-1', 10);

      for (let i = 0; i < this.destinations.length; i++) {
        const dest = this.destinations[i]!;
        const idx = dest.index !== undefined ? dest.index : i;
        const href = `trip.html?tripId=${dest.tripId}&destIndex=${idx}`;
        const isActive =
          currentPage === 'trip' &&
          currentTripId === String(dest.tripId) &&
          currentDestIndex === idx;
        links += `<li><a href="${href}" class="nav-link${isActive ? ' is-active' : ''}" ${isActive ? 'aria-current="page"' : ''} title="${escapeHtml(dest.label)}">${escapeHtml(dest.label)}</a></li>`;
      }
    }

    return links;
  }

  private getCurrentPage(): string {
    const path = window.location.pathname;
    const filename = path.split('/').pop() ?? '';
    return filename.replace('.html', '') || 'index';
  }

  private getThemeIcon(theme: string): string {
    if (theme === 'dark') {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;
  }

  private setupEventListeners(): void {
    const themeBtn = this.shadow.querySelector('.theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        toggleTheme();
        const currentTheme = getTheme();
        themeBtn.innerHTML = `${this.getThemeIcon(currentTheme)}<span>${currentTheme === 'dark' ? t('nav.themeLight') : t('nav.themeDark')}</span>`;
      });
    }

    const loginBtn = this.shadow.querySelector<HTMLButtonElement>('.nav-auth-login');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => {
        login(new URL('dashboard.html', window.location.href).href);
      });
    }

    wireSignUpButton(
      this.shadow.querySelector<HTMLButtonElement>('.nav-auth-signup'),
      () => showSignUpNotice('unavailable'),
      new URL('dashboard.html', window.location.href).href,
    );

    const logoutBtn = this.shadow.querySelector<HTMLButtonElement>('.nav-auth-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        logout(new URL('index.html', window.location.href).href);
      });
    }
  }
}

customElements.define('travel-nav', TravelNav);
export default TravelNav;
