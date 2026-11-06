import { describe, it, expect, afterEach } from 'vitest';
import { providerById } from '../src/data/aiProviders';
import { buildPrompt, languageRules, type PlanRequest } from '../src/modules/ai/prompt';
import { buildQuestionsPrompt, requestQuestions, validateQuestions, withTastesQuestion } from '../src/modules/ai/questions';
import { buildOutlinePrompt, validateOutline } from '../src/modules/ai/outline';
import { buildStopPrompt, validateStopPiece } from '../src/modules/ai/stopDetails';
import { buildHotelPrompt, validateHotelOptions } from '../src/modules/ai/hotelSuggest';
import { __resetLocaleForTests, setLocale } from '../src/i18n/locale';
import { outlineOf, router, stop, streamOf } from './helpers/aiStaged';

// The model writes in the page language: one English instruction for es, nothing for en. Shapes, keys and
// the validators do not change, and accented Spanish text passes them.

const KEY = 'AIzaSyFAKEKEYFORTESTS_1234567890abcdef';
const gemini = providerById('gemini')!;
const BASE: PlanRequest = { prompt: 'Comida y templos', days: 5, style: 'balanced', startDate: '2026-04-01' };
const ES: PlanRequest = { ...BASE, language: 'es' };
const EN: PlanRequest = { ...BASE, language: 'en' };
const WINDOW = { start: '2026-04-01', end: '2026-04-05' };
const MARK = 'Argentine voseo';

const route = outlineOf([stop('Kioto', '2026-04-01', '2026-04-05')], 'Japón clásico');
const outline = (() => {
  const v = validateOutline(route, WINDOW);
  if (!v.ok) throw new Error('setup');
  return v.outline;
})();
const STOPCTX = { outline, stopIndex: 0, chunk: { start: '2026-04-01', end: '2026-04-05' }, chunkIndex: 0, chunkCount: 1 };

afterEach(() => __resetLocaleForTests());

describe('language instruction in every prompt that produces user-visible text', () => {
  const systems = (r: PlanRequest): Record<string, string> => ({
    full: buildPrompt(r).system,
    questions: buildQuestionsPrompt(r).system,
    route: buildOutlinePrompt(r).system,
    stop: buildStopPrompt({ ...STOPCTX, request: r }).system,
    hotel: buildHotelPrompt(r, outline.stops[0]!).system,
  });

  it('es adds one English instruction to each of them', () => {
    for (const [name, system] of Object.entries(systems(ES))) {
      expect(system, name).toContain(MARK);
      expect(system, name).toContain('do not translate proper names');
      expect(system, name).toContain('JSON keys');
    }
  });

  it('en adds nothing', () => {
    for (const [name, system] of Object.entries(systems(EN))) expect(system, name).not.toMatch(/Spanish|voseo/);
    expect(languageRules(EN)).toEqual([]);
  });

  it('without an explicit language it follows the page language at request time', () => {
    expect(buildQuestionsPrompt(BASE).system).not.toContain(MARK);
    setLocale('es');
    expect(buildQuestionsPrompt(BASE).system).toContain(MARK);
    expect(buildOutlinePrompt(BASE).system).toContain(MARK);
    setLocale('en');
    expect(buildOutlinePrompt(BASE).system).not.toContain(MARK);
  });

  it('keeps shapes and the rest of the prompt unchanged', () => {
    const strip = (s: string): string => s.split('\n').filter((l) => !/voseo|JSON keys, the JSON shape/.test(l)).join('\n');
    expect(strip(buildOutlinePrompt(ES).system)).toBe(buildOutlinePrompt(EN).system);
    expect(strip(buildStopPrompt({ ...STOPCTX, request: ES }).system)).toBe(buildStopPrompt({ ...STOPCTX, request: EN }).system);
    expect(buildOutlinePrompt(ES).user).toBe(buildOutlinePrompt(EN).user);
  });

  it('the request that goes out carries the instruction', async () => {
    const r = router({ questions: () => streamOf({ questions: [{ id: 'who', text: '¿Quiénes viajan?', type: 'single', options: ['Solo', 'En pareja'] }] }) });
    const res = await requestQuestions({ provider: gemini, apiKey: KEY, request: ES, fetchImpl: r.fetch });
    expect(r.calls[0]!.system).toContain(MARK);
    expect(res.ok && res.questions[0]!.text).toBe('¿Quiénes viajan?');
  });
});

describe('validators accept Spanish text', () => {
  it('questions: accents, inverted marks and eñe survive; follow-ups still match', () => {
    const v = validateQuestions({
      questions: [
        { id: 'ritmo', text: '¿Qué ritmo preferís para el viaje?', type: 'single', options: ['Tranquilo', 'Intenso', 'Con muchas caminatas'] },
        { id: 'comida', text: '¿Alguna restricción alimentaria?', type: 'text', options: [], showIf: { id: 'ritmo', value: 'Con muchas caminatas' } },
      ],
    });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.questions[0]!.text).toBe('¿Qué ritmo preferís para el viaje?');
    expect(v.questions[1]!.showIf).toEqual({ id: 'ritmo', value: 'Con muchas caminatas' });
  });

  it('a Spanish "what do you enjoy" question is replaced by the app tastes question like the English one', () => {
    const qs = validateQuestions({
      questions: [
        { id: 'gustos', text: '¿Qué es lo que más disfrutás?', type: 'multi', options: ['Comida', 'Arte'] },
        { id: 'ritmo', text: '¿Qué ritmo preferís?', type: 'single', options: ['A', 'B'] },
      ],
    });
    if (!qs.ok) throw new Error('setup');
    expect(withTastesQuestion(qs.questions).map((q) => q.id)).toEqual(['tastes', 'ritmo']);
  });

  it('route and stop details: accented names, labels and tips are kept', () => {
    const o = validateOutline({ ...route, name: 'Japón: templos y jardines', description: 'Un viaje tranquilo por Kioto y Nara.' }, WINDOW);
    expect(o.ok && o.outline.name).toBe('Japón: templos y jardines');
    const piece = validateStopPiece(
      { days: [{ date: '2026-04-01', label: 'Día de templos', activities: [{ name: 'Fushimi Inari', time: '08:00', notes: 'Andá temprano para evitar a la multitud; llevá calzado cómodo.', is_optional: false, lat: 34.9671, lng: 135.7727 }] }] },
      outline.stops[0]!,
      { start: '2026-04-01', end: '2026-04-01' },
    );
    expect(piece.ok && piece.piece.days[0]!.activities[0]!.notes).toContain('Andá temprano');
    expect(piece.ok && piece.piece.days[0]!.label).toBe('Día de templos');
  });

  it('hotel suggestions: accented reasons pass and markup is still removed', () => {
    const v = validateHotelOptions({ options: [{ name: 'Hotel Kioto', why: 'Cerca de la estación, ideal para recorrer a pie', area: 'Kioto <b>centro</b>' }] }, outline.stops[0]!);
    expect(v.ok && v.options[0]!.why).toBe('Cerca de la estación, ideal para recorrer a pie');
    expect(JSON.stringify(v)).not.toMatch(/[<>]/);
  });
});
