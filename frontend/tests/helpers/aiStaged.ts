/**
 * Fake Gemini for the staged planner tests. One router answers by task (the system prompt starts with
 * "Task: questions | route | adjust the route | stop details."), so no test talks to a real provider.
 */
import { vi } from 'vitest';

export type Task = 'questions' | 'route' | 'adjust the route' | 'stop details' | 'hotel suggestions';

export interface Call {
  task: Task;
  url: string;
  system: string;
  user: string;
  headers: Record<string, string>;
  body: string;
  maxOutputTokens: number | undefined;
}

export const enc = new TextEncoder();

export function gemText(text: string, finish = 'STOP'): string {
  return `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: finish }] })}\n\n`;
}

/** A streamed Gemini answer holding `obj` as JSON text. */
export function streamOf(obj: unknown): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(gemText(typeof obj === 'string' ? obj : JSON.stringify(obj))));
        c.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

export const errorOf = (status: number, message: string, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify({ error: { message } }), { status, headers });

export function parseCall(url: string, init: RequestInit | undefined): Call {
  const body = String(init?.body ?? '{}');
  const j = JSON.parse(body) as { systemInstruction?: { parts?: Array<{ text?: string }> }; contents?: Array<{ parts?: Array<{ text?: string }> }>; generationConfig?: { maxOutputTokens?: number } };
  const system = j.systemInstruction?.parts?.[0]?.text ?? '';
  const m = /^Task: (.+?)\./.exec(system);
  return {
    task: (m?.[1] ?? 'route') as Task,
    url,
    system,
    user: j.contents?.[0]?.parts?.[0]?.text ?? '',
    headers: (init?.headers ?? {}) as Record<string, string>,
    body,
    maxOutputTokens: j.generationConfig?.maxOutputTokens,
  };
}

export type Handler = (call: Call, n: number) => Response | Promise<Response>;

export interface Router {
  fetch: typeof fetch;
  calls: Call[];
  of: (task: Task) => Call[];
}

/** `handlers` answer by task; the default for questions is "not available" (the stage skips itself). */
export function router(handlers: Partial<Record<Task, Handler>>): Router {
  const calls: Call[] = [];
  const counts: Record<string, number> = {};
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'GET') return new Response(JSON.stringify({ models: [] }), { status: 200 });
    const call = parseCall(url, init);
    calls.push(call);
    const n = (counts[call.task] = (counts[call.task] ?? 0) + 1);
    const h = handlers[call.task] ?? (call.task === 'questions' ? () => errorOf(500, 'no questions today') : undefined);
    if (!h) throw new Error(`unexpected request: ${call.task}`);
    return h(call, n);
  });
  return { fetch: f as unknown as typeof fetch, calls, of: (t) => calls.filter((c) => c.task === t) };
}

/** The city a stop-details request is about ("This stop: Kyoto, Japan, ..."). */
export function stopCityOf(call: Call): string {
  return /This stop: ([^,]+),/.exec(call.user)?.[1] ?? '';
}

/** "Plan part N of M now (a to b)" -> the chunk dates, or the stop's own dates. */
export function chunkOf(call: Call): { start: string; end: string } {
  const m = /Plan (?:the day|every day) from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/.exec(call.system);
  return { start: m?.[1] ?? '', end: m?.[2] ?? '' };
}

export function datesBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${b}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

/** A valid stop answer for the chunk a request asks about: two activities a day. */
export function pieceFor(call: Call, over: { hotel?: unknown } = {}): unknown {
  const { start, end } = chunkOf(call);
  const city = stopCityOf(call);
  return {
    hotel: 'hotel' in over ? over.hotel : { name: `${city} Inn`, lat: null, lng: null },
    days: datesBetween(start, end).map((date) => ({
      date,
      label: `${city} ${date}`,
      activities: [
        { name: `${city} sight ${date}`, time: '09:00', notes: 'tip', is_optional: false, lat: null, lng: null },
        { name: `${city} lunch ${date}`, time: '12:30', notes: null, is_optional: false, lat: null, lng: null },
      ],
    })),
  };
}

export const stop = (city_name: string, start_date: string, end_date: string, country = 'Japan') => ({ city_name, country, start_date, end_date, lat: null, lng: null });

export const outlineOf = (stops: ReturnType<typeof stop>[], name = 'Japan trip') => ({ name, description: 'A trip.', countries: ['JP'], stops });

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

export const visiblePane = (): string => document.querySelector('[data-pane]:not([hidden])')!.getAttribute('data-pane')!;

/** Flush until `pane` is showing (or give up after `tries`), so a test does not hard-code the number of ticks. */
export async function untilPane(pane: string, tries = 60): Promise<void> {
  for (let i = 0; i < tries && visiblePane() !== pane; i++) await flush();
}
