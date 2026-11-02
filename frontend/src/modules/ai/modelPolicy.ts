/**
 * Which model each stage of the staged planner uses, and how long each may take to start answering.
 *
 * The short stages (questions, route, route adjustment) must not wait on a heavy thinking model: they
 * always use the provider's fast model. The details use the model the person picked, or the fast one
 * when they picked none. A heavy model is given a long wait for its first token; a fast one is not.
 * A stage that stalls is retried once with the fast model (callProvider's `fallbackModel`).
 */

import type { AiProvider } from '@/data/aiProviders';
import { isFastModel, pickFastModel, type ModelChoice } from './models';

export type PlannerStage = 'questions' | 'route' | 'adjust' | 'details';

/** Seconds to the first byte of the answer, per stage (milliseconds). */
export const FIRST_BYTE_MS = {
  questions: 20_000,
  route: 45_000,
  /** Details with the fast model. */
  detailsFast: 60_000,
  /** Details with a model the person picked that is not a fast one: it may think for a long time. */
  detailsHeavy: 120_000,
} as const;

export interface StageModels {
  questions: string;
  route: string;
  adjust: string;
  details: string;
  /** The model tried once when a stage stalls or is overloaded; null when it would be the same model. */
  fallbackFor: (model: string) => string | null;
}

/**
 * @param detailsChoice what the person typed or selected for the details ('' = none)
 * @param available the loaded model list ([] when not loaded)
 */
export function stageModels(provider: AiProvider, detailsChoice: string, available: readonly ModelChoice[] = []): StageModels {
  const fast = pickFastModel(provider, available);
  const chosen = detailsChoice.trim();
  return {
    questions: fast,
    route: fast,
    adjust: fast,
    details: chosen || fast,
    fallbackFor: (model) => (model === fast ? null : fast),
  };
}

export function detailsFirstByteMs(provider: AiProvider, model: string): number {
  return isFastModel(provider, model) ? FIRST_BYTE_MS.detailsFast : FIRST_BYTE_MS.detailsHeavy;
}

/** One sentence for the form: which model each stage will use. */
export function describeStageModels(m: StageModels): string {
  return m.questions === m.details
    ? `Questions, route and details all use ${m.details}.`
    : `Questions and route use ${m.questions} (fast). Details use ${m.details}.`;
}
