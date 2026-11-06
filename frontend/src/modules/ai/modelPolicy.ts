/**
 * Which model each stage of the staged planner uses, and how long each may take to start answering.
 *
 * The short stages (questions, route, route adjustment) must not wait on a heavy thinking model: they
 * always use the provider's fast model. The details use the model the person picked, or the fast one
 * when they picked none. A heavy model is given a long wait for its first token; a fast one is not.
 * A stage that stalls is retried once with the fast model (callProvider's `fallbackModel`).
 */

import { t } from '@/i18n';
import type { AiProvider } from '@/data/aiProviders';
import { pickFastModel, type ModelChoice } from './models';

export type PlannerStage = 'questions' | 'route' | 'adjust' | 'details';

/** Seconds to the first byte of the answer, per stage (milliseconds). */
export const FIRST_BYTE_MS = {
  questions: 20_000,
  route: 30_000,
  /** One stop's details, before the next model of the chain is tried. */
  details: 45_000,
} as const;

export interface StageModels {
  questions: string;
  route: string;
  adjust: string;
  details: string;
  /** The backups for a stage that stalls or stays overloaded, in order, without `model` itself (the call uses at most 2). */
  fallbackFor: (model: string) => string[];
}

/** The provider's preferred models that exist (all of them when no list is loaded), best first. */
export function preferredModels(provider: AiProvider, available: readonly ModelChoice[] = []): string[] {
  if (available.length === 0) return [...provider.modelPreference];
  const listed = provider.modelPreference.filter((id) => available.some((m) => m.id === id));
  return listed.length > 0 ? listed : [pickFastModel(provider, available)];
}

/**
 * @param detailsChoice what the person typed or selected for the details ('' = none)
 * @param available the loaded model list ([] when not loaded)
 */
export function stageModels(provider: AiProvider, detailsChoice: string, available: readonly ModelChoice[] = []): StageModels {
  const chain = preferredModels(provider, available);
  const fast = chain[0]!;
  const chosen = detailsChoice.trim();
  return {
    questions: fast,
    route: fast,
    adjust: fast,
    details: chosen || fast,
    fallbackFor: (model) => chain.filter((id) => id !== model),
  };
}

export function detailsFirstByteMs(): number {
  return FIRST_BYTE_MS.details;
}

/** One sentence for the form: which model each stage will use. */
export function describeStageModels(m: StageModels): string {
  return m.questions === m.details
    ? t('ai.stageModels.same', { details: m.details })
    : t('ai.stageModels.split', { questions: m.questions, details: m.details });
}
