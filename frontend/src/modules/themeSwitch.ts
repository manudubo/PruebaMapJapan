/**
 * Theme selector: a real <select> (System / Light / Dark) with a visible label, like the language selector next to it
 * (src/i18n/languageSwitch.ts). It is where the choice lives on phones, where the top bar is only the logo: in the shared
 * footer of every page (signed in or not) and in the profile page's own card (`[data-theme-slot]`).
 *
 * "System" is the default and follows the OS live; Light and Dark are saved (module theme.ts). The wide-screen top bar keeps
 * its toggle, so the selector listens to `theme-changed` and shows what that toggle chose.
 */
import { t } from '@/i18n';
import { getThemePreference, setThemePreference, type ThemePreference } from '@/modules/theme';

export const THEME_SWITCH_ID = 'theme-select';
/** Second selector, in the profile page: ids are unique, the footer keeps `theme-select`. */
export const THEME_SWITCH_ACCOUNT_ID = 'theme-select-account';
export const THEME_SLOT_SELECTOR = '[data-theme-slot]';

const CHOICES: { value: ThemePreference; key: 'theme.system' | 'theme.light' | 'theme.dark' }[] = [
  { value: 'system', key: 'theme.system' },
  { value: 'light', key: 'theme.light' },
  { value: 'dark', key: 'theme.dark' },
];

function build(id: string): { wrap: HTMLElement; select: HTMLSelectElement } {
  const wrap = document.createElement('span');
  wrap.className = 'language-switch theme-switch';

  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = t('theme.label');

  const select = document.createElement('select');
  select.id = id;
  select.className = 'language-switch-select theme-switch-select';
  for (const c of CHOICES) {
    const option = document.createElement('option');
    option.value = c.value;
    option.textContent = t(c.key);
    select.append(option);
  }
  select.value = getThemePreference();

  select.addEventListener('change', () => setThemePreference(select.value as ThemePreference));
  // The navbar toggle (wide screens) or the OS changed the theme: show the stored choice.
  window.addEventListener('theme-changed', () => {
    select.value = getThemePreference();
  });

  wrap.append(label, select);
  return { wrap, select };
}

/** Add the selector to the footer and, on a page with a `[data-theme-slot]` (the profile), to that card too. Idempotent. */
export function mountThemeSwitch(root: ParentNode = document): HTMLSelectElement | null {
  const slot = root.querySelector<HTMLElement>(THEME_SLOT_SELECTOR);
  if (slot && !slot.querySelector(`#${THEME_SWITCH_ACCOUNT_ID}`)) {
    slot.append(build(THEME_SWITCH_ACCOUNT_ID).wrap);
  }
  const footer = root.querySelector<HTMLElement>('.site-footer');
  if (!footer || footer.hasAttribute('data-compact') || footer.querySelector(`#${THEME_SWITCH_ID}`)) return null;
  const { wrap, select } = build(THEME_SWITCH_ID);
  footer.append(wrap);
  return select;
}
