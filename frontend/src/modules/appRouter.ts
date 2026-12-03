/**
 * In-document handoff from the trip page to the editor (docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md, CL3).
 *
 * Every full page load re-runs the Keycloak session check (about 2.6 s measured). Opening the editor from the trip page
 * therefore swaps the page INSIDE the same document: the editor's HTML shell replaces the trip page's, the trip page is
 * torn down (modules/appViews.ts), the editor starts, and the address becomes trip-edit.html?tripId=N with pushState.
 * `keycloak.ts` keeps its state in the module, so the editor's watchAuth joins the check that already answered.
 *
 * Rules that keep it safe:
 * - Anything unusual is the normal navigation, never an error: modified or non-primary click, target/download, another
 *   origin, another page, `?slug=` (public view), a failed download, a shell that is not the editor's. The visitor
 *   ends up where the link points, only slower.
 * - The editor module is downloaded BEFORE the trip page is touched; once teardown starts there is no way back, so the
 *   one failure left (the editor throwing while it starts) reloads the editor URL.
 * - Back from the editor to the trip page is a normal navigation (a reload): the trip page is not re-mountable yet.
 * - Visuals are the editor's own: its shell, its stylesheets (the trip-only ones are disabled), its title.
 */
import { currentView, deferEntryStart } from './appViews';

/** What the router needs from the editor entry (pages/trip-edit.ts). */
export interface EditorEntry {
  initTripEdit(): void;
}

export interface Shell {
  /** The editor's `.container` and snackbar, ready to insert. */
  nodes: HTMLElement[];
  title: { i18n: string | null; text: string };
  description: { content: string; i18n: string | null } | null;
  /** Absolute hrefs of the stylesheets the editor page links. */
  stylesheets: string[];
}

export interface RouterDeps {
  /** Downloads the editor module WITHOUT starting it (the entry checks isEntryStartDeferred). */
  loadEditor: () => Promise<EditorEntry>;
  /** Fetches and parses the editor shell; null when it cannot be used. Default: fetch of the page itself. */
  fetchShell?: (url: URL) => Promise<Shell | null>;
  /** Normal navigation. Default: location.assign. */
  navigate?: (url: string) => void;
  reload?: () => void;
}

const EDITOR_PAGE = 'trip-edit.html';

/**
 * The editor URL a click on `link` would open in the same document, or null when the browser must handle it.
 * Pure: reads the event and the link, touches nothing.
 */
export function editorTarget(link: HTMLAnchorElement | null, ev: MouseEvent, here: URL): URL | null {
  if (!link || ev.defaultPrevented) return null;
  if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return null;
  const target = link.getAttribute('target');
  if (target && target !== '_self') return null;
  if (link.hasAttribute('download')) return null;
  const href = link.getAttribute('href');
  if (!href || href === '#') return null;
  let url: URL;
  try {
    url = new URL(link.href, here);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  if (!url.pathname.endsWith(`/${EDITOR_PAGE}`)) return null;
  const q = url.searchParams;
  if (q.has('slug')) return null; // public view: never the owner's editor
  const wantsTrip = /^\d+$/.test(q.get('tripId') ?? '');
  if (!wantsTrip && q.get('new') !== '1') return null;
  return url;
}

/** Parses the editor page's HTML into what the swap needs; null when it is not the editor shell. */
export function parseEditorShell(html: string, base: URL): Shell | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.getElementById('te-workspace')) return null;
  const nodes = Array.from(doc.body.querySelectorAll<HTMLElement>(':scope > .container, :scope > .te-snackbar')).map(
    (n) => document.importNode(n, true),
  );
  if (nodes.length === 0) return null;
  const titleEl = doc.querySelector('title');
  const desc = doc.querySelector('meta[name="description"]');
  return {
    nodes,
    title: { i18n: titleEl?.getAttribute('data-i18n') ?? null, text: titleEl?.textContent ?? '' },
    description: desc ? { content: desc.getAttribute('content') ?? '', i18n: desc.getAttribute('data-i18n-attr') } : null,
    stylesheets: Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map(
      (l) => new URL(l.getAttribute('href') ?? '', base).href,
    ),
  };
}

async function fetchEditorShell(url: URL): Promise<Shell | null> {
  // The page itself, without the query: the shell is the same for every trip and this is the copy the service worker holds.
  const shellUrl = new URL(url.href);
  shellUrl.search = '';
  shellUrl.hash = '';
  const res = await fetch(shellUrl.href, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
  if (!res.ok) return null;
  return parseEditorShell(await res.text(), shellUrl);
}

function sameHref(a: string, b: string): boolean {
  return new URL(a, document.baseURI).href === new URL(b, document.baseURI).href;
}

/**
 * Downloading the editor module makes the bundler add the editor's stylesheets to the page that is still the trip page.
 * They are kept off (media "not all") from the moment they appear, and turned on by swapStyles once the page swaps.
 * Returns the function that stops watching.
 */
function holdNewStyles(): () => void {
  const hold = (records: MutationRecord[]): void => {
    for (const r of records) {
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLLinkElement && n.rel === 'stylesheet' && n.dataset['handoffHeld'] === undefined) {
          n.dataset['handoffHeld'] = n.getAttribute('media') ?? '';
          n.media = 'not all';
        }
      });
    }
  };
  const observer = new MutationObserver(hold);
  observer.observe(document.head, { childList: true });
  return () => {
    hold(observer.takeRecords()); // links added in the last moments still count
    observer.disconnect();
  };
}

/** Puts a held stylesheet back as it was (its own media, or none). */
function release(link: HTMLLinkElement): void {
  const held = link.dataset['handoffHeld'];
  if (held === undefined) return;
  if (held) link.media = held;
  else link.removeAttribute('media');
  delete link.dataset['handoffHeld'];
}

/** Replaces the page's stylesheets with the editor's: the trip-only ones are disabled, the missing ones added. */
function swapStyles(wanted: readonly string[]): void {
  const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  for (const link of links) {
    if (!wanted.some((w) => sameHref(w, link.href))) link.disabled = true;
    else {
      link.disabled = false;
      release(link);
    }
  }
  for (const href of wanted) {
    if (!links.some((l) => sameHref(l.href, href))) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      document.head.append(link);
    }
  }
}

function swapHead(shell: Shell): void {
  const titleEl = document.querySelector('title');
  if (titleEl) {
    if (shell.title.i18n) titleEl.setAttribute('data-i18n', shell.title.i18n);
    else titleEl.removeAttribute('data-i18n');
    titleEl.textContent = shell.title.text;
  }
  document.title = shell.title.text;
  const meta = document.querySelector('meta[name="description"]');
  if (meta && shell.description) {
    meta.setAttribute('content', shell.description.content);
    if (shell.description.i18n) meta.setAttribute('data-i18n-attr', shell.description.i18n);
    else meta.removeAttribute('data-i18n-attr');
  }
}

function swapBody(shell: Shell): void {
  const old = Array.from(document.body.querySelectorAll<HTMLElement>(':scope > .container, :scope > .te-snackbar'));
  const anchor = old[0] ?? null;
  for (const node of shell.nodes) {
    if (anchor?.parentNode) anchor.parentNode.insertBefore(node, anchor);
    else document.body.append(node);
  }
  for (const n of old) n.remove();
}

let inEditor = false;

/**
 * Installs the click handler (and the Back guard once the swap happened). Returns the function that removes them.
 * Nothing is intercepted until the visitor clicks an editor link.
 */
export function installAppRouter(deps: RouterDeps): () => void {
  const navigate = deps.navigate ?? ((url: string) => { window.location.assign(url); });
  const reload = deps.reload ?? (() => { window.location.reload(); });
  const fetchShell = deps.fetchShell ?? fetchEditorShell;
  let busy = false;
  const life = new AbortController();

  async function handoff(url: URL): Promise<void> {
    busy = true;
    const stopHolding = holdNewStyles();
    try {
      deferEntryStart();
      const [editor, shell] = await Promise.all([deps.loadEditor(), fetchShell(url)]);
      if (!shell || life.signal.aborted) {
        navigate(url.href);
        return;
      }
      // Point of no return: the trip page is stopped, so from here a failure reloads the editor URL.
      const view = currentView();
      if (view?.name !== 'trip') {
        navigate(url.href);
        return;
      }
      view.teardown();
      swapStyles(shell.stylesheets);
      swapHead(shell);
      swapBody(shell);
      window.history.pushState({ handoff: 'editor' }, '', url.href);
      inEditor = true;
      window.scrollTo(0, 0);
      try {
        editor.initTripEdit();
      } catch {
        reload();
      }
    } catch {
      navigate(url.href);
    } finally {
      stopHolding();
      busy = false;
    }
  }

  document.addEventListener(
    'click',
    (ev) => {
      if (busy || inEditor) return;
      const link = ev.target instanceof Element ? ev.target.closest<HTMLAnchorElement>('a[href]') : null;
      const url = editorTarget(link, ev, new URL(window.location.href));
      if (!url) return;
      if (currentView()?.name !== 'trip') return;
      ev.preventDefault();
      void handoff(url);
    },
    { signal: life.signal },
  );

  // Back from the in-document editor to the trip page: the trip page cannot be mounted again, so load it normally.
  window.addEventListener(
    'popstate',
    () => {
      if (inEditor && !window.location.pathname.endsWith(`/${EDITOR_PAGE}`)) reload();
    },
    { signal: life.signal },
  );

  return () => { life.abort(); };
}

/** Test-only: forget that the editor took over the document. */
export function __resetAppRouterForTests(): void {
  inEditor = false;
}
