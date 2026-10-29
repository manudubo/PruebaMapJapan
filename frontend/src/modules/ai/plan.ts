/**
 * Request -> provider -> checked draft. The one function the dialog calls to generate; no DOM.
 *
 * It does not save anything. Saving is a separate, explicit step after the person has seen the preview
 * (api/client.ts importTrip), so a draft that looks wrong costs nothing but the provider call.
 */

import type { AiProvider } from '@/data/aiProviders';
import { parseModelJson, validateDraft, type DraftResult } from './draft';
import { buildPrompt, endDateOf, validateRequest, type PlanRequest } from './prompt';
import { AiProviderError, callProvider } from './providers';

export type PlanResult = DraftResult;

export interface PlanOptions {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  request: PlanRequest;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Ask the provider for a trip and check the answer. Provider failures throw AiProviderError (the
 * dialog shows their message and kind); an answer that arrived but is not a usable trip returns
 * `{ ok: false, errors }` with plain-language reasons.
 */
export async function planTrip(opts: PlanOptions): Promise<PlanResult> {
  const problems = validateRequest(opts.request);
  if (problems.length > 0) return { ok: false, errors: problems.map((p) => p.message) };

  const { system, user } = buildPrompt(opts.request);
  const text = await callProvider({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    system,
    user,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs,
  });

  const parsed = parseModelJson(text);
  if (!parsed.ok) return { ok: false, errors: [parsed.error] };

  return validateDraft(parsed.value, {
    start: opts.request.startDate,
    end: endDateOf(opts.request.startDate, opts.request.days),
  });
}

export { AiProviderError };
