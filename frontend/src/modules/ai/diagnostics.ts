/**
 * Technical details of provider calls: what was asked of which model and what came back when, so a
 * "the provider stopped answering" can be told apart as a slow model, a silent stream or a bug.
 *
 * What is recorded is only numbers and short codes: the stage, the model id, the endpoint kind, the
 * size of the request in characters, a timeline in seconds, the HTTP status, byte and event counts, the
 * finish reason and the provider's own error code and message (scrubbed of the key, clipped). Never the
 * key, never the prompt or any text of the answer. The text form is plain, for a "Copy details" button.
 */

export type EndpointKind = 'stream' | 'non-stream';

/** One request to a provider, with its timeline. Times are milliseconds since the request was sent; null = never happened. */
export interface AttemptTrace {
  /** 'questions', 'route', 'route adjustment', 'stop 2 chunk 1', 'connection test'... */
  stage: string;
  model: string;
  endpoint: EndpointKind;
  /** Length of the request body in characters (the prompt is counted, never stored). */
  requestChars: number;
  maxOutputTokens: number;
  /** thinkingLevel sent, or null when no thinking field was sent. */
  thinkingLevel: string | null;
  /** Wait allowed for the first byte, in milliseconds. */
  firstByteLimitMs: number;
  headersMs: number | null;
  firstByteMs: number | null;
  lastByteMs: number | null;
  endedMs: number | null;
  status: number | null;
  bytes: number;
  events: number;
  finishReason: string | null;
  /** Tokens the provider reported (Gemini usageMetadata), when it did. */
  outputTokens: number | null;
  thoughtsTokens: number | null;
  /** 'ok', or the error kind ('timeout', 'server', ...). */
  outcome: string;
  /** For a timeout: which wait ran out. */
  timeoutPhase: 'first' | 'idle' | 'total' | null;
  errorCode: string | null;
  errorMessage: string | null;
}

/** Everything recorded for one logical call: one attempt, or two when the fast model was tried after a stall. */
export interface CallDiagnostics {
  stage: string;
  attempts: AttemptTrace[];
}

export function newAttempt(init: Pick<AttemptTrace, 'stage' | 'model' | 'endpoint' | 'requestChars' | 'maxOutputTokens' | 'thinkingLevel' | 'firstByteLimitMs'>): AttemptTrace {
  return {
    ...init,
    headersMs: null,
    firstByteMs: null,
    lastByteMs: null,
    endedMs: null,
    status: null,
    bytes: 0,
    events: 0,
    finishReason: null,
    outputTokens: null,
    thoughtsTokens: null,
    outcome: 'pending',
    timeoutPhase: null,
    errorCode: null,
    errorMessage: null,
  };
}

const secs = (ms: number | null): string => (ms === null ? 'never' : `${(ms / 1000).toFixed(1)} s`);

/** Plain text for one attempt (no key, no prompt). */
export function formatAttempt(a: AttemptTrace, index: number, total: number): string {
  const lines = [
    `Stage: ${a.stage}${total > 1 ? ` (attempt ${index + 1} of ${total})` : ''}`,
    `Model: ${a.model}`,
    `Endpoint: ${a.endpoint === 'stream' ? 'streaming (SSE)' : 'non-streaming'}`,
    `Request size: ${a.requestChars} characters; output cap ${a.maxOutputTokens} tokens; thinking level ${a.thinkingLevel ?? 'not sent'}`,
    `Timeline: request sent 0.0 s; response headers ${secs(a.headersMs)}; first body byte ${secs(a.firstByteMs)}; last byte ${secs(a.lastByteMs)}; ended ${secs(a.endedMs)}`,
    `Wait allowed for the first byte: ${Math.round(a.firstByteLimitMs / 1000)} s`,
    `HTTP status: ${a.status ?? 'none'}`,
    `Received: ${a.bytes} bytes, ${a.events} SSE events`,
    `Finish reason: ${a.finishReason ?? 'none'}`,
  ];
  if (a.outputTokens !== null || a.thoughtsTokens !== null) {
    lines.push(`Tokens reported: output ${a.outputTokens ?? 'n/a'}, thinking ${a.thoughtsTokens ?? 'n/a'}`);
  }
  lines.push(`Outcome: ${a.outcome}${a.timeoutPhase ? ` (waiting for the ${a.timeoutPhase === 'first' ? 'first byte' : a.timeoutPhase === 'idle' ? 'next bytes' : 'whole answer'})` : ''}`);
  if (a.errorCode || a.errorMessage) lines.push(`Provider error: ${a.errorCode ?? 'no code'}${a.errorMessage ? `: ${a.errorMessage}` : ''}`);
  return lines.join('\n');
}

export function formatDiagnostics(list: readonly CallDiagnostics[]): string {
  const blocks: string[] = [];
  for (const d of list) {
    d.attempts.forEach((a, i) => blocks.push(formatAttempt(a, i, d.attempts.length)));
  }
  return blocks.join('\n\n');
}

/** Same object to the console, for the person who opens the developer tools. */
export function debugDiagnostics(d: CallDiagnostics): void {
  // eslint-disable-next-line no-console
  console.debug('[plan-with-ai] provider call', d);
}
