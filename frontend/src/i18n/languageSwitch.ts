/**
 * In-app language selector (I18N-01, docs/design/I18N-APP.md "Switch-on").
 *
 * A real <select> in the shared page footer, labelled in both languages ("Language / Idioma") and offering each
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

/** Add the selector to the page footer. Returns the <select>, or null when nothing was mounted. */
export function mountLanguageSwitch(
  root: ParentNode = document,
  options: LanguageSwitchOptions = {},
): HTMLSelectElement | null {
  if (!(options.enabled ?? SPANISH_ENABLED)) return null;
  const footer = root.querySelector<HTMLElement>('.site-footer');
  if (!footer || footer.querySelector(`#${LANGUAGE_SWITCH_ID}`)) return null;

  const wrap = document.createElement('span');
  wrap.className = 'language-switch';

  const label = document.createElement('label');
  label.htmlFor = LANGUAGE_SWITCH_ID;
  label.textContent = LABEL;

  const select = document.createElement('select');
  select.id = LANGUAGE_SWITCH_ID;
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
  footer.append(wrap);
  return select;
}
