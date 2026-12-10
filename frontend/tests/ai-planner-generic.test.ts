// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { en as enAi } from '../src/i18n/catalog/en/ai';
import { es as esAi } from '../src/i18n/catalog/es/ai';
import { en as enEditor } from '../src/i18n/catalog/en/editor';
import { es as esEditor } from '../src/i18n/catalog/es/editor';
import { en as enDash } from '../src/i18n/catalog/en/dashboard';
import { es as esDash } from '../src/i18n/catalog/es/dashboard';
import { __resetLocaleForTests, setLocale } from '../src/i18n/locale';
import { QuestionCarousel } from '../src/modules/ai/carousel';
import { tidyLabel } from '../src/modules/ai/draft';
import { TASTES } from '../src/modules/ai/tastes';
import type { Question } from '../src/modules/ai/questions';
import { stopDatesText } from '../src/pages/aiPlannerStages';
import { dayHeading } from '../src/pages/aiPlannerView';

// V4-03: the planner is for any place in the world. No Japan or Asia wording in what the planner and the copy next to it say
// (the Japan 2026 demo data is real data and stays), the question counter does not jump, dates use the app's own format.

const BIAS = /japan|jap[oó]n|temple|templo|kyoto|kioto|osaka|tokyo|tokio|hikari|ramen|shinkansen|\basia\b/i;

afterEach(() => __resetLocaleForTests());

describe('no Japan or Asia bias in the planner and the copy around it', () => {
  it('the planner catalog (en and es) has none', () => {
    for (const [lang, cat] of [['en', enAi], ['es', esAi]] as const) {
      for (const [key, value] of Object.entries(cat)) {
        const text = typeof value === 'string' ? value : Object.values(value).join(' ');
        expect(text, `${lang} ${key}`).not.toMatch(BIAS);
      }
    }
  });

  it('the taste list that reaches the prompt has none', () => {
    expect(TASTES.join(' ')).not.toMatch(BIAS);
    expect(TASTES).toContain('Culture and history');
  });

  it('the examples and placeholders of the editor and the create form have none', () => {
    const keys = ['editor.city.dayTitlePlaceholder', 'editor.city.addPlaceholder', 'editor.route.searchPlaceholder', 'editor.route.emptyBody', 'editor.trip.namePlaceholder', 'editor.budget.exampleDesc', 'editor.cp.placeholder', 'editor.pv.citiesEmpty'] as const;
    for (const k of keys) {
      expect(String(enEditor[k]), `en ${k}`).not.toMatch(BIAS);
      expect(String(esEditor[k]), `es ${k}`).not.toMatch(BIAS);
    }
    expect(String(enDash['create.namePlaceholder'])).not.toMatch(BIAS);
    expect(String(esDash['create.namePlaceholder'])).not.toMatch(BIAS);
  });
});

describe('the question counter never jumps', () => {
  const QS: Question[] = [
    { id: 'tastes', text: 'Enjoy?', type: 'multi', options: ['A', 'B'] },
    { id: 'who', text: 'Who?', type: 'single', options: ['Solo', 'Family'] },
    { id: 'kids', text: 'Kids?', type: 'single', options: ['Under 5', 'Over 5'], showIf: { id: 'who', value: 'Family' } },
    { id: 'age', text: 'Ages?', type: 'single', options: ['x', 'y'], showIf: { id: 'kids', value: 'Under 5' } },
    { id: 'budget', text: 'Budget?', type: 'single', options: ['Low', 'High'] },
    { id: 'must', text: 'Must see?', type: 'text', options: [] },
  ];

  it('keeps one total from the first question to the last, with or without follow-ups', () => {
    const c = new QuestionCarousel(QS);
    const seen: string[] = [];
    const answers: Record<string, string[]> = { who: ['Family'], kids: ['Under 5'] };
    while (!c.finished) {
      const q = c.current!;
      const { n, of, followUp } = c.position;
      seen.push(`${n}/${of}${followUp ? 'f' : ''}`);
      c.answer(answers[q.id] ?? []);
      c.next();
    }
    // Four main questions; the two follow-ups carry their parent's number and are marked.
    expect(seen).toEqual(['1/4', '2/4', '2/4f', '2/4f', '3/4', '4/4']);
  });
});

describe('dates and labels', () => {
  it('a stop range uses the app date format, in the page language, with no ISO and no hyphen separator', () => {
    expect(stopDatesText('2026-04-01', '2026-04-04')).toBe('1 Apr 2026 – 4 Apr 2026 · 3 nights');
    expect(stopDatesText('2026-04-01', '2026-04-02')).toBe('1 Apr 2026 – 2 Apr 2026 · 1 night');
    expect(stopDatesText('2026-04-01', '2026-04-01')).toBe('1 Apr 2026 · day trip');
    setLocale('es');
    expect(stopDatesText('2026-04-01', '2026-04-04')).toMatch(/^1 abr 2026 – 4 abr 2026 · 3 noches$/);
  });

  it('a day heading is a short date and the label, and no separator hangs at the end', () => {
    expect(dayHeading('2026-04-04', 'Shinjuku -')).toBe('Sat 4 Apr: Shinjuku');
    expect(dayHeading('2026-04-04', ' - Old town: ')).toBe('Sat 4 Apr: Old town');
    expect(dayHeading('2026-04-04', null)).toBe('Sat 4 Apr');
    expect(dayHeading('2026-04-04', '  - ')).toBe('Sat 4 Apr');
  });

  it('tidyLabel keeps inner separators', () => {
    expect(tidyLabel('Old town - markets -')).toBe('Old town - markets');
    expect(tidyLabel('Asakusa –')).toBe('Asakusa');
  });
});
