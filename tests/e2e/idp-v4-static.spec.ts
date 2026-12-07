import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { LOGIN_DIR, THEME_DIR, THEME_NAME } from './fixtures/idp-theme/theme-dir.cjs';

/**
 * V4-06 (docs/design/ux-redesign-v4/V4-06-idp-email.md): static checks of the japan-trip-v4 changes.
 * Only meaningful for v4 and later (v1-v3 are frozen and do not have them), so it registers nothing otherwise.
 *
 *   cd tests && SKIP_REAL_AUTH=1 IDP_THEME=japan-trip-v4 npx playwright test idp-v4-static --project=chromium
 */
const applies = !['japan-trip', 'japan-trip-v2', 'japan-trip-v3'].includes(THEME_NAME);
const read = (file: string) => fs.readFileSync(path.join(LOGIN_DIR, file), 'utf-8');

if (applies) {
  test.describe('V4-06 identity box and password shortcut', () => {
    const template = read('template.ftl');
    const css = read('resources/css/login.css');

    test('the e-mail in the identity box is never allowed to break anywhere (no overflow-wrap: anywhere)', () => {
      const user = /\.jp-user__name \{([^}]*)\}/.exec(css)![1]!;
      expect(user).not.toMatch(/anywhere|break-all/);
      expect(user).toMatch(/overflow-wrap:\s*break-word/);
      expect(/\.jp-user \{([^}]*)\}/.exec(css)![1]).toMatch(/flex-wrap:\s*wrap/);
    });

    test('the passkey step offers "Use a password instead" as the chooser own post, read defensively', () => {
      expect(template).toContain("(pageId!'')?starts_with('webauthn-authenticate')");
      expect(template).toContain('<#attempt>');
      expect(template).toContain('<#recover>');
      expect(template).toMatch(/<form id="kc-use-password-form"[^>]*data-jp-once[^>]*action="\$\{url\.loginAction\}" method="post">/);
      expect(template).toContain('name="authenticationExecution" value="${jpPasswordExecution}"');
      expect(template).toContain('id="jp-use-password"');
      expect(template).toContain('msg("jpUsePassword")');
      // passkey-first is untouched: "Try another way" still exists for any other way
      expect(template).toContain('id="try-another-way"');
    });

    test('no ?no_esc was added (SEC-11 whitelist): same count as the frozen v3 template', () => {
      const v3 = fs.readFileSync(path.join(path.dirname(THEME_DIR), 'japan-trip-v3/login/template.ftl'), 'utf-8');
      expect(template.match(/\?no_esc/g)?.length ?? 0).toBe(v3.match(/\?no_esc/g)?.length ?? 0);
    });

    test('the message exists in both languages', () => {
      for (const lang of ['en', 'es']) {
        expect(read(`messages/messages_${lang}.properties`)).toMatch(/^jpUsePassword=\S.+$/m);
      }
    });
  });
}
