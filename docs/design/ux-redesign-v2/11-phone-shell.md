# 11 Phone shell: top bar, theme choice, dashboard skeleton

Owner feedback: the phone editor is "overloaded with things and buttons, too many things misaligned"; a top bar that only holds a theme toggle "is nonsense and takes too much room". This module owns the shell (top bar, footer, profile settings, dashboard skeleton). The editor body is another module.

## What changed
- **Top bar on phones** (where the bottom bar shows: up to 640 px, not a short landscape): a brand strip. The TPlan logo only (plain text, not the Home link: the bottom bar has Home), on the same 16 px page gutter as the content (`--jp-gutter`), 43 px plus the hairline = **44 px** (was 48 + 1 = 49). `padding-top: var(--jp-safe-top)` keeps the top inset. The accessible name stays (`.brand-name`, visually hidden); the Home link and the "no duplicate" rules (WP-18) are unchanged. The not-yet-upgraded `<travel-nav>` reserves the same 44 px, so nothing shifts.
- **Theme choice**: a native labelled `<select>` (System / Light / Dark) in the shared footer next to "Language / Idioma" (every page, signed in or not) and an "Appearance" card in the profile next to the language card. `System` deletes the saved key and follows `prefers-color-scheme` live (the default); Light and Dark are saved under the same `theme` key the inline FOUC script reads. Both `theme-color` metas follow (as the old toggle did). Wide screens (641 px and up) keep the navbar toggle; the selector listens to `theme-changed` so it shows what the toggle chose. Code: `modules/themeSwitch.ts`, `setThemePreference` in `modules/theme.ts`, strings `theme.*` and `profile.appearance.*` (en and es).
- **Footer alignment** on phones: the two selectors are rows of one column (label left, field right, same width) instead of ragged inline groups; the profile fields share a width.
- **Dashboard skeleton**: the static placeholder held 244 px, the real first card is 254 px at 390 px (294 px from 481 px, placeholder was 284), because of the containers pass. Measured with `mockKeycloakLoggedIn` + `mockApi`: card 254 / 294, banner 190 (320 to 480 px) / 195 (481 and up). The skeleton now holds exactly that (card and Upcoming room match to the pixel at 320, 360, 390, 481 and 700 px); the spec expects 254 on phones and 294 from 481 px. Skeletons stay static and square.

## Numbers at 390x844 (measured; Chromium, `vite preview`, e2e mocks)
Height of everything above the first content (top bar height, then y of the first content element):

| Page | Bar before | Bar after | First content before | First content after |
|---|---|---|---|---|
| Landing (hero title) | 49 | 44 | 421 | 416 |
| Dashboard (greeting block / banner) | 49 | 44 | 111 | 106 |
| City page (first day group) | 49 | 44 | 632 | 627 |
| Trip page (first block) | 49 | 44 | 49 | 44 |
| Profile (first card) | 49 | 44 | 57 | 52 |

Every phone page gains 5 px and loses its only control row. The owner's "60 px" bar is the editor's own pinned bar, which belongs to the editor module; this module removes the shell's share. Desktop is unchanged (57 px bar). Skeleton card: 244 before, 254 after (real 254).

## Mobile lens
1. Journey and cost: "Choose how the app looks" (COVERAGE: settings). Footer selector: scroll to the end of any page, one tap on the field plus one to pick (estimated 2 taps); profile: Account tab, scroll to Appearance, 2 taps (estimated). The old toggle was 1 tap but glyph-only and, on a phone, took a whole row.
2. Thumb zone and keyboard: selects are native pickers (bottom sheet on phones), 44 px high; no text field, so no keyboard. The bar carries no control any more.
3. States: no network need, works offline; blocked storage: the choice applies for the session and the page still follows the OS (tested: `mobile-compat` storage-blocked case). Nothing can fail with a message to show.
4. Alternatives and reflow: a select is its own alternative to any gesture; fields are 44 px; footer rows wrap at narrow widths (flex-wrap), checked by `mobile-reflow-195`.
5. User data: one `localStorage` key `theme` (a per-viewer convenience, unchanged); `System` removes it. Nothing is sent.
6. Nothing repeated on screen: the theme control no longer sits in the top bar and the footer at once on a phone (only the footer, plus the profile card on that page, as the language selector already does by owner decision WP-05). The bar keeps no Home, Search or Account.
7. Coverage row: below.

## Evidence
- Unit: `theme-switch.test.ts` (options, persistence, System, metas, sync with the toggle), `bottom-nav.test.ts` (43 px strip, `.theme-toggle` hidden in the phone block), `site-es.test.ts` (footers).
- E2E updated deliberately: `mobile-bottom-nav`, `mobile-no-duplicate-controls`, `mobile-touch`, `mobile-compat`, `qa-followup` (no theme button on phones, strip 44 px, logo on the 16 px gutter in LTR and RTL, footer selector persists and System clears), `mobile-stable-load` (254 / 294).
- Screenshots in `docs/design/ux-redesign-v2/phone-shell/` (`before-*` and `after-*`; landing, city, dashboard, trip, profile; phone and desktop; light and dark; plus `after-dashboard-phone-light-scrolled-bottom.png`).
- Not run here: the specs that need a real Keycloak (`.auth/user.json`, `real-stack-*`, `editor-no-overflow`, `trip-edit-integration`).

## COVERAGE row text
| Phone shell | Open any page, choose how the app looks | The phone top bar is a 44 px brand strip (logo on the 16 px gutter, no theme button); the theme is a labelled System / Light / Dark selector in the footer and the profile; wide screens keep the toggle; the dashboard skeleton holds exactly the first card (254 / 294 px) | `theme-switch.test.ts`, `bottom-nav.test.ts`, `mobile-bottom-nav.spec.ts`, `mobile-no-duplicate-controls.spec.ts`, `mobile-touch.spec.ts`, `mobile-stable-load.spec.ts`; screenshots in `docs/design/ux-redesign-v2/phone-shell/` |
