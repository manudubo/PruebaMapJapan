/**
 * "Test the connection": a minimal prompt sent to the chosen provider and model, first through the
 * streaming endpoint, then through the non-streaming one, with the timeline of each. It separates a slow
 * model (headers or first byte come late) from a stream that gives no bytes (the plain request works) and
 * from a provider that does not answer at all, without a whole trip being asked for.
 *
 * Nothing secret reaches the result: only seconds, a status, a short error and words.
 */

import { t } from '@/i18n';
import type { AiProvider } from '@/data/aiProviders';
import type { CallDiagnostics } from './diagnostics';
import { AiProviderError, callProvider } from './providers';

/** Wait for the first byte of each probe. */
export const TEST_FIRST_BYTE_MS = 30_000;
const TEST_TOTAL_MS = 45_000;
/** Room for a thinking model's hidden tokens; the answer itself is one word. */
const TEST_MAX_TOKENS = 256;
/** A first byte later than this is "slow right now" (the verdict and the mark in the model list). */
export const SLOW_START_S = 20;

/** True when the probe shows a model that is slow to start right now: first byte at 20 s or later, or none in time. */
export function isSlowRightNow(p: ProbeResult): boolean {
  return p.timedOut || (p.firstByteS !== null && p.firstByteS >= SLOW_START_S);
}

const SYSTEM = 'Reply with the single word OK.';
const USER = 'Reply with the single word OK.';

export interface ProbeResult {
  endpoint: 'stream' | 'non-stream';
  /** The provider answered (a reply cut at the token cap still counts: it did answer). */
  ok: boolean;
  /** Seconds to the response headers, to the first body byte, and in total; null = never happened. */
  headersS: number | null;
  firstByteS: number | null;
  totalS: number | null;
  status: number | null;
  bytes: number;
  errorKind: string | null;
  errorMessage: string | null;
  /** True when the wait for the first byte ran out. */
  timedOut: boolean;
}

export interface ConnectionTestResult {
  model: string;
  stream: ProbeResult;
  plain: ProbeResult;
  verdict: string;
}

export interface TestOptions {
  provider: AiProvider;
  apiKey: string;
  model: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  firstByteTimeoutMs?: number;
  now?: () => number;
  /** Called before each probe starts, for the live region. */
  onStep?: (step: 'stream' | 'non-stream') => void;
}

const toS = (ms: number | null): number | null => (ms === null ? null : Math.round(ms / 100) / 10);

async function probe(o: TestOptions, endpoint: 'stream' | 'non-stream'): Promise<ProbeResult> {
  const diagnostics: CallDiagnostics = { stage: 'connection test', attempts: [] };
  let err: AiProviderError | null = null;
  const first = o.firstByteTimeoutMs ?? TEST_FIRST_BYTE_MS;
  try {
    await callProvider({
      provider: o.provider,
      apiKey: o.apiKey,
      model: o.model,
      system: SYSTEM,
      user: USER,
      stage: 'connection test',
      diagnostics,
      stream: endpoint === 'stream',
      maxOutputTokens: TEST_MAX_TOKENS,
      signal: o.signal,
      fetchImpl: o.fetchImpl,
      now: o.now,
      firstByteTimeoutMs: first,
      idleTimeoutMs: first,
      totalTimeoutMs: Math.max(TEST_TOTAL_MS, first),
      retryDelaysMs: [],
    });
  } catch (e) {
    if (!(e instanceof AiProviderError)) throw e;
    if (e.kind === 'aborted') throw e;
    err = e;
  }
  const trace = diagnostics.attempts[diagnostics.attempts.length - 1] ?? null;
  const answered = err === null || err.kind === 'truncated';
  return {
    endpoint,
    ok: answered,
    headersS: toS(trace?.headersMs ?? null),
    firstByteS: toS(trace?.firstByteMs ?? null),
    totalS: toS(trace?.endedMs ?? null),
    status: trace?.status ?? err?.status ?? null,
    bytes: trace?.bytes ?? 0,
    errorKind: err && !answered ? err.kind : null,
    errorMessage: err && !answered ? err.message : null,
    timedOut: err?.kind === 'timeout',
  };
}

/** Streaming first, then non-streaming, each with its timeline; then the verdict. A cancel rethrows 'aborted'. */
export async function testConnection(o: TestOptions): Promise<ConnectionTestResult> {
  o.onStep?.('stream');
  const stream = await probe(o, 'stream');
  o.onStep?.('non-stream');
  const plain = await probe(o, 'non-stream');
  return { model: o.model, stream, plain, verdict: verdictFor(stream, plain, o.firstByteTimeoutMs ?? TEST_FIRST_BYTE_MS) };
}

const sec = (n: number | null): string => (n === null ? t('ai.tech.never') : t('ai.tech.seconds', { n }));

/** Plain-language verdict. Exported for tests. */
export function verdictFor(stream: ProbeResult, plain: ProbeResult, limitMs: number = TEST_FIRST_BYTE_MS): string {
  const limit = Math.round(limitMs / 1000);
  if (stream.ok && plain.ok) {
    const start = stream.firstByteS ?? 0;
    if (start >= SLOW_START_S) {
      return t('ai.test.verdict.slowStart', { start: sec(stream.firstByteS) });
    }
    return t('ai.test.verdict.allWorks', { start: sec(stream.firstByteS) });
  }
  if (stream.ok && !plain.ok) {
    return t('ai.test.verdict.plainFailed', { start: sec(stream.firstByteS), why: plain.errorMessage ?? plain.errorKind ?? '' });
  }
  if (!stream.ok && plain.ok) {
    if (stream.timedOut && stream.bytes === 0) {
      return t('ai.test.verdict.noBytes', { headers: stream.headersS !== null ? t('ai.test.verdict.noBytesHeaders', { headers: sec(stream.headersS) }) : '' });
    }
    return t('ai.test.verdict.streamFailed', { why: stream.errorMessage ?? stream.errorKind ?? '' });
  }
  if (stream.timedOut && plain.timedOut) {
    return t('ai.test.verdict.timedOut', { n: limit });
  }
  const why = stream.errorMessage ?? plain.errorMessage ?? t('ai.test.unknownError');
  const kind = stream.errorKind ?? plain.errorKind;
  if (kind === 'auth') return t('ai.test.verdict.auth', { why });
  if (kind === 'model_unavailable') return t('ai.test.verdict.modelGone', { why });
  if (kind === 'network') return t('ai.test.verdict.network');
  return t('ai.test.verdict.bothFailed', { why });
}
