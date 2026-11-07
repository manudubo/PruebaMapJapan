/**
 * Opt-in LIVE check of the "Plan with AI" pipeline against a real provider. NOT part of CI.
 *
 *   AI_LIVE_KEY=... npm run ai:live --workspace=frontend
 *
 * Environment:
 *   AI_LIVE_KEY       required: your own provider key (read from the environment only, never printed)
 *   AI_LIVE_PROVIDER  gemini (default) | openai | openrouter
 *   AI_LIVE_DAYS      trip length, 1 to 31 (default 10)
 *   AI_LIVE_MODEL     model for the stop details (default: the provider's fast model)
 *   AI_LIVE_LANG      en (default) | es: the language the model is asked to write in (as when the page is Spanish)
 *
 * It runs the same modules the app uses: questions, route, simulated per-city tastes with fixed answers,
 * a draft per stop with two requests at a time, one hotel suggestion (mini request) for the first city, and
 * the final assembly and validation. It prints ONLY numbers and short codes: seconds to the first byte and
 * in total per request, the models used, retries, fallback hops, stops done or failed, activity count and
 * the verdict. Never the key, the prompts or any text of an answer.
 *
 * Exit code: 0 assembled with no error and no failed stop; 1 otherwise; 2 when the key is missing or an
 * option is invalid (no request is made).
 */

import '../src/i18n/areas/ai';
import { AI_PROVIDERS, providerById, type AiProvider } from '../src/data/aiProviders';
import { CityPlan } from '../src/modules/ai/cityPlan';
import { draftCounts } from '../src/modules/ai/draft';
import { requestHotelOptions } from '../src/modules/ai/hotelSuggest';
import { stageModels } from '../src/modules/ai/modelPolicy';
import { requestOutline } from '../src/modules/ai/outline';
import { endDateOf, type PlanRequest } from '../src/modules/ai/prompt';
import { AiProviderError } from '../src/modules/ai/providers';
import { preferencesBlock, requestQuestions, withTastesQuestion, type Answers } from '../src/modules/ai/questions';
import { StagedSession } from '../src/modules/ai/staged';

export interface LiveDeps {
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Milliseconds clock (default performance.now). */
  now?: () => number;
  /** Today as YYYY-MM-DD; the trip starts 30 days later. */
  today?: string;
  retryDelaysMs?: readonly number[];
  out?: (line: string) => void;
}

interface Timing {
  task: string;
  model: string;
  firstByteS: number | null;
  totalS: number | null;
  status: number | null;
}

const secs = (ms: number | null): string => (ms === null ? 'never' : `${(ms / 1000).toFixed(1)} s`);

/** Fetch wrapper that records, per request, only the task name, the model id and the timings. */
function timedFetch(base: typeof fetch, log: Timing[], now: () => number): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = typeof init?.body === 'string' ? init.body : '';
    const task = /Task: ([a-z ]+)\./.exec(body)?.[1] ?? 'request';
    const model = /\/models\/([^/:?]+)[:/?]/.exec(url)?.[1] ?? /"model"\s*:\s*"([^"]+)"/.exec(body)?.[1] ?? 'unknown';
    const rec: Timing = { task, model, firstByteS: null, totalS: null, status: null };
    log.push(rec);
    const t0 = now();
    const res = await base(input, init);
    rec.status = res.status;
    if (!res.body) {
      rec.firstByteS = rec.totalS = now() - t0;
      return res;
    }
    const ts = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        rec.firstByteS ??= now() - t0;
        controller.enqueue(chunk);
      },
      flush() {
        rec.totalS = now() - t0;
      },
    });
    return new Response(res.body.pipeThrough(ts), { status: res.status, statusText: res.statusText, headers: res.headers });
  }) as typeof fetch;
}

/** The tastes every simulated city card answers with, and the answers to the model's own questions. */
const FIXED_TASTES = ['Food and markets', 'Photography'];

export async function runLiveCheck(deps: LiveDeps): Promise<number> {
  const out = deps.out ?? ((l: string) => console.log(l));
  const key = (deps.env['AI_LIVE_KEY'] ?? '').trim();
  if (!key) {
    out('AI_LIVE_KEY is not set. Nothing was sent. Set it in the environment, for example:');
    out('  AI_LIVE_KEY=YOUR_KEY_HERE npm run ai:live --workspace=frontend');
    return 2;
  }
  const providerId = deps.env['AI_LIVE_PROVIDER'] || 'gemini';
  const provider: AiProvider | undefined = providerById(providerId);
  if (!provider) {
    out(`Unknown AI_LIVE_PROVIDER. Use one of: ${AI_PROVIDERS.map((p) => p.id).join(', ')}.`);
    return 2;
  }
  const days = Number(deps.env['AI_LIVE_DAYS'] || 10);
  if (!Number.isInteger(days) || days < 1 || days > 31) {
    out('AI_LIVE_DAYS must be a whole number from 1 to 31.');
    return 2;
  }

  const lang = (deps.env['AI_LIVE_LANG'] || 'en').toLowerCase();
  if (lang !== 'en' && lang !== 'es') {
    out('AI_LIVE_LANG must be en or es.');
    return 2;
  }

  const now = deps.now ?? (() => performance.now());
  const log: Timing[] = [];
  const fetchImpl = timedFetch(deps.fetchImpl ?? fetch, log, now);
  const today = deps.today ?? new Date().toISOString().slice(0, 10);
  const startDate = endDateOf(today, 31); // today + 30 days
  const request: PlanRequest = { prompt: 'A food and culture trip with the best-known highlights.', days, style: 'balanced', startDate, language: lang };
  const window = { start: startDate, end: endDateOf(startDate, days) };
  const models = stageModels(provider, deps.env['AI_LIVE_MODEL'] ?? '');
  const retryDelaysMs = deps.retryDelaysMs;
  let retries = 0;
  let fallbacks = 0;
  const onRetry = (): void => void (retries += 1);
  const onFallback = (): void => void (fallbacks += 1);
  const t0 = now();

  const verdict = (code: number, text: string): number => {
    printTimings(out, log);
    out(`Models: questions/route ${models.questions}, details ${models.details}`);
    out(`Retries: ${retries}. Fallback hops: ${fallbacks}.`);
    out(`Total: ${secs(now() - t0)}`);
    out(`Verdict: ${text}`);
    return code;
  };
  const failWords = (err: unknown): string => (err instanceof AiProviderError ? `provider error (${err.kind})` : 'unexpected error');

  try {
    // 1. Questions (one request), answered with fixed choices: the first option of each, the tastes chips.
    let preferences = '';
    const q = await requestQuestions({ provider, apiKey: key, model: models.questions, request, fetchImpl });
    if (q.ok) {
      const questions = withTastesQuestion(q.questions);
      const answers: Answers = {};
      for (const question of questions) {
        if (question.id === 'tastes') answers[question.id] = FIXED_TASTES;
        else if (question.type !== 'text') answers[question.id] = [question.options[0]!];
      }
      preferences = preferencesBlock(questions, answers);
      out(`Questions: ${questions.length} (answered with fixed choices)`);
    } else {
      out('Questions: skipped (the stage never blocks)');
    }

    // 2. Route.
    const route = await requestOutline({ provider, apiKey: key, model: models.route, fallbackModels: models.fallbackFor(models.route), onFallback, onRetry, request, preferences, fetchImpl, retryDelaysMs });
    if (!route.ok) return verdict(1, `FAILED: the route did not pass the checks (${route.errors.length} problem${route.errors.length === 1 ? '' : 's'})`);
    out(`Route: ${route.outline.stops.length} stops`);

    // 3. Details per stop, two at a time; the tastes of each city start its draft, the hotel never holds it back.
    const session = new StagedSession({
      provider,
      apiKey: key,
      model: models.details,
      fallbackModels: models.fallbackFor(models.details),
      request,
      outline: route.outline,
      window,
      preferences,
      fetchImpl,
      retryDelaysMs,
      onChange: (e) => {
        if (e.type === 'retry') retries += 1;
        if (e.type === 'fallback') fallbacks += 1;
      },
    });
    const plan = new CityPlan(session, FIXED_TASTES);
    let hotelAsked = false;
    while (plan.step) {
      const step = plan.step;
      if (step.kind === 'tastes') {
        plan.answerTastes(FIXED_TASTES);
      } else if (!hotelAsked) {
        hotelAsked = true;
        const stop = route.outline.stops[step.stop]!;
        const h = await requestHotelOptions({ provider, apiKey: key, model: models.route, fallbackModels: models.fallbackFor(models.route), onFallback, onRetry, request, stop, tastes: FIXED_TASTES, fetchImpl, retryDelaysMs });
        out(`Hotel suggestions for stop ${step.stop + 1}: ${h.ok ? `${h.options.length} options` : 'failed'}`);
        plan.answerHotel(h.ok ? { name: h.options[0]!.name, lat: null, lng: null } : null);
      } else {
        plan.answerHotel(null);
      }
    }
    await session.whenIdle();

    const failed = session.stops.filter((s) => s.status === 'failed').length;
    const done = session.doneCount;
    out(`Stops: ${done} done, ${failed} failed, of ${session.stops.length}`);
    if (done === 0) return verdict(1, 'FAILED: no stop was drafted');
    if (failed > 0) session.useWhatIHave();

    // 4. Assembly and the same final validation as the app.
    const res = session.assemble();
    if (!res.ok) return verdict(1, `FAILED: the assembled trip did not pass the checks (${res.errors.length} problem${res.errors.length === 1 ? '' : 's'})`);
    const c = draftCounts(res.draft);
    out(`Trip: ${c.destinations} destinations, ${c.days} days, ${c.activities} activities, ${res.warnings.length} automatic changes`);
    if (lang === 'es') {
      const tips = res.draft.destinations.flatMap((d) => d.days.flatMap((day) => day.activities.map((a) => a.notes ?? ''))).filter(Boolean);
      out(`Language es: ${tips.filter(looksSpanish).length} of ${tips.length} activity tips look Spanish (word heuristic; read a few results in the app to be sure)`);
    }
    return failed > 0 ? verdict(1, `PARTIAL: assembled, but ${failed} stop${failed === 1 ? '' : 's'} failed`) : verdict(0, 'OK: assembled with no error');
  } catch (err) {
    return verdict(1, `FAILED: ${failWords(err)}`);
  }
}

/** Cheap heuristic for the number printed in es mode: a tip with a common Spanish word or an accented letter. */
const looksSpanish = (s: string): boolean => /(?:^|\s)(?:el|la|los|las|de|del|para|con|y|en|por|una?)(?:\s|$)|[áéíóúñ¿¡]/i.test(s);

function printTimings(out: (l: string) => void, log: readonly Timing[]): void {
  const counts: Record<string, number> = {};
  for (const t of log) {
    const n = (counts[t.task] = (counts[t.task] ?? 0) + 1);
    out(`Request ${t.task} #${n} (${t.model}): first byte ${secs(t.firstByteS)}, total ${secs(t.totalS)}, HTTP ${t.status ?? 'none'}`);
  }
}
