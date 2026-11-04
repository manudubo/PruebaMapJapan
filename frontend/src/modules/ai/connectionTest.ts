/**
 * "Test the connection": a minimal prompt sent to the chosen provider and model, first through the
 * streaming endpoint, then through the non-streaming one, with the timeline of each. It separates a slow
 * model (headers or first byte come late) from a stream that gives no bytes (the plain request works) and
 * from a provider that does not answer at all, without a whole trip being asked for.
 *
 * Nothing secret reaches the result: only seconds, a status, a short error and words.
 */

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

const sec = (n: number | null): string => (n === null ? 'never' : `${n} s`);

/** Plain-language verdict. Exported for tests. */
export function verdictFor(stream: ProbeResult, plain: ProbeResult, limitMs: number = TEST_FIRST_BYTE_MS): string {
  const limit = Math.round(limitMs / 1000);
  if (stream.ok && plain.ok) {
    const start = stream.firstByteS ?? 0;
    if (start >= SLOW_START_S) {
      return `Streaming works but the model takes ${sec(stream.firstByteS)} to start: choose a faster model (a "lite", "flash" or "mini" one).`;
    }
    return `Everything works. The model starts answering after ${sec(stream.firstByteS)}. If planning still stalls, the cause is the size of the request or the model's thinking time, not the connection.`;
  }
  if (stream.ok && !plain.ok) {
    return `Streaming works (first byte after ${sec(stream.firstByteS)}); the non-streaming request failed (${plain.errorMessage ?? plain.errorKind}). This page streams, so this is not a problem for planning.`;
  }
  if (!stream.ok && plain.ok) {
    if (stream.timedOut && stream.bytes === 0) {
      return `Non-streaming works but streaming gives no bytes${stream.headersS !== null ? ` (the provider answered with headers after ${sec(stream.headersS)}, then nothing)` : ''}: something between you and the provider may be holding the stream back (a VPN, proxy, firewall or browser extension), or the model is slow to start streaming. Try another network or model.`;
    }
    return `Non-streaming works but streaming failed (${stream.errorMessage ?? stream.errorKind}). Try another model.`;
  }
  if (stream.timedOut && plain.timedOut) {
    return `The provider did not answer within ${limit} seconds, with or without streaming. The model may be overloaded or too slow: choose another model, or try again later.`;
  }
  const why = stream.errorMessage ?? plain.errorMessage ?? 'unknown error';
  const kind = stream.errorKind ?? plain.errorKind;
  if (kind === 'auth') return `The provider did not accept the request: ${why} Check the key and the model name.`;
  if (kind === 'model_unavailable') return `The provider does not offer this model: ${why} Load the models your key can use and pick one.`;
  if (kind === 'network') return 'Could not reach the provider with either request. Check your connection, VPN, firewall or browser extensions.';
  return `Both requests failed: ${why}`;
}
