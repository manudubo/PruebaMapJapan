import type { Page } from '@playwright/test';

/**
 * A fake Gemini for the "Plan with AI" specs: it answers the staged requests (questions, route, stop details,
 * hotel suggestions) with canned JSON streamed as SSE, with small delays so the skeletons are visible.
 * Nothing leaves the machine. The page only ever sends the key in a header to this origin.
 *
 * The route is Tokyo 2026-04-01..04 then Kyoto 2026-04-04..08, so a spec fills "First day" 2026-04-01 and 8 days.
 */

export interface GeminiCall {
  task: string;
  user: string;
  system: string;
  keyHeader: string | null;
  url: string;
}

export interface GeminiMock {
  calls: GeminiCall[];
  of(task: string): GeminiCall[];
}

export interface GeminiOptions {
  /** Pause before each answer starts, per task (milliseconds). */
  delays?: Partial<Record<string, number>>;
  /** Tasks answered with an HTTP 500. */
  fail?: string[];
}

const QUESTIONS = {
  questions: [
    { id: 'who', text: 'Who is travelling?', type: 'single', options: ['Solo', 'Couple', 'Family', 'Friends'] },
    { id: 'kids', text: 'How old are the children?', type: 'single', options: ['Under 5', '5 to 12', 'Teenagers'], showIf: { id: 'who', value: 'Family' } },
    { id: 'budget', text: 'What is your budget per day?', type: 'single', options: ['Lean', 'Comfortable', 'Generous'] },
    { id: 'must', text: 'Anything you must see?', type: 'text', options: [] },
  ],
};

const ROUTE = {
  name: 'Tokyo and Kyoto in eight days',
  description: 'City lights, then temples and food.',
  countries: ['JP'],
  stops: [
    { city_name: 'Tokyo', country: 'Japan', start_date: '2026-04-01', end_date: '2026-04-04', lat: 35.68, lng: 139.76 },
    { city_name: 'Kyoto', country: 'Japan', start_date: '2026-04-04', end_date: '2026-04-08', lat: 35.01, lng: 135.77 },
  ],
};

const HOTELS = {
  options: [
    { name: 'Hotel Sakura Garden', why: 'Quiet rooms two minutes from the station.', area: 'Shinjuku' },
    { name: 'Riverside Inn Asakusa', why: 'Small family-run place near the old town.', area: 'Asakusa' },
    { name: 'Ueno Park Stay', why: 'Good value and easy trains to everywhere.', area: 'Ueno' },
  ],
};

/** The same answers in Spanish, used when the prompt asks for it (the system prompt carries the voseo rule). */
const QUESTIONS_ES = {
  questions: [
    { id: 'who', text: '¿Quiénes viajan?', type: 'single', options: ['Solo', 'En pareja', 'En familia', 'Con amigos'] },
    { id: 'budget', text: '¿Qué presupuesto diario manejás?', type: 'single', options: ['Ajustado', 'Cómodo', 'Generoso'] },
  ],
};
const ROUTE_ES = { ...ROUTE, name: 'Tokio y Kioto en ocho días', description: 'Luces de la ciudad, después templos y comida.' };
const HOTELS_ES = { options: HOTELS.options.map((o) => ({ ...o, why: 'Habitaciones tranquilas cerca de la estación.' })) };

function datesBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${b}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

function details(system: string, user: string): unknown {
  const city = /This stop: ([^,]+),/.exec(user)?.[1] ?? 'City';
  const m = /from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/.exec(system);
  const days = datesBetween(m?.[1] ?? '2026-04-01', m?.[2] ?? '2026-04-01').map((date) => ({
    date,
    label: `A day in ${city}`,
    activities: [
      { name: `${city} morning walk`, time: '09:00', notes: 'Go early, it is quieter.', is_optional: false, lat: null, lng: null },
      { name: `${city} market lunch`, time: '12:30', notes: null, is_optional: false, lat: null, lng: null },
      { name: `${city} evening viewpoint`, time: '18:00', notes: 'Bring a jacket.', is_optional: true, lat: null, lng: null },
    ],
  }));
  return { days };
}

function sse(obj: unknown): string {
  const text = JSON.stringify(obj);
  return `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })}\n\n`;
}

export async function mockGemini(page: Page, opts: GeminiOptions = {}): Promise<GeminiMock> {
  const calls: GeminiCall[] = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ models: [] }) });
    const body = JSON.parse(req.postData() ?? '{}') as { systemInstruction?: { parts?: Array<{ text?: string }> }; contents?: Array<{ parts?: Array<{ text?: string }> }> };
    const system = body.systemInstruction?.parts?.[0]?.text ?? '';
    const user = body.contents?.[0]?.parts?.[0]?.text ?? '';
    const task = /^Task: (.+?)\./.exec(system)?.[1] ?? 'unknown';
    calls.push({ task, user, system, keyHeader: req.headers()['x-goog-api-key'] ?? null, url: req.url() });
    await new Promise((r) => setTimeout(r, opts.delays?.[task] ?? (task === 'stop details' ? 900 : 250)));
    if (opts.fail?.includes(task)) return route.fulfill({ status: 500, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: 'fake outage' } }) });
    const es = system.includes('Argentine voseo');
    const answer =
      task === 'questions' ? (es ? QUESTIONS_ES : QUESTIONS) : task === 'route' || task === 'adjust the route' ? (es ? ROUTE_ES : ROUTE) : task === 'hotel suggestions' ? (es ? HOTELS_ES : HOTELS) : details(system, user);
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse(answer) });
  });
  return { calls, of: (t) => calls.filter((c) => c.task === t) };
}
