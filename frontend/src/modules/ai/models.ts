/**
 * "Load available models": ask the provider which models the key can use for text generation, keep
 * the ones that fit this page, and pick a sensible default. Model ids churn (Google retired the
 * previous default), so the list comes from the provider instead of from a string in our code.
 *
 * Same rules as providers.ts: the key goes in a header to the registry origin only, errors are
 * scrubbed of the key, `fetch` is injectable. The list URL is built from the registry, not from input.
 */

import type { AiProvider } from '@/data/aiProviders';
import { AiProviderError, DEFAULT_TIMEOUT_MS, headers, readCapped, scrubSecrets, statusError } from './providers';

export interface ModelChoice {
  /** The id to send (for Gemini without the `models/` prefix). */
  id: string;
  /** What the select shows. */
  label: string;
}

export interface ListModelsOptions {
  provider: AiProvider;
  apiKey: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const MAX_LIST_CHARS = 4_000_000;
const MAX_MODELS_SHOWN = 200;
/** Same shape normalizeModel accepts, so a listed id can always be sent. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

/** Gemini ids that are not text-generation chat models even though they may list generateContent. */
const GEMINI_SKIP = /(tts|image|live|audio|transcribe|embedding|robotics|veo|imagen|lyria|omni|translate|computer-use|aqa|learnlm|nano-banana)/i;
/** OpenAI ids that are not Chat Completions text models. */
const OPENAI_SKIP = /(audio|realtime|transcribe|tts|whisper|image|dall-e|embedding|moderation|search|instruct|codex|davinci|babbage|computer-use|sora|deep-research|live)/i;

function asRecords(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : [];
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Numbers in an id as a comparable version: gemini-3.8-flash -> 3.08, gpt-6.1-terra -> 6.01. */
function versionOf(id: string): number {
  const m = id.match(/(\d+)(?:\.(\d+))?/);
  return m ? Number(m[1]) + Number(m[2] ?? 0) / 100 : 0;
}

/** Higher is a better default: current, fast, cheap-tier models first. Previews and pro tiers last. */
function rank(provider: AiProvider, id: string): number {
  const v = versionOf(id);
  let tier = 0;
  if (provider.id === 'gemini') {
    if (/-flash$/.test(id)) tier = 3;
    else if (/-flash-lite$/.test(id)) tier = 2;
    else if (/flash/.test(id)) tier = 1;
    if (/(preview|exp|latest)/.test(id)) tier -= 1.5;
  } else if (provider.id === 'openai') {
    if (/(luna|terra|mini|nano)$/.test(id)) tier = 3;
    else if (/^gpt-/.test(id) && !/(pro|astra|sol)/.test(id)) tier = 1;
    if (/\d{4}-\d{2}-\d{2}$/.test(id)) tier -= 1.5; // dated snapshot: prefer the alias
  } else if (id === 'openrouter/auto') {
    tier = 3;
  }
  return tier * 1000 + v;
}

/** Pure filter: provider answer -> text-generation models, best first. Exported for tests. */
export function parseModelList(provider: AiProvider, json: unknown, now: number = Date.now()): ModelChoice[] {
  if (typeof json !== 'object' || json === null) return [];
  const o = json as Record<string, unknown>;
  const out: ModelChoice[] = [];

  if (provider.id === 'gemini') {
    for (const m of asRecords(o['models'])) {
      const name = str(m['name']);
      if (!name) continue;
      const id = name.replace(/^models\//, '');
      const methods = m['supportedGenerationMethods'] ?? m['supportedActions'];
      if (!Array.isArray(methods) || !methods.includes('generateContent')) continue;
      if (!/^gemini-/.test(id) || GEMINI_SKIP.test(id)) continue;
      const display = str(m['displayName']);
      out.push({ id, label: display ? `${display} (${id})` : id });
    }
  } else if (provider.id === 'openai') {
    for (const m of asRecords(o['data'])) {
      const id = str(m['id']);
      if (!id || !/^(gpt-|o\d|chatgpt-)/.test(id) || OPENAI_SKIP.test(id)) continue;
      const shutdown = m['shutdown_date'];
      if (typeof shutdown === 'string' && Date.parse(shutdown) <= now) continue;
      if (typeof shutdown === 'number' && shutdown * 1000 <= now) continue;
      out.push({ id, label: id });
    }
  } else {
    for (const m of asRecords(o['data'])) {
      const id = str(m['id']);
      if (!id) continue;
      const arch = (m['architecture'] ?? {}) as Record<string, unknown>;
      const outputs = arch['output_modalities'];
      const inputs = arch['input_modalities'];
      if (Array.isArray(outputs) && !(outputs.length === 1 && outputs[0] === 'text')) continue;
      if (Array.isArray(inputs) && !inputs.includes('text')) continue;
      const name = str(m['name']);
      out.push({ id, label: name ? `${name} (${id})` : id });
    }
  }

  const seen = new Set<string>();
  return out
    .filter((m) => {
      if (!SAFE_ID.test(m.id) || m.id.includes('..') || m.id.includes('//') || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    })
    .map((m) => ({ id: m.id, label: Array.from(m.label).slice(0, 120).join('') }))
    .sort((a, b) => rank(provider, b.id) - rank(provider, a.id) || a.id.localeCompare(b.id))
    .slice(0, MAX_MODELS_SHOWN);
}

/** Ids of the light tier: "-lite", "-mini", "-nano" (not previews, which come and go). */
const FAST_TIER = /-(lite|mini|nano)(-|$)/;

/** True for the provider's fast model or any light-tier id. */
export function isFastModel(provider: AiProvider, id: string): boolean {
  return id === provider.fastModel || FAST_TIER.test(id);
}

/**
 * The model for the short stages and the default for the details: the provider's fast model when it is
 * listed (or when no list is loaded), else the best ranked light-tier id of the list, else the best ranked.
 */
export function pickFastModel(provider: AiProvider, models: readonly ModelChoice[]): string {
  if (models.length === 0) return provider.fastModel;
  const preferred = provider.modelPreference.find((id) => models.some((m) => m.id === id));
  if (preferred) return preferred;
  const best = (list: readonly ModelChoice[]): string | undefined => {
    let b: ModelChoice | undefined;
    for (const m of list) if (!b || rank(provider, m.id) > rank(provider, b.id)) b = m;
    return b?.id;
  };
  return best(models.filter((m) => FAST_TIER.test(m.id) && !/(preview|exp)/.test(m.id))) ?? best(models) ?? provider.fastModel;
}

/** The model to preselect after the list is loaded: the fast one (see pickFastModel). */
export function pickDefaultModel(provider: AiProvider, models: readonly ModelChoice[]): string {
  return pickFastModel(provider, models);
}

/**
 * A model other than `failedId` to try when that one is overloaded: a lighter ("lite", "mini", "nano")
 * sibling first, since those are usually less busy, then the best ranked of the rest. Null when the list
 * has nothing else.
 */
export function pickAlternativeModel(provider: AiProvider, models: readonly ModelChoice[], failedId: string): string | null {
  const others = models.filter((m) => m.id !== failedId);
  if (others.length === 0) return null;
  const score = (id: string): number => (/-(lite|mini|nano)(-|$)/.test(id) && !/(preview|exp)/.test(id) ? 10_000 : 0) + rank(provider, id);
  let best = others[0]!;
  for (const m of others) if (score(m.id) > score(best.id)) best = m;
  return best.id;
}

/** Fetch the provider's model list. Throws AiProviderError (key scrubbed) on any failure. */
export async function listModels(opts: ListModelsOptions): Promise<ModelChoice[]> {
  const { provider, apiKey, signal, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = opts;
  if (!apiKey.trim()) throw new AiProviderError('auth', 'Enter your API key first.');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    let res: Response;
    try {
      const h = headers(provider, apiKey.trim());
      delete h['Content-Type'];
      res = await fetchImpl(provider.origin + provider.modelsPath, {
        method: 'GET',
        headers: h,
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      if (timedOut) throw new AiProviderError('timeout', 'The provider took too long to answer.');
      if (controller.signal.aborted) throw new AiProviderError('aborted', 'Cancelled.');
      throw new AiProviderError('network', 'Could not reach the provider. Check your connection and try again.');
    }
    const body = await readCapped(res, MAX_LIST_CHARS).catch((err: unknown) => {
      if (err instanceof AiProviderError) throw err;
      if (controller.signal.aborted) throw new AiProviderError(timedOut ? 'timeout' : 'aborted', timedOut ? 'The provider took too long to answer.' : 'Cancelled.');
      throw new AiProviderError('network', 'The connection to the provider dropped.');
    });
    if (!res.ok) {
      const e = statusError(res, body, apiKey);
      // A 404 on the list itself is not a retired model.
      throw e.kind === 'model_unavailable' ? new AiProviderError('bad_response', scrubSecrets(e.message, apiKey), e.status) : e;
    }
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      throw new AiProviderError('bad_response', 'The provider did not answer with JSON.');
    }
    const models = parseModelList(provider, json);
    if (models.length === 0) throw new AiProviderError('bad_response', 'The provider listed no models this page can use. Type a model name instead.');
    return models;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
