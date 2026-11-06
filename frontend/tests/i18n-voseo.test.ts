import { describe, expect, it } from 'vitest';
import { __CATALOGS_FOR_TESTS as CATALOGS } from '@/i18n';
import { __MESSAGES_FOR_TESTS as AUTH } from '@/auth/authMessages';

/**
 * Owner decision (2026-10-28): the whole product speaks Spanish with the Argentine "vos" ("iniciá", "revisá",
 * "podés", "tenés"), like the Keycloak theme and the e-mails, never the "tú" forms ("inicia", "revisa", "puedes").
 * This guard keeps the two styles from mixing in the Spanish catalogs. It is a short, explicit list of typical
 * "tú" forms, not a grammar checker: add a form here when one slips through.
 */

const TUTEO = [
  // imperatives
  'revisa', 'revísalo', 'inicia', 'escribe', 'escríbelo', 'elige', 'pide', 'crea', 'créala', 'agrega', 'espera', 'verifica',
  'confirma', 'recibe', 'recupera', 'planifica', 'contacta', 'mantén', 'ponle', 'mira', 'míralas', 'usa', 'úsala', 'vuelve',
  'reenvía', 'inténtalo', 'intenta', 'haz', 'ten',
  // present indicative
  'puedes', 'tienes', 'quieres', 'necesitas', 'sabes', 'vienes', 'eres', 'sales', 'prefieres',
  // pronoun
  'tú',
];

/** key -> forms allowed there, with the reason. Keep empty unless a word is not the "tú" verb. */
const EXCEPTIONS: Record<string, string[]> = {
  // "se vuelve a aplicar" (third person, "is applied again"), not the imperative "volvé"
  'catalog accountDelete.intro.stays.backups': ['vuelve'],
  'catalog deleted.backups.text': ['vuelve'],
  // "Se espera: x" ("Expected: x"), passive, not the imperative "esperá"
  'catalog accountDelete.confirm.hint': ['espera'],
  // "se crea un enlace" (passive, "a link is created"), not the imperative "creá"
  'catalog calendar.intro': ['crea'],
};

const WORD = (w: string): RegExp => new RegExp(`(?<![\\wáéíóúñü])${w}(?![\\wáéíóúñü])`, 'iu');

function* spanishTexts(): Generator<[string, string]> {
  for (const [key, value] of Object.entries(CATALOGS.es)) {
    const forms = typeof value === 'string' ? [value] : [value.one, value.other];
    for (const text of forms) yield [`catalog ${key}`, text];
  }
  for (const [key, text] of Object.entries(AUTH.es)) yield [`auth ${key}`, text];
}

describe('Spanish catalogs use "vos", not "tú"', () => {
  it('has no typical "tú" form (outside the documented exceptions)', () => {
    const found: string[] = [];
    for (const [where, text] of spanishTexts()) {
      const allowed = EXCEPTIONS[where] ?? [];
      for (const word of TUTEO) {
        if (!allowed.includes(word) && WORD(word).test(text)) found.push(`${where}: "${word}" in "${text}"`);
      }
    }
    expect(found, 'use the "vos" form (revisá, podés, tenés...)').toEqual([]);
  });

  it('the guard itself recognises the forms it is about', () => {
    expect(WORD('revisa').test('Revisa tu conexión')).toBe(true);
    expect(WORD('revisa').test('Revisá tu conexión')).toBe(false);
    expect(WORD('puedes').test('Si puedes, volvé')).toBe(true);
    expect(WORD('ten').test('Tenés tiempo, tengo uno')).toBe(false);
  });

  it('speaks "vos" where it addresses the person', () => {
    expect(CATALOGS.es['dashboard.signedOut.prompt']).toContain('Iniciá sesión');
    expect(CATALOGS.es['create.checkFields']).toBe('Revisá el nombre y las fechas.');
    expect(AUTH.es.recoverTitle).toBe('Recuperá el acceso');
    expect(AUTH.es.sessionEnded).toBe('Tu sesión terminó. Iniciá sesión para continuar.');
  });
});
