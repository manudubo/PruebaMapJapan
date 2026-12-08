/**
 * In-app language selector (I18N-01, docs/design/I18N-APP.md "Switch-on").
 *
 * A real <select> in the shared page footer (and in the profile page, WP-05), labelled in both languages ("Language / Idioma") and offering each
 * language by its own name, so someone who cannot read the current language can still find it. Choosing one saves it
 * (`setLocale`, which wins over the Keycloak claim and the browser) and reloads the page: pages render once and never
 * switch live. Nothing is mounted while Spanish is off (`VITE_SPANISH_UI=false`), when there is no footer, or twice.
 */
import { LOCALES, SPANISH_ENABLED, locale, setLocale, parseLocale, type Locale } from './locale';

export const LANGUAGE_SWITCH_ID = 'language-select';

/** Each language in its own words: never translated, so the list reads the same from either language. */
const NAMES: Record<Locale, string> = { en: 'English', es: 'Español' };

/** Visible label in both languages. */
const LABEL = 'Language / Idioma';

export interface LanguageSwitchOptions {
  /** Defaults to the build flag. */
  enabled?: boolean;
  /** Defaults to a full page reload. */
  reload?: () => void;
}

/** Id of the second selector, mounted in the profile page (WP-05): ids are unique, the footer keeps `language-select`. */
export const LANGUAGE_SWITCH_ACCOUNT_ID = 'language-select-account';

/** A page that wants the selector in its own content (the profile) marks the place with this attribute. */
export const LANGUAGE_SLOT_SELECTOR = '[data-language-slot]';

function build(id: string, options: LanguageSwitchOptions): { wrap: HTMLElement; select: HTMLSelectElement } {
  const wrap = document.createElement('span');
  wrap.className = 'language-switch';

  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = LABEL;

  const select = document.createElement('select');
  select.id = id;
  select.className = 'language-switch-select';
  for (const code of LOCALES) {
    const option = document.createElement('option');
    option.value = code;
    option.lang = code;
    option.textContent = NAMES[code];
    select.append(option);
  }
  select.value = locale();

  select.addEventListener('change', () => {
    const next = parseLocale(select.value);
    if (!next || next === locale()) return;
    setLocale(next);
    (options.reload ?? (() => window.location.reload()))();
  });

  wrap.append(label, select);
  return { wrap, select };
}

/**
 * Add the selector to the page footer and, when the page has a `[data-language-slot]` (the profile), a second one
 * there: on a phone the footer is five swipes away on a long page (F13). Returns the footer's <select>, or null when
 * nothing was mounted in the footer.
 */
export function mountLanguageSwitch(
  root: ParentNode = document,
  options: LanguageSwitchOptions = {},
): HTMLSelectElement | null {
  if (!(options.enabled ?? SPANISH_ENABLED)) return null;

  const slot = root.querySelector<HTMLElement>(LANGUAGE_SLOT_SELECTOR);
  if (slot && !slot.querySelector(`#${LANGUAGE_SWITCH_ACCOUNT_ID}`)) {
    slot.append(build(LANGUAGE_SWITCH_ACCOUNT_ID, options).wrap);
  }

  const footer = root.querySelector<HTMLElement>('.site-footer');
  // Account pages (dashboard, editor, profile) keep only the Privacy link: language and theme live in the profile.
  if (!footer || footer.hasAttribute('data-compact') || footer.querySelector(`#${LANGUAGE_SWITCH_ID}`)) return null;
  const { wrap, select } = build(LANGUAGE_SWITCH_ID, options);
  footer.append(wrap);
  return select;
}
